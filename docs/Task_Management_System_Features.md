# Task Management System — Complete Feature Requirements

**Scope:** Multiple Directors, departments, Managers, Team Leads and employees  
**Initial example:** Three Directors, with support for additional Directors through configuration  
**Document date:** 17 November 2026  
**Purpose:** Consolidated functional scope for planning and developing the system. Features below describe proposed requirements, not an existing implementation.

## 1. System objective

Build a task management platform that supports hierarchical delegation, clear accountability, reviews, approvals and reporting across multiple teams. Each Director must be able to trace authorised work from the original assignment through every Manager, Team Lead and employee involved.

The system must preserve both the organisation's reporting hierarchy and each task's actual delegation chain. These can differ for shared Managers and cross-department projects.

## 2. Organisation structure

- Support multiple Directors, departments, Managers, Team Leads and employees.
- Assign departments, teams and projects to one or more Directors.
- Allow Managers to report to multiple Directors where required.
- Record each employee's primary reporting Manager and optional project-specific reporting relationships.
- Allow employees to participate in multiple project teams.
- Support temporary reporting arrangements and substitute approvers during leave.
- Save effective dates and history for hierarchy changes.
- Provide an organisation chart and searchable employee directory.
- Keep roles and delegation depth configurable rather than hardcoding four levels.
- Prevent circular reporting and parent-task relationships.

### Example with three Directors

| Director | Example responsibility | Assignment chain |
| --- | --- | --- |
| Director 1 | Operations | Operations Manager → Site Team Lead → Site Employees |
| Director 2 | Sales and Marketing | Sales Manager → Sales Team Lead → Sales Executives |
| Director 3 | Finance and Administration | Finance Manager → Accounts Team Lead → Accounts Employees |

Responsibilities are configurable. The same Manager may receive separate tasks from all three Directors.

```mermaid
flowchart TD
    D1["Director 1"] --> M1["Operations Manager"]
    D2["Director 2"] --> M2["Sales Manager"]
    D3["Director 3"] --> M3["Finance Manager"]
    D2 --> M1
    D3 --> M1
    M1 --> T1["Site Team Leads"]
    M2 --> T2["Sales Team Leads"]
    M3 --> T3["Accounts Team Leads"]
    T1 --> E1["Site Employees"]
    T2 --> E2["Sales Employees"]
    T3 --> E3["Accounts Employees"]
```

The additional links to the Operations Manager illustrate shared reporting. They do not automatically grant access to every task owned by that Manager.

## 3. Roles and permissions

| Role | Main permissions |
| --- | --- |
| Director | View authorised company or departmental work, assign tasks, review performance, approve submissions and handle escalations. |
| Manager | Manage departmental work, delegate to Team Leads or employees, review submissions and report to the responsible Director. |
| Team Lead | Allocate team work, create subtasks, monitor employees and review deliverables. |
| Employee | View assigned work, update progress, record time, upload deliverables and submit for review. |
| Project Owner | Coordinate an authorised project across departments within granted permissions. |
| Administrator | Manage users, settings, workflows and permissions; confidential task access is separately controlled. |
| Guest or Client — optional | Access only explicitly shared tasks, files and approvals. |

Configure permissions for viewing, creating, assigning, delegating, editing, reviewing, approving, exporting, archiving and deleting. Enforce these permissions on individual tasks and files as well as departments and projects.

## 4. Multiple-Director management

| Feature | Required behaviour |
| --- | --- |
| Individual accounts | Every Director has a separate login, dashboard and permissions. |
| Department oversight | Map departments, teams and projects to one or more Directors. |
| Shared Managers | Allow a Manager to receive tasks from multiple Directors. |
| Original assignment | Preserve the task creator and originating Director when applicable. |
| Lead Director | Assign one accountable Lead Director to each Director-governed task or project. |
| Co-Directors | Add other Directors as collaborators, reviewers or approvers. |
| Visibility | Configure company-wide or restricted departmental/project access. |
| Cross-department work | Link contributions from teams overseen by different Directors. |
| Approval rules | Support approval by the Lead Director, any designated Director, all designated Directors or a defined sequence. |
| Priority conflicts | Flag competing deadlines and capacity shortages for Directors to resolve. |
| Deadline changes | Record the requester, approver, reason and affected assignments. |
| Handover | Transfer Director responsibility or appoint a substitute while preserving history. |
| Escalations | Route issues to the responsible Director or authorised substitute. |
| Consolidated reporting | Provide individual Director views and an authorised company-wide dashboard. |

A shared Manager must have one combined workload view across all Directors' assignments. Directors should see relevant capacity information without exposing confidential task details.

## 5. Hierarchical assignment and delegation

### Standard workflow

1. A Director creates a task and assigns it to a Manager.
2. The Manager executes it directly or delegates linked work to one or more Team Leads.
3. Team Leads assign subtasks to employees.
4. Employees update their work and submit deliverables.
5. Team Leads review employee submissions.
6. The Manager reviews the combined deliverables.
7. The responsible Director receives the final submission for approval or closure, according to the configured workflow.

Allow authorised users to assign directly to lower levels when needed. Preserve the actual assignment route and notify the relevant reporting owners according to policy.

### Delegation rules

| Rule | Expected behaviour |
| --- | --- |
| Parent accountability | Delegating work does not remove the Manager's accountability for the original task. |
| Delegation | Create linked assignments or subtasks and retain their parent relationships. |
| Reassignment | Transfer an existing assignment and record the previous owner, new owner and reason. |
| One accountable owner | Each task or subtask has one accountable owner and may have multiple collaborators. |
| Assignment acceptance | Optionally require acknowledgement or allow clarification requests. |
| Cross-team assignment | Require the relevant permission or receiving Manager's approval. |
| Deadline control | Child deadlines fit within parent deadlines unless an exception is approved. |
| Progress roll-up | Calculate parent progress using a defined method, such as completed subtasks or estimated effort. |
| Closure control | Block parent closure while mandatory subtasks or approvals remain pending. |
| Reopening | Record the reason and notify affected owners and reviewers. |
| Historical integrity | Reporting changes never rewrite previous delegation events. |

## 6. Task information

Every task should support:

- Unique task or ticket number.
- Title, description, expected outcome and acceptance criteria.
- Project, milestone, department and team.
- Creator and originating Director, where applicable.
- Accountable Lead Director and participating Co-Directors, where applicable.
- Accountable task owner, assigned Manager, current assignee and collaborators.
- Parent task, subtasks and related tasks.
- Priority: Low, Normal, High or Urgent.
- Start date, due date and optional due time.
- Estimated effort, actual time and progress.
- Checklist and required deliverables.
- Attachments, reference links, tags and custom fields.
- Dependencies and blocking reasons.
- Reviewers, approvers, approval order and escalation recipient.
- Visibility and access permissions.
- Recurrence settings and notification watchers.

## 7. Statuses and workflows

Suggested default workflow:

**New → Assigned → In Progress → Submitted for Review → Approved → Completed**

Additional statuses:

- Awaiting Acceptance.
- On Hold.
- Blocked.
- Changes Requested.
- Cancelled.

Departments may configure workflows, permitted transitions, mandatory fields and required reasons. Track Overdue as a separate deadline indicator, allowing a task to be both In Progress and Overdue.

## 8. Reviews and approvals

- Support single-level and multi-level reviews.
- Route reviews through Team Lead, Manager and Director as configured.
- Allow approval, rejection, changes requested and resubmission.
- Require feedback when rejecting work or requesting changes.
- Retain submitted file versions and review decisions.
- Support sequential and parallel approvals.
- Define how rejection affects a multi-approver submission.
- Prevent completion until required approvals are satisfied.
- Support delegated approvers and absence coverage.
- Track approval waiting time and escalate overdue decisions.

## 9. Hierarchy tracking and audit history

Display a task tree and chronological activity history showing:

- Creation and original assignment.
- Every delegation, reassignment and ownership transfer.
- Parent–child relationships and current responsibility at each level.
- Status, priority and deadline changes, including previous values.
- Progress updates and blocking reasons.
- Review decisions, rejection reasons and resubmissions.
- Deliverable and attachment versions.
- Changes to task access.
- Director decisions and approved exceptions.
- Actor, timestamp and reason where required.

Protect audit records from ordinary editing. When someone changes department, reporting Manager or employment status, explicitly transfer open work and retain the original history.

## 10. Core platform modules

| Module | Required features |
| --- | --- |
| Projects and milestones | Group work, define delivery milestones, assign project owners and track overall progress. |
| Subtasks and checklists | Break large tasks into deliverables with separate owners, deadlines and acceptance criteria. |
| Dependencies | Define prerequisites, flag waiting work and warn about downstream delays. |
| Collaboration | Comments, threaded discussions, mentions, internal notes and decision history. |
| Files | Upload documents and images, preserve versions and control access. |
| Notifications | Email and in-app alerts for assignments, edits, comments, submissions, approvals and deadlines. |
| Reminders | Upcoming deadlines, overdue follow-ups, recurring reminders and daily/weekly summaries. |
| Escalations | Configurable escalation for overdue, blocked, unacknowledged or review-pending work. |
| Workload planning | Show assigned effort, availability and capacity before assigning work. |
| Leave and handovers | Temporary delegation, substitute approvers and bulk transfer of open assignments. |
| Time tracking | Manual entries or timers, effort comparisons and optional timesheet approval. |
| Recurring work | Daily, weekly, monthly or custom schedules with a separate record for each occurrence. |
| Templates | Reusable tasks, projects, checklists, approval flows and standard operating procedures. |
| Automation | Trigger-based assignment, notification, reminder and escalation rules. |
| Search and filters | Find work by ID, text, owner, Director, department, team, project, status, priority, deadline or tag. |
| Saved views | Personal and shared views for overdue work, approvals, blocked tasks and other common filters. |
| Task views | List, Kanban, calendar, timeline, Gantt and workload views. |
| Bulk actions | Assign, reschedule, tag, update or archive tasks with permission checks and audit records. |
| Import and export | Excel/CSV task import and authorised Excel, CSV or PDF reports. |
| Mobile access | Responsive screens for updates, approvals, notifications and file uploads. |
| Integrations | Calendar, email, cloud storage and approved business tools through APIs and webhooks. |

## 11. Dashboards

| Dashboard | Information displayed |
| --- | --- |
| Individual Director | Authorised departments/projects, assignments issued, delays, escalations, milestones and pending decisions. |
| Consolidated Directors | Company-wide progress and shared delivery risks, subject to access permissions. |
| Manager | Department work, combined assignments from Directors, Team Lead workloads, blocked tasks and approvals. |
| Team Lead | Employee assignments, priorities, capacity, review submissions and deadlines. |
| Employee | My tasks, today's priorities, upcoming deadlines, mentions, blockers and changes requested. |
| Project | Milestones, dependencies, contributions, deadlines and unresolved issues. |

Allow authorised users to drill down from summary metrics to the underlying tasks, delegation chain and responsible people.

## 12. Reports and performance tracking

- Tasks created, completed, overdue, cancelled and reopened.
- On-time completion rate and average completion time.
- Time waiting for review or approval.
- Department, team and individual workload.
- Shared Manager workload across Directors.
- Estimated versus actual effort.
- Blocked work and blocking reasons.
- Deadline extensions and reassignment frequency.
- Project and milestone progress.
- Work delegated by each Director, Manager or Team Lead.
- Tasks awaiting Director decisions.
- Recurring task compliance.

Support date filters, scheduled delivery and authorised exports. Assess performance using complexity, quality and effort alongside task counts.

## 13. Security, administration and reliability

- Secure login, password reset and optional multi-factor authentication.
- Optional company single sign-on.
- Role-based and task-level permissions.
- Confidential projects and restricted attachments.
- Immediate access removal when accounts are deactivated.
- Preservation of records belonging to former employees.
- Protected audit logs.
- Encryption in transit and at rest.
- Automated backups and tested restoration.
- Retention, archiving and deletion policies.
- File-type and size restrictions, with malware scanning.
- Permission checks on search, notifications, downloads and exports.
- Reliable background jobs for reminders and recurring work.
- Monitoring and retry handling for failed notifications, jobs and integrations.
- Pagination and performance support for large task volumes.
- Time-zone, working-day and holiday configuration.

## 14. Recommended delivery phases

| Phase | Scope |
| --- | --- |
| First release | Multiple Directors, organisation hierarchy, permissions, task creation, multi-level delegation, subtasks, audit history, reviews, dashboards, email/in-app notifications, overdue escalation, attachments, search and basic reports. |
| Second phase | Workload planning, leave coverage, time tracking, recurring work, templates, advanced reports, bulk actions and imports/exports. |
| Later enhancements | Gantt views, complex automation, advanced integrations, single sign-on and optional guest/client access. |

Core access controls, audit history, backups and secure file handling are required from the first release. Final phasing should be agreed before estimating delivery dates and cost.

## 15. Key acceptance scenarios

1. Three Directors independently assign work to the same Manager; the Manager sees one combined workload while each task retains its originating Director.
2. A Manager delegates a parent task to two Team Leads, who assign subtasks to employees; authorised users can trace the complete task tree.
3. Delegating a task preserves the original Manager's accountability.
4. Employees submit work for review, and parent completion is blocked until mandatory subtasks and approvals are finished.
5. A task requiring all designated Directors' approvals cannot close after only one approval.
6. An overdue task escalates to its configured responsible Director rather than automatically notifying every Director.
7. Reassigning an employee to a different reporting Manager preserves historic delegation records and records any open-work transfers.
8. Restricted tasks remain protected in dashboards, search, notifications, files and exports.
9. A substitute Director or approver can act only within the recorded delegation scope and period.
10. Additional Directors and teams can be added through configuration without changing application code.

The essential outcome is that every authorised stakeholder can identify who is accountable, who is executing each part, what is pending, where work is blocked and how responsibility has changed over time.
