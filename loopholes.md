# Skydecor Task Management — Security and Loophole Review
 
- **Repository:** github.com/Jhadevloper4035/skydecor-taskmanagment
- **Review date:** 2 December 2026
- **Method:** Code reading of the backend (auth, users, tasks, projects, meetings, todos, uploads), nginx, Docker, CI, the frontend auth flow, git history and `npm audit`. Nothing was run or exploited, so every finding comes from reading the code.
## Summary
 
The authentication core is solid: scrypt password hashing, rotating refresh tokens, atomic reset-code attempt tracking, signed attachment tokens, and no secrets in git history. The main problems are public exposure of staff data, an abusable login lockout, and several business-logic gaps in task and user management.
 
The earlier `loopholes.md` fixes (admin takeover of superadmin, atomic OTP attempts, in-app-only mark-as-read) check out in the code.
 
## Fix first
 
### 1. Real staff data is public
The repository is public. `docs/development-users-import.csv` and `docs/development-users.xlsx` appear to contain real names, `@skydecor.in` emails and mobile numbers. Login accepts email or phone, so these are valid usernames. `loopholes.md` also publicly lists known weak spots.
 
**Fix:** Remove the files and purge them from history with `git filter-repo` or BFG. Consider moving `loopholes.md` out of the public repository.
 
### 2. Anyone can lock any user out of login
The `login-account` limiter (10 attempts per 15 minutes) uses no IP in its key and counts successful logins as well (`rate-limit.middleware.js`, `auth.routes.js`). Ten bad requests from anywhere block a known account, including the admin.
 
**Fix:** Key the account limit by account plus IP, and count only failed attempts.
 
### 3. Self-approval on project tasks
A project member can create a task, assign it to themselves, submit it for review and approve it. `projectTaskPeople()` allows the creator as assignee, and `canApproveTask()` makes the creator the reviewer for project tasks (`task.controller.js`). Milestones already block this.
 
**Fix:** Reject `assignee === createdBy`, and require the reviewer to differ from the assignee.
 
### 4. A collaborator can reassign someone else's task
`canUpdateTask` includes collaborators, and `assignee` is not counted as a detail change. A collaborator with an assigner role (team-lead, manager or director) can move the task to their own report.
 
**Fix:** Allow reassignment only by the assignee, creator or accountable owner.
 
### 5. Managers can take over subordinate accounts
`updateUser` lets directors and managers change a subordinate's `email` and `phone`. A manager could set the email to their own, trigger a password reset, and act as that user. Email and role changes are also not audited; only lock and department changes are.
 
**Fix:** Make email and phone changes admin-only, and audit all of these changes.
 
### 6. Open redirect after login
`redirectTo` is checked only for a leading `/` and `//` (`useSignIn.ts`). `/\evil.com` passes, and the installed react-router has an advisory for exactly that backslash case. This is likely exploitable but was not tested.
 
**Fix:** Upgrade react-router-dom to 7.18.7 or later, and validate with `new URL()` against `window.location.origin`.
 
## Should fix
 
- **Setup secret is the JWT signing key.** `/auth/setup` compares the typed secret to `AUTH_SECRET`, which also signs access tokens and refresh tokens. The README says this is intentional. Add a separate `SETUP_SECRET`, and enforce a minimum length on `AUTH_SECRET` (currently only two placeholder strings are blocked in `env.js`).
- **Password reset can be brute-forced from many IPs.** Each reset request resets `attempts` to 0, and the limits are per IP and email only. Add per-account limits regardless of IP.
- **`phone` is not unique, but login matches on it.** Two accounts can collide, and one account's phone can shadow another's email at login. Add a normalized unique index and do not match phone against email.
- **Leaderboard is not scoped.** Any logged-in user sees every employee's name, ID and task stats (`listTaskLeaderboard`). The superadmin is included, and results are silently capped at 5000 tasks.
- **Admin can read, edit and delete everyone's personal todos.** The admin read-only guard covers tasks and projects but not todos.
- **No security headers on the app.** Neither nginx config sets HSTS, `X-Frame-Options` or CSP, so the app can be framed.
- **Attachment metadata is spoofable.** The attachment token signs only `key` and `checksum`, so `originalName`, `contentType` and `size` can be forged. There is also no malware scan, and CSV formula injection is possible.
- **Backend container runs as root.** Add `USER node` to the Dockerfile.
- **Frontend dependencies have advisories.** `npm audit` shows one high (react-router) and one low (quill). The backend shows 0. There is no dependency scanning in CI.
## Minor
 
- `restoreTask` is unreachable. Only admin passes its check, but the task router blocks admin writes, so archived tasks cannot be restored. The admin branch in `deleteTask` is likewise dead.
- Express 5 leaves `req.body` undefined when no body is sent. `login` and other handlers then throw a 500 and log a stack trace instead of returning 400.
- Reusing an old refresh token logs the user out of every device. Two tabs racing can trigger it.
- nginx `client_max_body_size 25m` is below the 5 x 10 MB upload limit.
- `.playwright-mcp/` snapshots are committed and should be gitignored.
## What checked out well
 
- Passwords hashed with scrypt, constant-time comparisons, reset codes stored only as HMAC hashes.
- Refresh token rotation with reuse detection, session versioning, and access-token revocation.
- Access token held in memory on the frontend, refresh token in an httpOnly cookie, no `dangerouslySetInnerHTML`.
- Regex inputs are escaped, query parsing blocks operator injection, and email HTML is escaped.
- nginx overwrites `X-Forwarded-For`, and the backend port is not published in production.
- No secrets, env files or cloud keys anywhere in git history.
## Sources
 
- Repository: https://github.com/Jhadevloper4035/skydecor-taskmanagment
- React Router redirect advisory: https://github.com/advisories/GHSA-wrjc-x8rr-h8h6
 