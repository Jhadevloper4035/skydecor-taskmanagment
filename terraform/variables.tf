variable "project_name" {
  description = "Name used in AWS resource tags."
  type        = string
  default     = "skydecor-task-management"
}

variable "aws_region" {
  description = "AWS region for the S3 bucket."
  type        = string
  default     = "ap-south-1"
}

variable "bucket_name" {
  description = "Globally unique private S3 bucket name for uploads."
  type        = string
  default     = null
}

variable "force_destroy_bucket" {
  description = "Allow Terraform to delete a non-empty bucket. Keep false for real environments."
  type        = bool
  default     = false
}

variable "tags" {
  description = "Extra tags to apply to supported resources."
  type        = map(string)
  default     = {}
}

variable "upload_prefix" {
  description = "S3 key prefix the backend may read and write."
  type        = string
  default     = "uploads"
}

variable "create_app_iam_user" {
  description = "Create a least-privilege IAM user/access key for the backend."
  type        = bool
  default     = true
}

variable "app_iam_user_name" {
  description = "IAM user name for backend S3 access. Defaults to project_name-uploads."
  type        = string
  default     = null
}
