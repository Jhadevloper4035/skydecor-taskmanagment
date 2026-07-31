locals {
  bucket_name       = coalesce(var.bucket_name, lower("${var.project_name}-${data.aws_caller_identity.current.account_id}-${var.aws_region}-uploads"))
  app_iam_user_name = coalesce(var.app_iam_user_name, "${var.project_name}-uploads")
  tags = merge(
    {
      Project = var.project_name
      Managed = "terraform"
    },
    var.tags,
  )
}

data "aws_caller_identity" "current" {}

resource "aws_s3_bucket" "uploads" {
  bucket        = local.bucket_name
  force_destroy = var.force_destroy_bucket

  tags = merge(local.tags, { Name = local.bucket_name })
}

resource "aws_s3_bucket_public_access_block" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_ownership_controls" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_versioning" "uploads" {
  bucket = aws_s3_bucket.uploads.id

  versioning_configuration {
    status = "Enabled"
  }
}

data "aws_iam_policy_document" "deny_insecure_uploads" {
  statement {
    sid    = "DenyInsecureTransport"
    effect = "Deny"

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    actions = ["s3:*"]

    resources = [
      aws_s3_bucket.uploads.arn,
      "${aws_s3_bucket.uploads.arn}/*",
    ]

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }
}

resource "aws_s3_bucket_policy" "uploads" {
  bucket = aws_s3_bucket.uploads.id
  policy = data.aws_iam_policy_document.deny_insecure_uploads.json
}

resource "aws_iam_user" "app_uploads" {
  count = var.create_app_iam_user ? 1 : 0
  name  = local.app_iam_user_name
  path  = "/service/"

  tags = merge(local.tags, { Name = local.app_iam_user_name })
}

data "aws_iam_policy_document" "app_uploads" {
  count = var.create_app_iam_user ? 1 : 0

  statement {
    sid       = "ListUploadPrefix"
    actions   = ["s3:ListBucket"]
    resources = [aws_s3_bucket.uploads.arn]

    condition {
      test     = "StringLike"
      variable = "s3:prefix"
      values   = ["${var.upload_prefix}/*"]
    }
  }

  statement {
    sid = "ReadWriteUploadObjects"
    actions = [
      "s3:GetObject",
      "s3:PutObject",
    ]
    resources = ["${aws_s3_bucket.uploads.arn}/${var.upload_prefix}/*"]
  }
}

resource "aws_iam_user_policy" "app_uploads" {
  count  = var.create_app_iam_user ? 1 : 0
  name   = "${local.app_iam_user_name}-s3"
  user   = aws_iam_user.app_uploads[0].name
  policy = data.aws_iam_policy_document.app_uploads[0].json
}

resource "aws_iam_access_key" "app_uploads" {
  count = var.create_app_iam_user ? 1 : 0
  user  = aws_iam_user.app_uploads[0].name
}
