output "s3_bucket" {
  value = aws_s3_bucket.uploads.bucket
}

output "s3_bucket_arn" {
  value = aws_s3_bucket.uploads.arn
}

output "s3_bucket_region" {
  value = var.aws_region
}

output "s3_upload_prefix" {
  value = var.upload_prefix
}

output "app_iam_user_name" {
  value = try(aws_iam_user.app_uploads[0].name, null)
}

output "app_access_key_id" {
  value     = try(aws_iam_access_key.app_uploads[0].id, null)
  sensitive = true
}

output "app_secret_access_key" {
  value     = try(aws_iam_access_key.app_uploads[0].secret, null)
  sensitive = true
}
