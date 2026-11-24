output "s3_private_bucket" {
  value = aws_s3_bucket.resources.bucket
}

output "sqs_ingestion_queue_url" {
  value = aws_sqs_queue.ingestion.url
}

output "sqs_ingestion_dlq_url" {
  value = aws_sqs_queue.ingestion_dlq.url
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.main.name
}

output "rds_endpoint" {
  value = aws_db_instance.postgres.endpoint
}
