# Terraform AWS Uploads

Creates one private S3 bucket for application uploads and, by default, one least-privilege IAM user for the backend.

## Use

```bash
cd terraform
terraform init
terraform plan
terraform apply
```

After apply, use the outputs for backend storage config in `backend/.env.development`:

```text
S3_BUCKET=<s3_bucket>
AWS_REGION=<s3_bucket_region>
S3_UPLOAD_PREFIX=<s3_upload_prefix>
AWS_ACCESS_KEY_ID=<app_access_key_id>
AWS_SECRET_ACCESS_KEY=<app_secret_access_key>
```

The IAM user can only list the upload prefix and read/write objects under that prefix.
