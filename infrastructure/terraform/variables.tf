variable "aws_region" {
  type        = string
  default     = "eu-west-3"
  description = "Primary AWS deployment region (Paris, CDC D-20)."
}

variable "availability_zones" {
  type        = list(string)
  default     = ["eu-west-3a", "eu-west-3b"]
  description = "Multi-AZ deployment zones in eu-west-3."
}

variable "project_prefix" {
  type        = string
  default     = "apm-v2"
  description = "Resource naming prefix."
}

variable "environment" {
  type        = string
  default     = "staging"
  description = "Deployment environment (staging | production)."
}

variable "vpc_cidr" {
  type        = string
  default     = "10.42.0.0/16"
  description = "CIDR block for the dedicated VPC."
}

variable "domain_name" {
  type        = string
  default     = "app.agent-pedagogique.example.com"
  description = "FQDN for ACM TLS certificate and HTTPS ALB listener."
}

variable "rds_instance_class" {
  type        = string
  default     = "db.r6g.large"
  description = "RDS PostgreSQL 16 instance class."
}

variable "redis_node_type" {
  type        = string
  default     = "cache.t4g.medium"
  description = "ElastiCache Redis node type."
}

variable "api_cpu" {
  type        = number
  default     = 512
  description = "Fargate CPU units for API tasks."
}

variable "api_memory" {
  type        = number
  default     = 2048
  description = "Fargate memory (MiB) for API tasks."
}

variable "worker_cpu" {
  type        = number
  default     = 1024
  description = "Fargate CPU units for multimodal ingestion worker tasks."
}

variable "worker_memory" {
  type        = number
  default     = 4096
  description = "Fargate memory (MiB) for multimodal ingestion worker tasks."
}

variable "web_cpu" {
  type        = number
  default     = 512
  description = "Fargate CPU units for Next.js standalone web tasks."
}

variable "web_memory" {
  type        = number
  default     = 1024
  description = "Fargate memory (MiB) for Next.js standalone web tasks."
}

variable "api_desired_count" {
  type        = number
  default     = 2
  description = "Initial desired task count for API ECS service."
}

variable "worker_desired_count" {
  type        = number
  default     = 2
  description = "Initial desired task count for Worker ECS service."
}

variable "web_desired_count" {
  type        = number
  default     = 2
  description = "Initial desired task count for Web ECS service."
}

variable "api_min_capacity" {
  type    = number
  default = 2
}

variable "api_max_capacity" {
  type    = number
  default = 10
}

variable "worker_min_capacity" {
  type    = number
  default = 2
}

variable "worker_max_capacity" {
  type    = number
  default = 12
}

variable "web_min_capacity" {
  type    = number
  default = 2
}

variable "web_max_capacity" {
  type    = number
  default = 8
}

variable "api_image_tag" {
  type        = string
  default     = "v2.5.1"
  description = "Immutable container image tag for API and Worker ECR images."
}

variable "web_image_tag" {
  type        = string
  default     = "v2.5.1"
  description = "Immutable container image tag for Web ECR image."
}

variable "clamav_image" {
  type        = string
  default     = "clamav/clamav-debian:1.4"
  description = "Container image for ClamAV sidecar daemon."
}

variable "clamav_host" {
  type        = string
  default     = "127.0.0.1"
  description = "ClamAV clamd host reachable by API and Worker tasks."
}

variable "llm_provider" {
  type        = string
  default     = "auto"
  description = "Configured LLM provider mode (auto | gemini | openai)."
}

variable "smtp_host" {
  type        = string
  default     = ""
  description = "SMTP relay host for transactional notifications."
}

variable "smtp_port" {
  type        = number
  default     = 587
  description = "SMTP relay port."
}

variable "smtp_from" {
  type        = string
  default     = "noreply@agent-pedagogique.example.com"
  description = "Sender address for transactional emails."
}
