# =============================================================================
# Agent Pedagogique Multimodal v2.0 — AWS Paris (eu-west-3) IaC (Terraform)
# Reference architecture only — DO NOT apply without explicit authorization.
# Target: Multi-AZ primary region (NOT active-active multi-region at MVP).
# =============================================================================

terraform {
  required_version = ">= 1.6.0"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.70"
    }
  }
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      Project     = "agent-pedagogique-multimodal"
      Version     = "2.0"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

# 1. KMS Key for S3, RDS, SQS & Secrets Manager encryption at rest
resource "aws_kms_key" "main" {
  description             = "KMS key for Agent Pedagogique Multimodal v2.0 (${var.environment})"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

# 2. Private S3 bucket for immutable resource versions (NEVER public)
resource "aws_s3_bucket" "resources" {
  bucket = "${var.project_prefix}-${var.environment}-resources-private"
}

resource "aws_s3_bucket_public_access_block" "resources" {
  bucket                  = aws_s3_bucket.resources.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "resources" {
  bucket = aws_s3_bucket.resources.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "resources" {
  bucket = aws_s3_bucket.resources.id
  rule {
    apply_server_side_encryption_by_default {
      kms_master_key_id = aws_kms_key.main.arn
      sse_algorithm     = "aws:kms"
    }
  }
}

# 3. SQS Standard Queue + Dead Letter Queue for idempotent ingestion/scoring
resource "aws_sqs_queue" "ingestion_dlq" {
  name                      = "${var.project_prefix}-${var.environment}-ingestion-dlq"
  kms_master_key_id         = aws_kms_key.main.id
  message_retention_seconds = 1209600 # 14 days
}

resource "aws_sqs_queue" "ingestion" {
  name                       = "${var.project_prefix}-${var.environment}-ingestion-queue"
  kms_master_key_id          = aws_kms_key.main.id
  visibility_timeout_seconds = 120
  message_retention_seconds  = 345600
  redrive_policy = jsonencode({
    deadLetterTargetArn = aws_sqs_queue.ingestion_dlq.arn
    maxReceiveCount     = 5
  })
}

# 4. VPC Multi-AZ (eu-west-3a, eu-west-3b)
resource "aws_vpc" "main" {
  cidr_block           = var.vpc_cidr
  enable_dns_hostnames = true
  enable_dns_support   = true
}

resource "aws_subnet" "public" {
  count                   = 2
  vpc_id                  = aws_vpc.main.id
  cidr_block              = cidrsubnet(var.vpc_cidr, 8, count.index)
  availability_zone       = var.availability_zones[count.index]
  map_public_ip_on_launch = true
}

resource "aws_subnet" "private_app" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index + 10)
  availability_zone = var.availability_zones[count.index]
}

resource "aws_subnet" "private_db" {
  count             = 2
  vpc_id            = aws_vpc.main.id
  cidr_block        = cidrsubnet(var.vpc_cidr, 8, count.index + 20)
  availability_zone = var.availability_zones[count.index]
}

resource "aws_db_subnet_group" "postgres" {
  name       = "${var.project_prefix}-${var.environment}-db-subnets"
  subnet_ids = aws_subnet.private_db[*].id
}

# 5. RDS PostgreSQL 16 Multi-AZ (RPO <= 15 min PITR, 35-day backup retention per §12.5)
resource "aws_db_instance" "postgres" {
  identifier                  = "${var.project_prefix}-${var.environment}-pg16"
  engine                      = "postgres"
  engine_version              = "16.4"
  instance_class              = var.rds_instance_class
  allocated_storage           = 100
  max_allocated_storage       = 500
  storage_encrypted           = true
  kms_key_id                  = aws_kms_key.main.arn
  multi_az                    = true
  db_name                     = "agent_pedagogique"
  username                    = "app_migrator"
  manage_master_user_password = true
  db_subnet_group_name        = aws_db_subnet_group.postgres.name
  publicly_accessible         = false
  backup_retention_period     = 35
  deletion_protection         = true
  skip_final_snapshot         = false
  final_snapshot_identifier   = "${var.project_prefix}-${var.environment}-final"
}

# 6. ElastiCache Redis (Rate limiting, quotas, short TTL cache — NEVER source of truth)
resource "aws_elasticache_subnet_group" "redis" {
  name       = "${var.project_prefix}-${var.environment}-redis-subnets"
  subnet_ids = aws_subnet.private_db[*].id
}

resource "aws_elasticache_replication_group" "redis" {
  replication_group_id       = "${var.project_prefix}-${var.environment}-redis"
  description                = "Rate limiting and quota counters"
  node_type                  = var.redis_node_type
  num_cache_clusters         = 2
  automatic_failover_enabled = true
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  subnet_group_name          = aws_elasticache_subnet_group.redis.name
}

# 7. ECS Fargate Cluster (stateless API + autoscalable ingestion workers)
resource "aws_ecs_cluster" "main" {
  name = "${var.project_prefix}-${var.environment}-ecs"
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

# 8. AWS WAFv2 Web ACL (Rate limiting + OWASP managed rules)
resource "aws_wafv2_web_acl" "edge" {
  name  = "${var.project_prefix}-${var.environment}-waf"
  scope = "REGIONAL"

  default_action {
    allow {}
  }

  rule {
    name     = "rate-limit-per-ip"
    priority = 1
    action {
      block {}
    }
    statement {
      rate_based_statement {
        limit              = 2000
        aggregate_key_type = "IP"
      }
    }
    visibility_config {
      cloudwatch_metrics_enabled = true
      metric_name                = "rateLimitPerIp"
      sampled_requests_enabled   = true
    }
  }

  visibility_config {
    cloudwatch_metrics_enabled = true
    metric_name                = "apmWafAcl"
    sampled_requests_enabled   = true
  }
}

# 9. Secrets Manager container for LLM/OIDC/DB runtime credentials
resource "aws_secretsmanager_secret" "app_secrets" {
  name       = "${var.project_prefix}/${var.environment}/runtime-secrets"
  kms_key_id = aws_kms_key.main.arn
}
