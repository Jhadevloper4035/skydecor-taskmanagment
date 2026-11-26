# Skydecor Task Management Backend

Small Express + Mongoose API for task management.

## Run Locally

```sh
npm install
npm run db:seed
npm run dev
```

The seed creates default roles, Skydecor users, and laminate task records in MongoDB Atlas.
Set `SEED_USER_PASSWORD` in `backend/.env.development` before running seed data.

## Email notifications

Task, meeting, and reminder notifications are always stored in-app. To send the same notification by email, add these values to the ignored backend environment file:

```text
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM="Task Management <notifications@example.com>"
APP_WEB_URL=https://tasks.example.com
```

All four SMTP identity values are required together. Set `APP_WEB_URL` to the public frontend URL so welcome emails can link users to the secure password setup flow. Email delivery is recorded separately from in-app notifications. Failed sends retry up to five times with increasing delays; after the final failure, administrators can review `GET /api/notifications/email-failures`. A `sent` email was accepted by the SMTP server, not necessarily opened or read. SMTP credentials and message bodies are never logged.

Administrators can use **Notification Monitor** to inspect in-app and email records and queue a failed email for another attempt. `GET /api/notifications/monitor` accepts `channel`, `status` and `page` filters; `POST /api/notifications/monitor/:id/retry` queues a failed email for an active recipient and records the request in the audit log. The worker checks queued emails every five minutes. A manual retry can send a duplicate if the earlier SMTP attempt succeeded but its acknowledgement was lost. Configured SMTP settings do not prove the service is reachable, and emails are not queued while SMTP is disabled.

Admins can queue a welcome email for an active user from the Users page or via `POST /api/users/:id/welcome-email`. The first send attempt starts immediately; the worker retries failures. It includes account details and a link to request a password reset code; it never includes the user's password. Queue acceptance does not confirm delivery.

For Hostinger Email, set `SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465` and `SMTP_SECURE=true`. Set `SMTP_USER` to the complete mailbox address, `SMTP_PASS` to its mailbox password, and `SMTP_FROM` to that same address (optionally with a display name). Add these to the production environment file on Lightsail and recreate the backend container to apply them. Leave all SMTP identity settings unset until the mailbox details are ready.

## Password reset

Users can request a six-digit email verification code from `/auth/reset-pass`. Codes expire after 10 minutes, allow five incorrect attempts, and are never stored in plain text. SMTP must be configured for this flow. A successful password reset signs the user out of every active session.

With Docker:

```sh
cd ..
docker compose up --build
```

Production images are built and deployed by the GitHub Actions workflow. Follow the root [production deployment guide](../README.md#production-deploy); do not add deployment credentials or the production environment file to Git.

## Health

```sh
curl http://localhost:4000/health
```

The health route returns `200` when MongoDB is connected and `503` when the API is alive but the database is unavailable.
