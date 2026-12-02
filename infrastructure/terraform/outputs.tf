output "vpc_id" {
  value       = aws_vpc.main.id
  description = "VPC identifier."
}

output "alb_dns_name" {
  value       = aws_lb.main.dns_name
  description = "Public Application Load Balancer DNS name."
}

output "alb_arn" {
  value       = aws_lb.main.arn
  description = "Public Application Load Balancer ARN."
}

output "acm_certificate_arn" {
  value       = aws_acm_certificate.main.arn
  description = "ACM TLS certificate ARN."
}

output "waf_web_acl_arn" {
  value       = aws_wafv2_web_acl.edge.arn
  description = "Regional AWS WAFv2 Web ACL ARN."
}

output "ecr_api_repository_url" {
  value       = aws_ecr_repository.api.repository_url
  description = "ECR repository URL for backend API and worker image."
}

output "ecr_web_repository_url" {
  value       = aws_ecr_repository.web.repository_url
  description = "ECR repository URL for Next.js web image."
}

output "cloudwatch_log_group_name" {
  value       = aws_cloudwatch_log_group.ecs.name
  description = "CloudWatch Log Group for ECS tasks."
}

output "s3_private_bucket" {
  value       = aws_s3_bucket.resources.bucket
  description = "Private S3 bucket name."
}

output "sqs_ingestion_queue_url" {
  value       = aws_sqs_queue.ingestion.url
  description = "Primary SQS ingestion queue URL."
}

output "sqs_ingestion_dlq_url" {
  value       = aws_sqs_queue.ingestion_dlq.url
  description = "SQS Dead Letter Queue URL."
}

output "ecs_cluster_name" {
  value       = aws_ecs_cluster.main.name
  description = "ECS Fargate cluster name."
}

output "rds_endpoint" {
  value       = aws_db_instance.postgres.endpoint
  description = "RDS PostgreSQL 16 Multi-AZ endpoint."
}

output "redis_primary_endpoint" {
  value       = aws_elasticache_replication_group.redis.primary_endpoint_address
  description = "ElastiCache Redis primary endpoint."
}
