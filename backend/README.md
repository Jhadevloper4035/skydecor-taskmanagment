# Skydecor Task Management Backend

Small Express + Mongoose API for task management.

MongoDB must run as a replica set (including a single-node replica set for development). Sensitive user changes and their audit records, and task delegations with their parent history and audit records, use transactions, so they fail safely on a standalone server.

Task delegation clients can send an `Idempotency-Key` of 16 to 128 letters, digits, underscores or hyphens. Reuse the same key and request body when retrying an uncertain response; changing the parent or body with the same key returns a conflict.

## Run Locally

```sh
npm install
NODE_ENV=development node scripts/migrate-phone-numbers.js
NODE_ENV=development node scripts/migrate-phone-numbers.js --apply --confirm-app-stopped
npm run db:seed
npm run dev
```

The seed creates default roles, Skydecor users, and laminate task records in MongoDB Atlas.
Run the migration only after its check reports no invalid or duplicate numbers and all application writers are stopped. Do not use the development commands against production.
Set `SEED_USER_PASSWORD` in `backend/.env.development` before running seed data.

## Request validation

Shared request rules and response handling are in `src/validators/common.validation.js`; user/authentication and work-specific rules are in the adjacent validation files. Routes validate inputs before their controllers perform record-level authorization and business checks. Attachment metadata is still verified by the upload service, and Mongoose validation and database indexes remain necessary for writes outside the API. Add or update validation alongside a route when its accepted request fields change.

`GET /api/tasks` accepts an optional `priority` filter (`Critical`, `High`, `Medium`, or `Low`). Combine it with `assignedTo=me` to list the signed-in user's tasks at that priority. Normal task visibility rules and result limits still apply.

`GET /api/tasks/participants` lists permitted collaborators and viewers: eligible direct-report assignees, plus active directors for directors and active managers for managers. Same-level access does not expand assignee permissions.

For project tracking, `GET /api/tasks?project=<id>&page=1` returns up to 100 non-archived tasks visible to the user for an accessible project, with `meta.page`, `meta.limit` and `meta.total`. Project membership does not grant additional task visibility.

`GET /api/tasks/project/:projectId/summary` returns visible task totals, overdue open tasks, completed on-time and late counts, and visible assignees for an accessible project. Completed timing counts require both a deadline and completion time.

The project summary also calculates milestone progress from visible non-archived tasks marked Done. Project progress is the mean across all non-cancelled milestones, each with equal weight; milestones with no visible tasks count as zero and tasks without a milestone do not contribute. Progress reflects the requesting user's task visibility.

`GET /api/tasks/my-completion-summary` returns the signed-in manager's all-time counts of non-archived completed tasks assigned to them, split by whether completion was on time or late. Tasks missing a deadline or completion timestamp are excluded.

## Email notifications

Task assignees receive deadline reminders in-app and by email approximately one day and one hour before a deadline. The scanner runs every minute; a task assigned less than one day before its deadline receives the remaining applicable reminder, and one assigned within the final hour receives the one-hour reminder. Submitted-for-review, completed, archived, reassigned or expired tasks are checked again before reminders are queued or emailed. In-app reminders appear in the notification list and on dashboards until marked read. Meeting reminders use the existing one-hour schedule. Email requires SMTP and can be delayed by retries; SMTP acceptance is not proof of delivery.

Task, project, milestone, meeting, and reminder events generate in-app notifications. Task and meeting emails use the Skydecor-branded layout and embedded logo. They include the notification details and a link back to the relevant task or meeting; project meeting invitations retain their supplied meeting link or place and time. A recipient must still have access to view the linked record.

To send notifications by email, add these values to the ignored backend environment file:

```text
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=your-smtp-user
SMTP_PASS=your-smtp-password
SMTP_FROM="Task Management <notifications@example.com>"
APP_WEB_URL=https://tasks.example.com
```

All four SMTP identity values are required together. Set `APP_WEB_URL` to the public frontend URL so welcome emails can link users to the secure password setup flow. Email delivery is recorded separately from in-app notifications. Failed sends retry up to five times with increasing delays; after the final failure, the superadmin can review `GET /api/notifications/email-failures`. Deliveries for inactive, deleted, or email-less recipients are marked `RECIPIENT_UNAVAILABLE` and removed from automatic retries; after correcting the account, a superadmin can retry them from the notification monitor. A `sent` email was accepted by the SMTP server, not necessarily opened or read. SMTP credentials and message bodies are never logged.

The superadmin can use **Notification Monitor** to inspect recorded emails by status, type and subject, and queue eligible failed emails for another attempt. The summary counts cover all recorded emails, including cancelled records; pending includes processing, and accepted means SMTP accepted the message, not that it was delivered. `GET /api/notifications/monitor` accepts `channel`, `status`, `type`, `search` and `page` filters. Password-reset email outcomes are recorded without codes from this version onward; older reset emails are unavailable, and a failed reset requires a fresh code rather than a retry. `POST /api/notifications/monitor/:id/retry` queues an eligible failed email for an active recipient and records the request in the audit log. The worker checks queued emails every five minutes. A manual retry can send a duplicate if the earlier SMTP attempt succeeded but its acknowledgement was lost. Configured SMTP settings do not prove the service is reachable. Project creation and update events queue emails even while SMTP is disabled; other notification paths require SMTP to be enabled when the event is processed.

Admins can queue a welcome email for an active user from the Users page or via `POST /api/users/:id/welcome-email`. The first send attempt starts immediately; the worker retries failures. It includes account details and a link to request a password reset code; it never includes the user's password. Queue acceptance does not confirm delivery.

New users receive an unknown random credential and choose their own password through the welcome email's verification flow. Passwords supplied to user creation are ignored. The creation response reports whether the welcome email was queued; if it was not, configure SMTP and activate the user as needed, then resend the welcome email from Users. The superadmin can create users including an admin; only one admin account is permitted, and ordinary admins cannot create another admin.

Bulk user creation is available in development only; the production API rejects bulk creation requests.

For Hostinger Email, set `SMTP_HOST=smtp.hostinger.com`, `SMTP_PORT=465` and `SMTP_SECURE=true`. Set `SMTP_USER` to the complete mailbox address, `SMTP_PASS` to its mailbox password, and `SMTP_FROM` to that same address (optionally with a display name). Add these to the production environment file on Lightsail and recreate the backend container to apply them. Leave all SMTP identity settings unset until the mailbox details are ready.

## Password reset

Users can request a six-digit email verification code from `/auth/reset-pass`. Codes expire after 10 minutes, allow five incorrect attempts, and are never stored in plain text. SMTP must be configured for this flow. A successful password reset signs the user out of every active session.

Refresh tokens are rotated on use. Reuse invalidates the affected user session version before older session records are revoked, so a concurrently created replacement cannot authenticate. Browser tabs serialize refreshes using Web Locks or an IndexedDB transaction; access tokens are shared only in memory between same-origin tabs.

Administrators can set a user's password from the Users page using `POST /api/users/:id/reset-password` with a `password` of 8–128 characters. This action requires an admin session but no current password or email code; it revokes the user's sessions and outstanding reset codes and records an audit event. Locking an account also revokes its sessions and reset codes. Administrator accounts cannot be locked through this action.

Admins can assign or clear one active department on a non-director through the edit form or `PATCH /api/users/:id` with a department ID or `null`. Directors cannot be assigned a department. Existing director assignments are not changed automatically; an admin can clear them in the edit form. The Users directory filters by explicit assignment; department membership does not change reporting relationships or project access.

## Projects

Signed-in non-admin users can create projects through `POST /api/projects`; the server generates the project code and the authenticated creator is always the project owner. Active users in their reporting hierarchy can be selected as collaborators (`members`) or read-only project `viewers`; directors can also select other active directors. Owners and collaborators can add milestones and create project tasks within their task-assignment permissions; viewers can see project details and milestones. Project sharing does not grant access to otherwise restricted task details. Admins can view all projects, milestones and tasks but cannot create or modify them. `GET /api/projects/people` returns the permitted choices. Departments are created by admins.

`GET /api/projects?page=1` lists accessible projects in pages of 20. Optional `search`, `department` and `owner=me` filters narrow the results. `GET /api/projects/:id` returns an accessible project, or 404 when it is unavailable to the user.

`GET /api/projects/milestones/delayed?page=1` lists six overdue planned, active or review milestones per page from active projects the caller can access. Deadlines are treated as UTC calendar dates and become overdue the following day; results include the project code and pagination metadata.

`GET /api/tasks/dashboard-summary?month=YYYY-MM&page=1` returns task counts and bounded dashboard lists for the authenticated user's task scope. Critical task lists are paginated in groups of 20. `GET /api/meetings/dashboard-summary` returns upcoming personal/team meeting totals and a six-item preview within the existing meeting visibility rules. Day and month calculations use the user's configured timezone.

Project owners and collaborators can schedule project meetings from the project page or Project Management → Project Meetings. Online meetings require an existing HTTPS Google Meet link; in-person meetings require a place. Project owners, collaborators and viewers can view meetings and their append-only minutes while they retain project access; project viewers cannot schedule meetings or add minutes. The organizer or project owner can complete, reschedule or cancel an active meeting; owners and collaborators can add minutes after completion. `GET /api/projects/:id/meetings?page=1` lists meetings, `POST /api/projects/:id/meetings` schedules one with `meetingType` set to `online` or `in-person`, `GET /api/projects/:id/meetings/:meetingId` retrieves it, and the `complete` and `minutes` POST subroutes complete a meeting and add minutes. `POST /api/projects/:id/meetings/:meetingId/reschedule` accepts a future `startAt`, `durationMinutes` (15–480) and optional `reason`; `POST /api/projects/:id/meetings/:meetingId/cancel` accepts an optional `reason`. `GET /api/projects/meetings/upcoming?page=1` returns upcoming meetings in accessible active projects, paginated by 20. Project meetings are kept separate from personal meeting routes.

New meetings must belong to a project. Personal meeting creation and follow-up scheduling are no longer available; existing personal meeting records remain accessible under their existing permissions, including rescheduling and other actions.

Scheduling queues notifications and invitation emails for active project owner, collaborators and viewers. The email includes the supplied Meet link or meeting place and UTC meeting time; SMTP must be configured for delivery. Minutes updates also queue notifications and email links to the project. Access is checked again before queued project-meeting emails are sent; delivery already made cannot be recalled if membership later changes. The application does not create Google Calendar events or generate Meet links.

Project creation accepts an optional plain-text description (up to 2,000 characters) and one or more active departments. The first is the primary department used for project tasks. `PATCH /api/projects/:id` lets only the project owner update the name, description, departments, collaborators and viewers. The original primary department must remain selected; project code and owner cannot be changed. Existing single-department projects remain supported. Department membership does not grant project access; users must be selected as collaborators or viewers.

Project collaborators can add active people from their own reporting hierarchy as collaborators or viewers through the project page. `GET /api/projects/:id/collaborator-team` lists eligible people and `POST /api/projects/:id/collaborator-team` accepts `members` and `viewers` arrays. This is an additive operation: collaborators cannot remove people, change an existing person's access or edit project details. A newly added collaborator has the same ability to add their reporting team. Viewers remain read-only. The project owner can still manage project access, including retaining people added by collaborators outside the owner's own hierarchy. Project sharing does not grant access to unrelated task details.

Project updates notify the current owner, collaborators and viewers other than the actor. The project owner or a collaborator can submit a planned or active milestone for review with `POST /api/projects/milestones/:id/submit`. A project collaborator can approve it with `POST /api/projects/milestones/:id/approve`; approval marks the milestone completed and notifies the other project people. Viewers and administrators cannot submit or approve milestones. Completing milestones does not automatically complete the project. Email notifications require configured SMTP.

Project creation and updates save their notification events in the same project document. The backend retries queueing in-app and email deliveries every five seconds, using per-event delivery keys. The superadmin service-health endpoint reports projects with events still waiting to be queued. Milestone, task, meeting and other event paths do not yet use this outbox.

For retry-safe project creation, send an `Idempotency-Key` header containing 16–128 letters, digits, underscores or hyphens. Reuse the same key with the identical JSON body for a retry; a different body returns 409. The project creation form reuses its key while the form remains open. Clients that omit the key, or retry with a new key, can create duplicates.

For tasks linked to a project, the project owner or any collaborator may create tasks, with or without a milestone, and assign them to an active project owner or collaborator. Only the task creator can approve or decline submitted work. For tasks without a project, the accountable task owner remains the reviewer. Project viewers cannot create project tasks.

Project creation and owner-only updates accept up to 10 attachments returned by the existing authenticated upload endpoint. Project details return short-lived signed download URLs to authorized project users. Removing an attachment from a project does not delete the stored file.

Multipart uploads are limited to 30 requests per user and IP per 15 minutes and two concurrent requests per API process. Each request can contain up to five 25 MB files. The S3 credentials must allow `s3:DeleteObject` on the upload prefix so a failed batch can be cleaned up; cleanup failures are logged for operational follow-up. The concurrency limit applies separately to each API process.

Uploads require a healthy ClamAV service and are rejected if scanning is unavailable. The first start can take several minutes while ClamAV downloads its signatures. If the error persists, check the ClamAV container health and logs, network connectivity between the backend and `clamav:3310`, and whether the host has enough memory; backend logs report scanner connection failures and timeouts without logging file contents. Restarting or deploying the Compose services is required to apply scanner configuration changes. The upload transfer indicator reaches 100% before scanning, image processing and storage finish.

Admins can create departments from the Departments page using a name and unique code. When creating a manager, team lead or team member, admins can optionally select an active department. Existing users can be assigned or moved through User Management. Department assignment does not change reporting relationships or project access. `GET /api/projects/departments` lists active departments.

With Docker:

```sh
cd ..
docker compose up --build
```

Production images are built and deployed by the GitHub Actions workflow. Follow the root [production deployment guide](../README.md#production-deploy); do not add deployment credentials or the production environment file to Git.

## Health

Admin cannot create or promote a superadmin through user management. Existing superadmin accounts have the same application permissions as admin, including user management and read-only project and task monitoring, in addition to service monitoring. The superadmin owns service alerts and can view database connection status, storage reachability, worker scan status and notification delivery records. Every minute the API checks the configured S3 bucket with HeadBucket and records in-app alerts for storage or worker failure and recovery. HeadBucket requires the appropriate bucket permissions and checks reachability only, not object upload, download or deletion. A worker is unhealthy after a failed scan or three missed scan intervals; queue scan completion does not guarantee that individual notifications were delivered. Email is optional; configuration and SMTP acceptance do not prove delivery. Alerts are per API process, reset on restart, and require a running API and database. An external monitor must check `/health` and alert the superadmin when the API or database is unavailable; this application cannot alert independently during its own outage. Review existing legacy superadmin accounts before deployment; an active account can sign in. The old admin-role migration script must not be run after creating the superadmin because it treats this role as legacy.

```sh
curl http://localhost:4000/health
```

The health route returns `200` when MongoDB is connected and `503` when the API is alive but the database is unavailable.
# Phone number audit

User phone numbers are Indian mobile numbers stored as `+91` followed by 10 digits. The API accepts the 10-digit number with or without the `+91` country code and stores one representation. Phone login accepts either form. The prefix check validates the format; it does not verify that a number is assigned or reachable.

The application does not create a phone index or enforce unique phone numbers. Phone login rejects ambiguous matches. Removing the index from application code does not remove a phone index that already exists in MongoDB; changing a production index requires separate authorization and a verified backup.

The optional read-only check `NODE_ENV=production node scripts/migrate-phone-numbers.js` reports invalid or duplicate user IDs and records needing normalization. Before applying the migration, stop all application writers, take and verify a production backup, and obtain explicit approval. After resolving conflicts, run `NODE_ENV=production node scripts/migrate-phone-numbers.js --apply --confirm-app-stopped` only after approval. The script normalizes phone numbers and creates email and reporting indexes, but does not create a phone index. Use `NODE_ENV=development` for the development database. Do not run migrations automatically during deployment.

To resolve invalid or duplicate records during the approved maintenance window, create a private JSON file mapping affected user IDs to their corrected phone numbers, for example `{"user-id":"+91 98765 43210"}`. Keep it outside Git. Add `--resolutions /path/to/private-file.json` to both the check and apply commands. The check must report no conflicts before applying.

Normalization removes formatting and a leading `+`; it does not infer a country code. A local number and the same number with a country code are treated as different numbers.
