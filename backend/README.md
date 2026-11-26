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

`GET /api/tasks` accepts an optional `priority` filter (`Critical`, `High`, `Medium`, or `Low`). Combine it with `assignedTo=me` to list the signed-in user's tasks at that priority. Normal task visibility rules and result limits still apply.

`GET /api/tasks/participants` lists permitted collaborators and viewers: eligible direct-report assignees, plus active directors for directors and active managers for managers. Same-level access does not expand assignee permissions.

For project tracking, `GET /api/tasks?project=<id>&page=1` returns up to 100 non-archived tasks visible to the user for an accessible project, with `meta.page`, `meta.limit` and `meta.total`. Project membership does not grant additional task visibility.

`GET /api/tasks/project/:projectId/summary` returns visible task totals, overdue open tasks, completed on-time and late counts, and visible assignees for an accessible project. Completed timing counts require both a deadline and completion time.

The project summary also calculates milestone progress from visible non-archived tasks marked Done. Project progress is the mean across all non-cancelled milestones, each with equal weight; milestones with no visible tasks count as zero and tasks without a milestone do not contribute. Progress reflects the requesting user's task visibility.

`GET /api/tasks/my-completion-summary` returns the signed-in manager's all-time counts of non-archived completed tasks assigned to them, split by whether completion was on time or late. Tasks missing a deadline or completion timestamp are excluded.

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

Administrators can set a user's password from the Users page using `POST /api/users/:id/reset-password` with a `password` of 8–128 characters. This action requires an admin session but no current password or email code; it revokes the user's sessions and outstanding reset codes and records an audit event. Locking an account also revokes its sessions and reset codes. Administrator accounts cannot be locked through this action.

## Projects

Signed-in non-admin users can create projects through `POST /api/projects`; the server generates the project code and the authenticated creator is always the project owner. Active users in their reporting hierarchy can be selected as collaborators (`members`) or read-only project `viewers`; directors can also select other active directors. Owners and collaborators can add milestones and create project tasks within their task-assignment permissions; viewers can see project details and milestones. Project sharing does not grant access to otherwise restricted task details. Admins can access all projects and milestones but cannot create projects. `GET /api/projects/people` returns the permitted choices. Departments are created by admins.

`GET /api/projects?page=1` lists accessible projects in pages of 20. Optional `search`, `department` and `owner=me` filters narrow the results. `GET /api/projects/:id` returns an accessible project, or 404 when it is unavailable to the user.

Project creation accepts an optional plain-text description (up to 2,000 characters). `PATCH /api/projects/:id` lets only the project owner update the name, description, collaborators and viewers. Project code, owner and department cannot be changed through this endpoint.

Project creation and owner-only updates accept up to 10 attachments returned by the existing authenticated upload endpoint. Project details return short-lived signed download URLs to authorized project users. Removing an attachment from a project does not delete the stored file.

Admins can create departments from the Departments page or `POST /api/projects/departments` using a name, unique code, and an optional active director or manager. `GET /api/projects/departments` lists active departments for project creation.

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
