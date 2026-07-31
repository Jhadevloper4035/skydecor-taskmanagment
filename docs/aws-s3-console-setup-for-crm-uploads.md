# AWS S3 Console Setup for CRM Uploads

This guide uses the AWS Management Console only. No AWS CLI commands.

## What This App Needs

The CRM backend uploads attachments to S3 and creates short-lived signed download links.

Checked app code:

- Uploads use `s3:PutObject`.
- Signed download URLs use `s3:GetObject`.
- Files are stored under `S3_UPLOAD_PREFIX`, default `uploads`.
- The app sets server-side encryption to `AES256` during upload.

Keep the bucket private. Do not make attachments public.

## 1. Create the S3 Bucket

1. Open the AWS Console.
2. Go to **S3**.
3. Choose **Create bucket**.
4. Bucket type: choose **General purpose**.
5. Bucket name: enter a globally unique name.

   Example:

   ```text
   sales-crm-prod-uploads-ACCOUNTID-REGION
   ```

6. AWS Region: choose the same region where your backend runs.

   Example:

   ```text
   ap-south-1
   ```

7. Object Ownership:

   Choose **ACLs disabled** / **Bucket owner enforced**.

8. Block Public Access:

   Keep **Block all public access** enabled.

9. Bucket Versioning:

   Optional. Enable it only if you want file recovery history.

10. Default encryption:

    Keep **Server-side encryption with Amazon S3 managed keys (SSE-S3)**.

11. Choose **Create bucket**.

## 2. Add HTTPS-Only Bucket Policy

1. Open the bucket.
2. Go to **Permissions**.
3. Find **Bucket policy**.
4. Choose **Edit**.
5. Paste this policy.
6. Replace `BUCKET_NAME` with your real bucket name.
7. Choose **Save changes**.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "DenyInsecureTransport",
      "Effect": "Deny",
      "Principal": "*",
      "Action": "s3:*",
      "Resource": [
        "arn:aws:s3:::BUCKET_NAME",
        "arn:aws:s3:::BUCKET_NAME/*"
      ],
      "Condition": {
        "Bool": {
          "aws:SecureTransport": "false"
        }
      }
    }
  ]
}
```

## 3. Create IAM Policy for the Backend App

Attach this permission to the backend runtime identity.

Use the runtime role, not a personal admin user.

Examples:

- ECS: attach to the **task role**.
- EC2: attach to the **instance profile role**.
- Lambda: attach to the **execution role**.
- Local development only: attach to a restricted IAM user or local AWS profile.

Console steps:

1. Open **IAM** in AWS Console.
2. Go to **Policies**.
3. Choose **Create policy**.
4. Choose the **JSON** editor.
5. Paste this policy.
6. Replace:

   - `BUCKET_NAME`
   - `S3_UPLOAD_PREFIX`

   For this app, `S3_UPLOAD_PREFIX` is usually:

   ```text
   uploads
   ```

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "WriteUploadedAttachments",
      "Effect": "Allow",
      "Action": "s3:PutObject",
      "Resource": "arn:aws:s3:::BUCKET_NAME/S3_UPLOAD_PREFIX/*"
    },
    {
      "Sid": "ReadUploadedAttachmentsForSignedUrls",
      "Effect": "Allow",
      "Action": "s3:GetObject",
      "Resource": "arn:aws:s3:::BUCKET_NAME/S3_UPLOAD_PREFIX/*"
    }
  ]
}
```

7. Choose **Next**.
8. Policy name:

   ```text
   SalesCrmUploadsS3Access
   ```

9. Review the permissions.
10. Choose **Create policy**.

## 4. Attach the Policy

1. Open **IAM**.
2. Go to **Roles**.
3. Open the backend runtime role.
4. Choose **Add permissions**.
5. Choose **Attach policies**.
6. Search:

   ```text
   SalesCrmUploadsS3Access
   ```

7. Select the policy.
8. Choose **Add permissions**.

## 5. App Environment Values

Set these values in the backend environment.

```text
S3_BUCKET=sales-crm-prod-uploads-ACCOUNTID-REGION
AWS_REGION=ap-south-1
S3_UPLOAD_PREFIX=uploads
```

Leave these unset for normal AWS S3:

```text
S3_ENDPOINT=
S3_FORCE_PATH_STYLE=false
```

Restart the backend after changing environment variables.

## 6. Test from the CRM UI

1. Log in to the CRM.
2. Create or update a task with an attachment.
3. Upload one supported file.

Supported by the backend:

- PDF
- DOC / DOCX
- XLS / XLSX
- CSV
- TXT
- JPG / JPEG
- PNG
- WebP

4. Open the S3 bucket.
5. Confirm the object appears under:

   ```text
   uploads/
   ```

6. Open the attachment from the CRM UI.
7. Confirm the generated link works.

The app signs attachment links for 900 seconds.

## 7. What Not to Add Yet

Do not add these permissions unless the app gets those features:

- `s3:DeleteObject`: only needed for delete attachment.
- `s3:ListBucket`: only needed for server-side object browsing.
- Public read bucket policy: not needed because the app uses signed URLs.
- Public ACLs: not needed and should stay disabled.

## 8. Setup Admin Permissions

The person creating the bucket/policies in AWS Console may need temporary admin/setup permissions such as:

- `s3:CreateBucket`
- `s3:PutBucketPolicy`
- `s3:PutBucketPublicAccessBlock`
- `s3:PutBucketOwnershipControls`
- `s3:PutBucketEncryption`
- `iam:CreatePolicy`
- `iam:AttachRolePolicy`
- `iam:GetRole`

Do not attach these setup permissions to the backend runtime role.

## 9. Official AWS References

- S3 create bucket console guide: https://docs.aws.amazon.com/AmazonS3/latest/userguide/create-bucket-overview.html
- S3 Object Ownership: https://docs.aws.amazon.com/AmazonS3/latest/userguide/object-ownership-new-bucket.html
- S3 bucket policy examples: https://docs.aws.amazon.com/AmazonS3/latest/userguide/example-bucket-policies.html
- IAM create policy in console: https://docs.aws.amazon.com/IAM/latest/UserGuide/access_policies_create-console.html
