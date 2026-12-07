# Skydecor Task Management

React + Express + MongoDB Atlas task-management app for assigning work, tracking deadlines, sharing attachments, and notifying users.

## Credentials And Env

Do not commit user IDs, passwords, Atlas URIs, AWS keys, or auth secrets.

Use exactly two ignored environment files for API settings. `VITE_*` values are browser-visible; local builds can read them from these files, while production CI reads `VITE_API_BASE_URL` from a GitHub environment variable.

- Development: `backend/.env.development`
- Production: `backend/.env.production`

Required values include Atlas MongoDB, S3, `AUTH_SECRET`, `CORS_ORIGIN`, `VITE_API_BASE_URL`, and `SEED_USER_PASSWORD` when running seed data.

Uploads require ClamAV. Docker Compose starts a private ClamAV service with a persistent signature database; its initial signature download can take time. Uploads fail closed until scanning is available. When running the backend directly, run a trusted local clamd on port 3310 or set `CLAMAV_HOST` to a trusted private host. The scanner checks new uploads; existing stored attachments are not scanned retroactively. CSV uploads reject cells that could be interpreted as formulas.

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

To enable admin setup, configure a separate `SETUP_SECRET` of at least 32 characters in the backend environment (or the GitHub secret used for deployment). Visit `/auth/setup-admin` with that secret when no admin exists. Setup is unavailable without it. Keep it private and use HTTPS. `AUTH_SECRET` must also be at least 32 characters in production and must differ from `SETUP_SECRET`.

Existing installations with a legacy superadmin must migrate that account. The migration keeps an existing admin and deactivates the legacy account without deleting its history; if there is no admin, it promotes the existing active superadmin instead. It refuses to guess if there are multiple accounts. After taking a verified production database backup and deploying the new backend, find the backend container with `docker ps`, then run a dry run and inspect the result:

```sh
docker exec BACKEND_CONTAINER node scripts/migrate-admin-role.js
docker exec BACKEND_CONTAINER node scripts/migrate-admin-role.js --apply
```

Replace `BACKEND_CONTAINER` with the backend container name. The second command changes production users; run it only after reviewing the dry run. A migrated account must sign in again.

```sh
cd backend
npm run db:seed
```

The seed creates roles, users, and starter task records in MongoDB Atlas. Keep seed credentials out of this README and share them only through the approved private channel.

## Task Management Flow

1. Admin creates a task with title, assignee, deadline, status, priority, labels, blockers, notes, and definition of done.
2. Every task gets a unique ticket number in `T-######` format.
3. Attachments upload before the task is saved. Upload progress is shown, and save is blocked until upload succeeds.
4. Uploaded files are stored through S3 and shown with download buttons on task detail pages for both admin and assigned users.
5. The assigned user receives an in-app notification with sender name, sender role, ticket number, unread count, and an `Open Task` action.
6. Sidebar and task pages separate work into `Notifications`, `Create Task`, `All Tasks`, `My Tasks`, `Pending Tasks`, and `Exceeded Deadline`.
7. Task notes are displayed as a timeline with author name, role, time, description, and downloadable note attachments.
8. Admins can filter, update, reassign, and review team tasks. Assigned users can view and update the tasks they own.

## Production Deploy

GitHub Actions builds backend and frontend images, pushes them to Docker Hub, then connects to Lightsail and pulls those image tags. Each deployment reads the latest GitHub secrets and sends the application settings over SSH. Compose and Docker login use temporary files in `/dev/shm`, which are removed after deployment. Docker stores the resulting environment in the backend container configuration, accessible to users with Docker access.

One-time Lightsail preparation (replace `ubuntu` if the server uses a different deploy user):

```sh
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2 || sudo apt-get install -y docker.io docker-compose-plugin
sudo usermod -aG docker ubuntu
sudo install -d -m 700 -o "$USER" -g "$USER" /opt/skydecor-task
```

The workflow sets `NODE_ENV=production`, `PORT=4000` and `TRUST_PROXY=1`. It derives the Nginx domain and certificate path from the GitHub `APP_WEB_URL` secret. That domain must match an existing certificate at `/etc/letsencrypt/live/<domain>/`. `VITE_API_BASE_URL` is browser-visible and is baked into the frontend image during CI.

Before the first deployment, point `taskmanager.skydecor.in` to the Lightsail public IP, open ports 80 and 443 in the Lightsail firewall, and obtain a Let's Encrypt certificate on the server. The standalone command requires port 80 to be free; if another web server already uses it, arrange a maintenance window and stop it first.

```sh
sudo apt-get install -y certbot
sudo mkdir -p /var/www/certbot
sudo certbot certonly --standalone -d taskmanager.skydecor.in
```

After the first deployment, configure renewal to use the running proxy's challenge directory and reload Nginx when a certificate is renewed:

```sh
sudo certbot reconfigure --cert-name taskmanager.skydecor.in --webroot -w /var/www/certbot
sudo sh -c 'printf "#!/bin/sh\ndocker kill --signal HUP skydecor-task-nginx\n" > /etc/letsencrypt/renewal-hooks/deploy/reload-taskmanager.sh'
sudo chmod 755 /etc/letsencrypt/renewal-hooks/deploy/reload-taskmanager.sh
sudo certbot renew --dry-run
```

Ensure the system's Certbot renewal timer is enabled. See [Certbot's webroot documentation](https://eff-certbot.readthedocs.io/en/stable/using.html#webroot).

Create a GitHub **production environment** and configure:

- Variables (or secrets): `DOCKERHUB_USERNAME` and `VITE_API_BASE_URL` (`https://taskmanager.skydecor.in/api`).
- Secrets: `DOCKERHUB_TOKEN`, `LIGHTSAIL_HOST`, `LIGHTSAIL_USER`, `LIGHTSAIL_APP_DIR` (`/opt/skydecor-task`), `LIGHTSAIL_SSH_KEY`, and `LIGHTSAIL_SSH_KNOWN_HOSTS`.
- Application secrets required by the deploy: `AUTH_SECRET`, `MONGODB_URI`, `CORS_ORIGIN`, `APP_WEB_URL`, `AWS_REGION`, and `S3_BUCKET`. Set both URLs to `https://taskmanager.skydecor.in`.
- Additional application secrets when used: `APP_NAME`, `AWS_DEFAULT_REGION`, `S3_UPLOAD_PREFIX`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, and `SMTP_FROM`. Set all four SMTP identity settings together to enable email.

Generate the known-hosts value from a trusted administrator machine, verify its fingerprint against Lightsail, and save the complete output as `LIGHTSAIL_SSH_KNOWN_HOSTS`:

```sh
ssh-keyscan -H your-lightsail-host
```

Push to `main`, or run the **CI and Deploy to Lightsail** workflow manually. Three sequential jobs build and test the application, build and push both Docker images, then connect to Lightsail and deploy the images for that commit with `docker compose up --wait`. Each production job uses the GitHub production environment and may require its configured approval. The deployment allows up to 15 minutes for container readiness, including the initial ClamAV signature download. If ClamAV remains unhealthy, inspect its health status and logs on the host; uploads remain unavailable until the scanner is healthy.

To apply changed GitHub secrets, run the workflow again or push to `main`. Editing the local ignored `.env.production` file does not update GitHub secrets.

The production `MONGODB_URI` must include its database name in the URI path (for example, `/production` before any query string). The backend refuses to start in production if the name is missing or is `test`, preventing MongoDB's default `test` database from being used. Development uses its configured URI unchanged.
