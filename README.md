# Skydecor Task Management

React + Express + MongoDB Atlas task-management app for assigning work, tracking deadlines, sharing attachments, and notifying users.

## Credentials And Env

Do not commit user IDs, passwords, Atlas URIs, AWS keys, or auth secrets.

Local and production values must stay in ignored env files:

- Root compose env: `.env`
- Backend development: `backend/.env.development`
- Backend production: `backend/.env.production`
- Frontend development: `frontend/.env.development`
- Frontend production: `frontend/.env.production`

Required values include Atlas MongoDB, S3, `AUTH_SECRET`, `CORS_ORIGIN`, `VITE_API_BASE_URL`, and `SEED_USER_PASSWORD` when running seed data.

## Run Locally

```sh
docker compose up -d --build
```

Backend health:

```sh
curl http://localhost:4000/health
```

Frontend health:

```sh
curl http://localhost:5173/healthz
```

Production uses MongoDB Atlas and S3. Do not add a local MongoDB service to Docker Compose.

## Seed Data

```sh
cd backend
npm run db:seed
```

The seed creates roles, users, and starter task records in MongoDB Atlas. Keep seed credentials out of this README and share them only through the approved private channel.

## Task Management Flow

1. Admin or superadmin creates a task with title, assignee, deadline, status, priority, labels, blockers, notes, and definition of done.
2. Every task gets a unique ticket number in `T-######` format.
3. Attachments upload before the task is saved. Upload progress is shown, and save is blocked until upload succeeds.
4. Uploaded files are stored through S3 and shown with download buttons on task detail pages for both admin and assigned users.
5. The assigned user receives an in-app notification with sender name, sender role, ticket number, unread count, and an `Open Task` action.
6. Sidebar and task pages separate work into `Notifications`, `Create Task`, `All Tasks`, `My Tasks`, `Pending Tasks`, and `Exceeded Deadline`.
7. Task notes are displayed as a timeline with author name, role, time, description, and downloadable note attachments.
8. Admins can filter, update, reassign, and review team tasks. Assigned users can view and update the tasks they own.

## Production Deploy

Provision upload storage:

```sh
cd terraform
terraform init
terraform apply
```

Run production containers:

```sh
docker compose -f docker-compose.prod.yml up -d --build
```

Checks:

```sh
curl http://localhost:4000/health
curl http://localhost:5173/healthz
```
