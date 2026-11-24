variable "aws_region" {
  type        = string
  default     = "eu-west-3"
  description = "Primary AWS deployment region (Paris, CDC D-20)."
}

variable "availability_zones" {
  type    = list(string)
  default = ["eu-west-3a", "eu-west-3b"]
}

variable "project_prefix" {
  type    = string
  default = "apm-v2"
}

variable "environment" {
  type    = string
  default = "staging"
}

variable "vpc_cidr" {
  type    = string
  default = "10.42.0.0/16"
}

variable "rds_instance_class" {
  type    = string
  default = "db.r6g.large"
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.medium"
}
