# Skydecor Task and Project Management — Project Context

## Purpose and scope

This repository is a task and project management application. It helps teams assign and track work, meet deadlines, collaborate on projects, schedule meetings, and receive notifications. Read this context and inspect the relevant code before planning or making changes.

The current product is not a sales CRM. Lead capture, lead pipelines, customer conversion, WhatsApp integrations, and the former CRM architecture are not requirements for this application. Add such features only when separately requested and approved.

This document describes the existing project and its established working principles, not a guarantee that every feature is complete. Where code, documentation, or an approved requirement disagree, identify the conflict and ask for a decision rather than silently changing policy.

## Technology and structure

- `frontend/`: React, TypeScript, Vite, React Router and React Bootstrap.
- `backend/`: Node.js, Express, JavaScript, Mongoose and MongoDB.
- Attachments use S3-compatible object storage and short-lived signed download URLs.
- Docker Compose supports development and production; GitHub Actions builds and deploys the application.
- Follow the existing npm package roots and project conventions. Do not replace the stack or introduce a second package manager without a requirement.

Consult the root and backend READMEs, package scripts, routes, models, tests, and deployment configuration for current details. The backend package metadata may still contain an old CRM name; it does not define product scope.

## Users and permissions

The application has an admin, directors, managers, team leads and operational users. Reporting relationships and task participation determine record visibility. The current implementation also includes a monitoring-only superadmin. Roles and access rules can vary by route, so inspect and enforce the actual backend authorization for each operation; UI visibility is not authorization.

The current task routes allow admin monitoring reads and restrict admin task mutations. Project owners are the authenticated creators. Project collaborators can participate according to the relevant endpoint rules; project viewers have read-only project access. Project membership alone does not grant access to all project tasks. Departments are created by admins.

Project collaborators may add active members of their own reporting hierarchy as project collaborators or viewers. This permission is additive: it does not permit removing people, changing existing access levels, or editing project details. Newly added collaborators have the same ability for their reporting teams. The project owner retains project-management controls.

Preserve record-level checks, reporting hierarchy, ownership, collaborator and viewer boundaries. Do not infer access from a client-supplied role or user ID. If a requested change conflicts with an established authorization decision, report it and obtain a decision.

## Core workflows

### Tasks

- Tasks support assignment, delegation and reassignment, priorities, deadlines, notes, attachments, status and activity history. Ticket numbers use the existing `T-` format.
- The current statuses are Backlog, To Do, In Progress, Review, Testing, Blocked and Done. Deadline and priority are immutable after task creation.
- Assigned users submit work for review. The task creator reviews project tasks; the accountable owner reviews tasks without a project. A decline requires a text note. Preserve submission and decision history.
- Task visibility follows backend task scope, including the reporting hierarchy and permitted participants. Archived records and restoration follow the existing authorization and audit rules.

### Projects and milestones

- A project has an owner, departments, collaborators, viewers and optional attachments. The server assigns the creator as owner and generates its project code.
- Milestones belong to a project; tasks may belong to a project and optionally a milestone. Project, milestone and task views remain separate.
- Milestone submission and approval use the existing review workflow. Inspect the current implementation and tests when changing eligibility or decisions.
- Project progress gives each non-cancelled milestone equal weight. It uses the requesting user's visible tasks; a milestone without visible tasks contributes zero and tasks without a milestone do not contribute.

### Meetings and personal work

Meetings support scheduling, participants, rescheduling, cancellation, completion, notes and follow-ups. Use UTC timestamps and the user's configured IANA timezone for time-sensitive display and scheduling. Preserve meeting history and ensure superseded reminders do not send. Personal todos are separate from assigned tasks.

### Notifications and operations

The app supports in-app notifications and optional SMTP email. Existing delivery records, retries and outbox processing should be preserved. SMTP acceptance is not proof of recipient delivery. Monitoring currently has gaps; do not describe email configuration as a successful health check or claim all service failures are monitored. Use `loopholes.md` as a list of findings to verify, not as proof that a fix has been completed.

## Security and data handling

- Enforce authentication, authorization and validation on the server for every sensitive operation. Use least privilege and preserve record-level access.
- Never commit or log passwords, tokens, OTPs, database credentials, API keys, private keys, secrets or unnecessary personal information. Store password hashes, not plaintext passwords.
- Validate external input and uploaded file size, type and content. Preserve signed attachment access and upload cleanup safeguards.
- Return safe production errors; do not expose stack traces or sensitive configuration. Audit sensitive mutations where the application already requires it.
- Use exactly one shared environment file per mode: `backend/.env.development` and `backend/.env.production`. Keep them ignored and do not add local override files. Browser-exposed `VITE_*` values must not contain secrets.
- Production data and infrastructure require care: do not seed, migrate, restore, delete or deploy against production unless explicitly authorized. Back up and verify before approved destructive or migration work.

## Engineering approach

Security comes first. Understand the request, existing flow, roles, data, validation, failure cases and tests before editing. Design the smallest complete solution that meets the requirement. Prefer readable code, existing utilities and project conventions; avoid speculative features, dependencies and layers. Preserve unrelated work in a dirty worktree.

Keep functions focused, validate at trust boundaries, handle errors clearly, and use comments to explain non-obvious decisions. Use pagination for potentially large lists and server-side aggregates for complete dashboard counts. Do not add caches, queues, services or abstractions without a real need.

For changes, trace the request from route through authorization, validation, business logic and persistence. Preserve task, review, assignment and meeting history where applicable. Add focused regression tests for important behavior and authorization boundaries.

## Verification and handoff

Run relevant checks from the appropriate package directory:

```sh
cd backend
npm test
npm run check
```

```sh
cd frontend
npm run lint
npm run build
```

Use focused tests where appropriate, then broader checks proportionate to the change. Check the diff for whitespace and conflict markers. Report what changed, tests run and their results, remaining gaps, and any unverified browser, storage or production behavior. Do not claim an incomplete feature or failed test is complete.
