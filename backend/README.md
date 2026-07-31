# Skydecor Task Management Backend

Small Express + Mongoose API for task management.

## Run Locally

```sh
npm install
npm run db:seed
npm run dev
```

The seed creates default roles, Skydecor users, and laminate task records in MongoDB Atlas.
Set `SEED_USER_PASSWORD` in the backend env file before running seed data.

With Docker:

```sh
cd ..
docker compose up --build
```

Production-shaped compose uses the production env file and MongoDB Atlas:

```sh
cd ..
docker compose -f docker-compose.prod.yml up --build
```

## Health

```sh
curl http://localhost:4000/health
```

The health route returns `200` when MongoDB is connected and `503` when the API is alive but the database is unavailable.
