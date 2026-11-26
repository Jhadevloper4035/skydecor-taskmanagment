import mongoose from 'mongoose';
import { connectDatabase } from './config/db.js';
import { Meeting } from './models/meeting.model.js';
import { Role } from './models/role.model.js';
import { Task } from './models/task.model.js';
import { Todo } from './models/todo.model.js';
import { DEFAULT_USER_ROLES, User } from './models/user.model.js';
import { hashPassword } from './services/password.service.js';

const demoUsers = [
  ['Nirali Shah', 'superadmin@skydecor.in', '+919900000000', 'superadmin', ['Superadmin']],
  ['Rohan Mehta', 'admin@skydecor.in', '+919900000001', 'admin', ['Admin']],
  ['Kavita Patel', 'director1@skydecor.in', '+919900000002', 'director', ['Director']],
  ['Arjun Desai', 'director2@skydecor.in', '+919900000003', 'director', ['Director']],
  ['Meera Iyer', 'sales1@skydecor.in', '+919900000004', 'sales', ['Sales']],
  ['Karan Malhotra', 'sales2@skydecor.in', '+919900000005', 'sales', ['Sales']],
  ['Priya Nair', 'procurement1@skydecor.in', '+919900000006', 'procurement', ['Procurement']],
  ['Vivek Joshi', 'procurement2@skydecor.in', '+919900000007', 'procurement', ['Procurement']],
  ['Suresh Rao', 'manufacturing1@skydecor.in', '+919900000008', 'manufacturing', ['Manufacturing']],
  ['Anil Verma', 'manufacturing2@skydecor.in', '+919900000009', 'manufacturing', ['Manufacturing']],
  ['Pooja Sharma', 'production1@skydecor.in', '+919900000010', 'production', ['Production']],
  ['Harsh Trivedi', 'production2@skydecor.in', '+919900000011', 'production', ['Production']],
  ['Neha Kapoor', 'digital1@skydecor.in', '+919900000012', 'digital', ['Digital']],
  ['Rahul Bansal', 'digital2@skydecor.in', '+919900000013', 'digital', ['Digital']],
  ['Aarti Singh', 'audit1@skydecor.in', '+919900000014', 'audit', ['Audit']],
  ['Imran Khan', 'audit2@skydecor.in', '+919900000015', 'audit', ['Audit']],
].map(([name, email, phone, role, territories]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role,
  territories,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

const managerDemoUsers = [
  ['Aisha Khan', 'aisha.khan@salesops.test', '+919900000100', 'director1@skydecor.in', 'director2@skydecor.in', ['Sales Operations', 'Customer Support']],
  ['Dev Malhotra', 'dev.malhotra@operations.test', '+919900000101', 'director2@skydecor.in', 'director1@skydecor.in', ['Production Operations', 'Customer Support']],
  ['Sonal Gupta', 'sonal.gupta@digitalops.test', '+919900000126', 'director2@skydecor.in', 'director1@skydecor.in', ['Digital', 'Procurement']],
].map(([name, email, phone, directorEmail, additionalDirectorEmail, territories]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role: 'manager',
  directorEmail,
  additionalDirectorEmail,
  territories,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

const teamLeadDemoUsers = [
  ['Jaya Menon', 'jaya.menon@salesops.test', '+919900000102', 'aisha.khan@salesops.test', ['Sales Operations East']],
  ['Kunal Bhatia', 'kunal.bhatia@salesops.test', '+919900000103', 'aisha.khan@salesops.test', ['Sales Operations West']],
  ['Farah Ali', 'farah.ali@operations.test', '+919900000104', 'dev.malhotra@operations.test', ['Production Operations']],
  ['Saurabh Nanda', 'saurabh.nanda@operations.test', '+919900000105', 'dev.malhotra@operations.test', ['Manufacturing Operations']],
].map(([name, email, phone, managerEmail, territories]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role: 'team-lead',
  managerEmail,
  territories,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

const teamMembers = [
  ['Aarav Singh', 'aarav.singh@salesops.test', '+919900000106', 'sales', 'jaya.menon@salesops.test'],
  ['Isha Mehta', 'isha.mehta@salesops.test', '+919900000107', 'sales', 'jaya.menon@salesops.test'],
  ['Ritesh Kumar', 'ritesh.kumar@salesops.test', '+919900000108', 'sales', 'jaya.menon@salesops.test'],
  ['Sneha Jain', 'sneha.jain@salesops.test', '+919900000109', 'sales', 'jaya.menon@salesops.test'],
  ['Kabir Kapoor', 'kabir.kapoor@salesops.test', '+919900000110', 'sales', 'jaya.menon@salesops.test'],
  ['Tanvi Shah', 'tanvi.shah@salesops.test', '+919900000111', 'sales', 'kunal.bhatia@salesops.test'],
  ['Nikhil Arora', 'nikhil.arora@salesops.test', '+919900000112', 'sales', 'kunal.bhatia@salesops.test'],
  ['Riya Verma', 'riya.verma@salesops.test', '+919900000113', 'sales', 'kunal.bhatia@salesops.test'],
  ['Aman Sethi', 'aman.sethi@salesops.test', '+919900000114', 'sales', 'kunal.bhatia@salesops.test'],
  ['Pooja Nair', 'pooja.nair@salesops.test', '+919900000115', 'sales', 'kunal.bhatia@salesops.test'],
  ['Vikram Rao', 'vikram.rao@operations.test', '+919900000116', 'production', 'farah.ali@operations.test'],
  ['Ananya Bose', 'ananya.bose@operations.test', '+919900000117', 'production', 'farah.ali@operations.test'],
  ['Deepak Sharma', 'deepak.sharma@operations.test', '+919900000118', 'manufacturing', 'farah.ali@operations.test'],
  ['Kavya Iyer', 'kavya.iyer@operations.test', '+919900000119', 'manufacturing', 'farah.ali@operations.test'],
  ['Mohit Gupta', 'mohit.gupta@operations.test', '+919900000120', 'procurement', 'farah.ali@operations.test'],
  ['Priyanka Das', 'priyanka.das@operations.test', '+919900000121', 'procurement', 'saurabh.nanda@operations.test'],
  ['Sandeep Jain', 'sandeep.jain@operations.test', '+919900000122', 'production', 'saurabh.nanda@operations.test'],
  ['Nisha Patel', 'nisha.patel@operations.test', '+919900000123', 'manufacturing', 'saurabh.nanda@operations.test'],
  ['Rahul Khanna', 'rahul.khanna@operations.test', '+919900000124', 'production', 'saurabh.nanda@operations.test'],
  ['Simran Kaur', 'simran.kaur@operations.test', '+919900000125', 'manufacturing', 'saurabh.nanda@operations.test'],
].map(([name, email, phone, role, managerEmail]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role,
  managerEmail,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

// Four small teams make the hierarchy easy to exercise in a fresh development database.
const starterTeamLeads = [
  ['Maya Kapoor', 'maya.kapoor@sales-team.test', '+919900000127', 'aisha.khan@salesops.test', ['Sales Team']],
  ['Rohan Shah', 'rohan.shah@production-team.test', '+919900000128', 'dev.malhotra@operations.test', ['Production Team']],
  ['Anika Bose', 'anika.bose@digital-team.test', '+919900000129', 'sonal.gupta@digitalops.test', ['Digital Team']],
  ['Nitin Arora', 'nitin.arora@procurement-team.test', '+919900000130', 'sonal.gupta@digitalops.test', ['Procurement Team']],
].map(([name, email, phone, managerEmail, territories]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role: 'team-lead',
  managerEmail,
  territories,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

const starterTeamMembers = [
  ['Ishaan Roy', 'ishaan.roy@sales-team.test', '+919900000131', 'sales', 'maya.kapoor@sales-team.test'],
  ['Kriti Jain', 'kriti.jain@sales-team.test', '+919900000132', 'sales', 'maya.kapoor@sales-team.test'],
  ['Varun Mehta', 'varun.mehta@production-team.test', '+919900000133', 'production', 'rohan.shah@production-team.test'],
  ['Sonia Das', 'sonia.das@production-team.test', '+919900000134', 'production', 'rohan.shah@production-team.test'],
  ['Aman Verma', 'aman.verma@digital-team.test', '+919900000135', 'digital', 'anika.bose@digital-team.test'],
  ['Rhea Nair', 'rhea.nair@digital-team.test', '+919900000136', 'digital', 'anika.bose@digital-team.test'],
  ['Neel Joshi', 'neel.joshi@procurement-team.test', '+919900000137', 'procurement', 'nitin.arora@procurement-team.test'],
  ['Pallavi Singh', 'pallavi.singh@procurement-team.test', '+919900000138', 'procurement', 'nitin.arora@procurement-team.test'],
].map(([name, email, phone, role, managerEmail]) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  role,
  managerEmail,
  status: 'active',
  timezone: 'Asia/Kolkata',
}));

const legacyDemoTasks = [
  {
    title: 'Approve laminate shade catalogue updates',
    description: 'Review PVC, HPL, acrylic, wooden, and metallic laminate shade names before publishing.',
    acceptanceCriteria: 'All category shade names are checked, duplicates are marked, and approved names are ready for upload.',
    assigneeEmail: 'admin@skydecor.in',
    status: 'Review',
    priority: 'High',
    dueDate: new Date(Date.UTC(2026, 7, 1)),
    projectEpic: 'Laminate Catalogue',
    labels: ['demo', 'laminate', 'catalogue', 'admin'],
    dependenciesBlockers: 'Needs final shade spreadsheet from digital team.',
    technicalNotes: 'Keep category names aligned with product filters used on the website.',
    attachments: [{ key: 'seed/laminate-shade-catalogue.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', originalName: 'laminate-shade-catalogue.xlsx', size: 18432 }],
    estimate: '4 hours',
    definitionOfDone: 'Approved shade list is attached and ready for product entry.',
    noteTitle: 'Category coverage',
    noteDescription: 'PVC, HPL, acrylic, wooden, metallic, exterior, and compact laminate categories must be included.',
  },
  {
    title: 'Confirm laminate board production schedule',
    description: 'Plan next manufacturing batch for fast-moving Skydecor laminate categories.',
    acceptanceCriteria: 'Batch quantity, finish type, dispatch date, and responsible machine line are confirmed.',
    assigneeEmail: 'manufacturing1@skydecor.in',
    status: 'In Progress',
    priority: 'Critical',
    dueDate: new Date(Date.UTC(2026, 7, 2)),
    projectEpic: 'Manufacturing',
    labels: ['demo', 'laminate', 'manufacturing', 'production'],
    dependenciesBlockers: 'Waiting for resin stock confirmation from procurement.',
    technicalNotes: 'Prioritize high-demand HPL and PVC laminate SKUs first.',
    attachments: [{ key: 'seed/production-plan.pdf', contentType: 'application/pdf', originalName: 'production-plan.pdf', size: 22528 }],
    estimate: '1 day',
    definitionOfDone: 'Production schedule is confirmed and blocked SKUs are listed.',
    noteTitle: 'Production focus',
    noteDescription: 'Use this task to track manufacturing owner, priority, blocker, estimate, and due date fields.',
  },
  {
    title: 'Purchase raw material for laminate stock',
    description: 'Raise procurement requirement for paper, resin, adhesive, and packaging material.',
    acceptanceCriteria: 'Vendor, expected delivery date, quantity, and purchase priority are recorded.',
    assigneeEmail: 'procurement1@skydecor.in',
    status: 'To Do',
    priority: 'High',
    dueDate: new Date(Date.UTC(2026, 7, 3)),
    projectEpic: 'Procurement',
    labels: ['demo', 'laminate', 'procurement', 'stock'],
    dependenciesBlockers: 'Needs approved manufacturing quantity before purchase order.',
    technicalNotes: 'Keep supplier notes short and avoid storing pricing secrets in task comments.',
    attachments: [{ key: 'seed/procurement-requirement.csv', contentType: 'text/csv', originalName: 'procurement-requirement.csv', size: 8192 }],
    estimate: '6 hours',
    definitionOfDone: 'Purchase requirement is finalized and sent for PO approval.',
    noteTitle: 'Material checklist',
    noteDescription: 'Paper, resin, adhesive, protective film, and packaging should be checked.',
  },
  {
    title: 'Update laminate product photos on website',
    description: 'Replace outdated laminate swatch images for Skydecor product pages and category cards.',
    acceptanceCriteria: 'Each updated product has clean image, category label, alt text, and published status.',
    assigneeEmail: 'digital1@skydecor.in',
    status: 'Testing',
    priority: 'Medium',
    dueDate: new Date(Date.UTC(2026, 7, 4)),
    projectEpic: 'Digital Production',
    labels: ['demo', 'laminate', 'digital', 'website'],
    dependenciesBlockers: 'Needs approved shade catalogue and final image folder.',
    technicalNotes: 'Use compressed WebP where possible and keep original filenames traceable.',
    attachments: [{ key: 'seed/laminate-image-list.txt', contentType: 'text/plain', originalName: 'laminate-image-list.txt', size: 4096 }],
    estimate: '2 days',
    definitionOfDone: 'Updated images are visible on staging with no broken asset links.',
    noteTitle: 'Digital QA',
    noteDescription: 'Check desktop and mobile product listing pages after upload.',
  },
  {
    title: 'Follow up on laminate dealer task list',
    description: 'Call assigned dealers for laminate sample requests and record next actions in tasks.',
    acceptanceCriteria: 'Dealer response, sample requirement, next date, and owner note are added.',
    assigneeEmail: 'sales1@skydecor.in',
    status: 'In Progress',
    priority: 'High',
    dueDate: new Date(Date.UTC(2026, 7, 5)),
    projectEpic: 'Sales',
    labels: ['demo', 'laminate', 'sales', 'dealer'],
    dependenciesBlockers: 'Needs updated sample availability from manufacturing.',
    technicalNotes: 'Use task notes for follow-up summary only; do not recreate lead management.',
    attachments: [{ key: 'seed/dealer-followup-list.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', originalName: 'dealer-followup-list.xlsx', size: 16384 }],
    estimate: '1 day',
    definitionOfDone: 'Dealer follow-up status is updated and next task is clear.',
    noteTitle: 'Sales workflow',
    noteDescription: 'This keeps sales work inside task management without adding lead modules back.',
  },
  {
    title: 'Review Skydecor laminate department dashboard',
    description: 'Check task counts, overdue items, blocked items, and ownership across all departments.',
    acceptanceCriteria: 'Dashboard numbers match task list filters for Admin, Director, Sales, Procurement, Manufacturing, and Digital.',
    assigneeEmail: 'director1@skydecor.in',
    status: 'Blocked',
    priority: 'Critical',
    dueDate: new Date(Date.UTC(2026, 7, 6)),
    projectEpic: 'Director Review',
    labels: ['demo', 'laminate', 'director', 'dashboard'],
    dependenciesBlockers: 'Blocked until seed users are inserted into MongoDB.',
    technicalNotes: 'Use this as the manager review task after db:seed succeeds.',
    attachments: [{ key: 'seed/dashboard-review.pdf', contentType: 'application/pdf', originalName: 'dashboard-review.pdf', size: 12288 }],
    estimate: '3 hours',
    definitionOfDone: 'Director confirms every department has at least one assigned laminate task.',
    noteTitle: 'Review blocker',
    noteDescription: 'Database write permission must be fixed before seeded records appear in the app.',
  },
  {
    title: 'Close completed laminate sample dispatch task',
    description: 'Verify completed sample dispatch workflow for laminate catalogue samples.',
    acceptanceCriteria: 'Dispatch note, completion date, assignee, and completed-by fields are present.',
    assigneeEmail: 'sales2@skydecor.in',
    status: 'Done',
    priority: 'Medium',
    dueDate: new Date(Date.UTC(2026, 7, 7)),
    projectEpic: 'Sample Dispatch',
    labels: ['demo', 'laminate', 'samples', 'done'],
    dependenciesBlockers: 'None.',
    technicalNotes: 'Seeded done task for completed dashboard count.',
    attachments: [{ key: 'seed/sample-dispatch-note.pdf', contentType: 'application/pdf', originalName: 'sample-dispatch-note.pdf', size: 10240 }],
    estimate: '2 hours',
    definitionOfDone: 'Completed task appears in dashboard completed count.',
    completedAt: new Date(Date.UTC(2026, 6, 31)),
    noteTitle: 'Completed sample',
    noteDescription: 'Use this record to verify completedAt and completedBy display.',
  },
];

const dueInDays = (days) => new Date(Date.now() + days * 24 * 60 * 60 * 1000);

const scheduledManagerMeetings = [
  {
    title: 'Sales & Dealer Network project kickoff',
    agenda: 'Confirm today’s dealer follow-ups, sample priorities, and owners.',
    meetingType: 'in-person',
    location: 'Skydecor Experience Centre',
    externalAttendee: 'Sales Operations Team',
    organizerEmail: 'aisha.khan@salesops.test',
    attendeeEmails: ['jaya.menon@salesops.test', 'aarav.singh@salesops.test', 'isha.mehta@salesops.test'],
    daysAhead: 0,
    durationMinutes: 60,
  },
  {
    title: 'Dealer sample pipeline review',
    agenda: 'Review open Design Master and Acrylish sample requests and confirm follow-ups.',
    meetingType: 'online',
    location: 'https://meet.skydecor.test/sales-pipeline',
    externalAttendee: 'Priority Dealers',
    organizerEmail: 'aisha.khan@salesops.test',
    attendeeEmails: ['jaya.menon@salesops.test', 'ritesh.kumar@salesops.test', 'sneha.jain@salesops.test'],
    daysAhead: 2,
    durationMinutes: 45,
  },
  {
    title: 'Weekly sales project update',
    agenda: 'Share progress, blockers, and the next commitments for the Sales & Dealer Network project.',
    meetingType: 'in-person',
    location: 'Skydecor Sales Office',
    externalAttendee: 'Sales Operations Team',
    organizerEmail: 'aisha.khan@salesops.test',
    attendeeEmails: ['jaya.menon@salesops.test', 'aarav.singh@salesops.test', 'isha.mehta@salesops.test', 'kabir.kapoor@salesops.test'],
    daysAhead: 4,
    durationMinutes: 60,
  },
  {
    title: 'Operations daily production check-in',
    agenda: 'Confirm production priorities, quality checks, and dispatch blockers for today.',
    meetingType: 'in-person',
    location: 'Skydecor Operations Office',
    externalAttendee: 'Operations Team',
    organizerEmail: 'dev.malhotra@operations.test',
    attendeeEmails: ['farah.ali@operations.test', 'vikram.rao@operations.test', 'ananya.bose@operations.test'],
    daysAhead: 0,
    durationMinutes: 45,
  },
  {
    title: 'Operations quality and dispatch review',
    agenda: 'Review quality holds and confirm the next dispatch commitments.',
    meetingType: 'online',
    location: 'https://meet.skydecor.test/operations-quality',
    externalAttendee: 'Operations Team',
    organizerEmail: 'dev.malhotra@operations.test',
    attendeeEmails: ['farah.ali@operations.test', 'sandeep.jain@operations.test', 'priyanka.das@operations.test'],
    daysAhead: 2,
    durationMinutes: 45,
  },
  {
    title: 'Operations weekly capacity review',
    agenda: 'Review production capacity, material requirements, and next week’s work plan.',
    meetingType: 'in-person',
    location: 'Skydecor Operations Office',
    externalAttendee: 'Operations Team',
    organizerEmail: 'dev.malhotra@operations.test',
    attendeeEmails: ['saurabh.nanda@operations.test', 'deepak.sharma@operations.test', 'nisha.patel@operations.test'],
    daysAhead: 4,
    durationMinutes: 60,
  },
];

function meetingStart(daysAhead) {
  const startAt = dueInDays(daysAhead);
  startAt.setUTCHours(5, 30, 0, 0);
  return startAt;
}

const demoTasks = [
  {
    title: 'Review dealer sample requests for Design Master laminates',
    description: 'Check dealer sample requests, confirm stock availability, and assign the next follow-up for Design Master 1mm+ laminates.',
    assigneeEmail: 'jaya.menon@salesops.test',
    creatorEmail: 'aisha.khan@salesops.test',
    status: 'In Progress',
    priority: 'High',
    dueDate: dueInDays(2),
    projectEpic: 'Sales & Dealer Network',
    labels: ['sales', 'dealer', 'samples'],
  },
  {
    title: 'Share Acrylish laminate catalogue with priority dealers',
    description: 'Send the current Acrylish laminate catalogue to priority dealers and record the dealer response in the task note.',
    assigneeEmail: 'aarav.singh@salesops.test',
    creatorEmail: 'jaya.menon@salesops.test',
    status: 'To Do',
    priority: 'High',
    dueDate: dueInDays(3),
    projectEpic: 'Sales & Dealer Network',
    labels: ['sales', 'catalogue', 'acrylish'],
  },
  {
    title: 'Confirm FR Flexi laminate follow-up schedule',
    description: 'Call assigned dealers for FR Flexi laminate enquiries and confirm the next follow-up date and product requirement.',
    assigneeEmail: 'isha.mehta@salesops.test',
    creatorEmail: 'jaya.menon@salesops.test',
    status: 'To Do',
    priority: 'Medium',
    dueDate: dueInDays(4),
    projectEpic: 'Sales & Dealer Network',
    labels: ['sales', 'fr-flexi', 'follow-up'],
  },
  {
    title: 'Update dealer order pipeline for 0.8mm laminate range',
    description: 'Verify open dealer order requirements for the 0.8mm laminate range and flag orders that need a production commitment.',
    assigneeEmail: 'tanvi.shah@salesops.test',
    creatorEmail: 'kunal.bhatia@salesops.test',
    status: 'In Progress',
    priority: 'High',
    dueDate: dueInDays(5),
    projectEpic: 'Sales & Dealer Network',
    labels: ['sales', 'orders', '0.8mm'],
  },
  {
    title: 'Prepare weekly production plan for 1mm+ laminates',
    description: 'Prepare the production plan for fast-moving 1mm+ laminate designs, including quantity, finish, and required dispatch date.',
    assigneeEmail: 'farah.ali@operations.test',
    creatorEmail: 'dev.malhotra@operations.test',
    status: 'In Progress',
    priority: 'Critical',
    dueDate: dueInDays(2),
    projectEpic: 'Production & Quality',
    labels: ['operations', 'production', '1mm'],
  },
  {
    title: 'Verify Acrylish laminate quality before dispatch',
    description: 'Complete the final visual and finish-quality check for the Acrylish laminate batch before it moves to dispatch.',
    assigneeEmail: 'vikram.rao@operations.test',
    creatorEmail: 'farah.ali@operations.test',
    status: 'To Do',
    priority: 'High',
    dueDate: dueInDays(3),
    projectEpic: 'Production & Quality',
    labels: ['operations', 'quality', 'acrylish'],
  },
  {
    title: 'Confirm dispatch readiness for Soffitto panel orders',
    description: 'Check packing, dispatch documentation, and vehicle readiness for scheduled Soffitto panel orders.',
    assigneeEmail: 'sandeep.jain@operations.test',
    creatorEmail: 'saurabh.nanda@operations.test',
    status: 'To Do',
    priority: 'High',
    dueDate: dueInDays(4),
    projectEpic: 'Procurement & Dispatch',
    labels: ['operations', 'dispatch', 'soffitto'],
  },
  {
    title: 'Check raw material requirement for next laminate batch',
    description: 'Confirm paper, resin, adhesive, and protective-film requirements for the next scheduled laminate production batch.',
    assigneeEmail: 'priyanka.das@operations.test',
    creatorEmail: 'saurabh.nanda@operations.test',
    status: 'Backlog',
    priority: 'Medium',
    dueDate: dueInDays(6),
    projectEpic: 'Procurement & Dispatch',
    labels: ['operations', 'procurement', 'raw-material'],
  },
  {
    title: 'Review critical sales department task progress',
    description: 'Review overdue and blocked sales work across the department and confirm owners and recovery actions.',
    assigneeEmail: 'aisha.khan@salesops.test',
    creatorEmail: 'director1@skydecor.in',
    status: 'To Do',
    priority: 'Critical',
    dueDate: dueInDays(1),
    projectEpic: 'Director Review',
    labels: ['director', 'sales', 'critical'],
  },
  {
    title: 'Resolve laminate production material blockers',
    description: 'Coordinate with production and procurement to resolve material blockers affecting the next laminate batch.',
    assigneeEmail: 'dev.malhotra@operations.test',
    creatorEmail: 'director1@skydecor.in',
    status: 'In Progress',
    priority: 'Critical',
    dueDate: dueInDays(2),
    projectEpic: 'Director Review',
    labels: ['director', 'production', 'procurement', 'critical'],
  },
  {
    title: 'Approve critical dispatch recovery plan',
    description: 'Review the recovery plan for delayed dispatches and confirm accountable owners and completion dates.',
    assigneeEmail: 'sonal.gupta@digitalops.test',
    creatorEmail: 'director1@skydecor.in',
    status: 'To Do',
    priority: 'Critical',
    dueDate: dueInDays(3),
    projectEpic: 'Director Review',
    labels: ['director', 'dispatch', 'critical'],
  },
];

const aishaTodos = [
  { title: 'Review today\'s sales lead assignments', dueDate: dueInDays(1), status: 'Pending', priority: 'High' },
  { title: 'Confirm team lead weekly meeting agenda', dueDate: dueInDays(2), status: 'In-Progress', priority: 'Medium' },
  { title: 'Check overdue follow-ups with sales team', dueDate: dueInDays(3), status: 'Pending', priority: 'High' },
];

async function seed() {
  await connectDatabase();

  const demoPassword = process.env.SEED_USER_PASSWORD;
  if (!demoPassword) {
    throw new Error('Missing required env: SEED_USER_PASSWORD');
  }

  const passwordHash = await hashPassword(demoPassword);
  let roleCount = 0;
  let userCount = 0;

  for (const name of DEFAULT_USER_ROLES) {
    if (!(await Role.exists({ name }))) {
      await Role.create({ name, label: name.replaceAll('-', ' '), system: true });
      roleCount += 1;
    }
  }

  for (const user of demoUsers) {
    const result = await User.updateOne(
      { email: user.email },
      { $set: { ...user, passwordHash } },
      { upsert: true, runValidators: true },
    );
    if (result.upsertedCount || result.modifiedCount) userCount += 1;
  }

  const directors = await User.find({ email: { $in: managerDemoUsers.map((user) => user.directorEmail) } }).select('_id email');
  const directorByEmail = new Map(directors.map((director) => [director.email, director]));

  for (const { directorEmail, additionalDirectorEmail, ...user } of managerDemoUsers) {
    const director = directorByEmail.get(directorEmail);
    const additionalDirector = directorByEmail.get(additionalDirectorEmail);
    if (!director) throw new Error(`Missing seeded director: ${directorEmail}`);
    if (!additionalDirector) throw new Error(`Missing seeded director: ${additionalDirectorEmail}`);

    const result = await User.updateOne(
      { email: user.email },
      { $set: { ...user, manager: director._id, additionalDirectors: [additionalDirector._id], reportingTo: [director._id, additionalDirector._id], passwordHash } },
      { upsert: true, runValidators: true },
    );
    if (result.upsertedCount || result.modifiedCount) userCount += 1;
  }

  const managers = await User.find({ email: { $in: managerDemoUsers.map((user) => user.email) } }).select('_id email');
  const managerByEmail = new Map(managers.map((manager) => [manager.email, manager]));

  for (const { managerEmail, ...user } of [...teamLeadDemoUsers, ...starterTeamLeads]) {
    const manager = managerByEmail.get(managerEmail);
    if (!manager) throw new Error(`Missing seeded manager: ${managerEmail}`);

    const result = await User.updateOne(
      { email: user.email },
      { $set: { ...user, manager: manager._id, passwordHash } },
      { upsert: true, runValidators: true },
    );
    if (result.upsertedCount || result.modifiedCount) userCount += 1;
  }

  const allTeamLeads = [...teamLeadDemoUsers, ...starterTeamLeads];
  const teamLeads = await User.find({ email: { $in: allTeamLeads.map((user) => user.email) } }).select('_id email');
  const teamLeadByEmail = new Map(teamLeads.map((teamLead) => [teamLead.email, teamLead]));

  for (const { managerEmail, ...user } of [...teamMembers, ...starterTeamMembers]) {
    const teamLead = teamLeadByEmail.get(managerEmail);
    if (!teamLead) throw new Error(`Missing seeded team lead: ${managerEmail}`);

    const result = await User.updateOne(
      { email: user.email },
      { $set: { ...user, manager: teamLead._id, passwordHash } },
      { upsert: true, runValidators: true },
    );
    if (result.upsertedCount || result.modifiedCount) userCount += 1;
  }

  const hierarchyEmails = [
    ...demoUsers.filter((user) => user.role === 'director'),
    ...managerDemoUsers,
    ...teamLeadDemoUsers,
    ...teamMembers,
    ...starterTeamLeads,
    ...starterTeamMembers,
  ].map((user) => user.email);
  const hierarchyUsers = await User.find({ email: { $in: hierarchyEmails }, status: 'active' }).select('_id email');
  const userByEmail = new Map(hierarchyUsers.map((user) => [user.email, user]));
  const removedTasks = await Task.deleteMany({ title: { $in: legacyDemoTasks.map((task) => task.title) } });
  let taskCount = 0;
  let meetingCount = 0;
  let todoCount = 0;

  if (hierarchyUsers.length === hierarchyEmails.length) {
    for (const task of demoTasks) {
      if (!(await Task.exists({ title: task.title }))) {
        const assignee = userByEmail.get(task.assigneeEmail);
        const creator = userByEmail.get(task.creatorEmail);
        if (!assignee || !creator) throw new Error(`Missing task hierarchy user for: ${task.title}`);

        const { assigneeEmail, creatorEmail, ...taskFields } = task;
        await Task.create({
          ...taskFields,
          assignee: assignee._id,
          createdBy: creator._id,
          accountableOwner: creator._id,
        });
        taskCount += 1;
      }
    }

    const aisha = userByEmail.get('aisha.khan@salesops.test');
    if (!aisha) throw new Error('Missing seeded manager: aisha.khan@salesops.test');

    for (const todo of aishaTodos) {
      const result = await Todo.updateOne(
        { title: todo.title, assignedTo: aisha._id },
        { $set: { ...todo, assignedTo: aisha._id, createdBy: aisha._id } },
        { upsert: true, runValidators: true },
      );
      if (result.upsertedCount || result.modifiedCount) todoCount += 1;
    }
  } else {
    console.log('Skipped demo tasks; the seeded manager, team lead, and team member hierarchy is incomplete');
  }

  for (const meeting of scheduledManagerMeetings) {
    const organizer = userByEmail.get(meeting.organizerEmail);
    const attendees = meeting.attendeeEmails.map((email) => userByEmail.get(email));
    if (!organizer || attendees.some((attendee) => !attendee)) {
      throw new Error(`Missing seeded meeting user: ${meeting.title}`);
    }

    const { organizerEmail, attendeeEmails, daysAhead, ...meetingData } = meeting;
    const result = await Meeting.updateOne(
      { title: meeting.title, organizer: organizer._id },
      {
        $set: {
          ...meetingData,
          attendees: attendees.map((attendee) => attendee._id),
          startAt: meetingStart(daysAhead),
          timezone: 'Asia/Kolkata',
          status: 'SCHEDULED',
          history: [{ action: 'Scheduled', actor: organizer._id }],
        },
        $setOnInsert: { organizer: organizer._id },
      },
      { upsert: true },
    );
    if (result.upsertedCount || result.modifiedCount) meetingCount += 1;
  }

  console.log(`Seeded ${roleCount} roles`);
  console.log(`Seeded ${userCount} demo users`);
  console.log(`Removed ${removedTasks.deletedCount} legacy demo tasks`);
  console.log(`Seeded ${taskCount} demo tasks`);
  console.log(`Seeded or updated ${todoCount} Aisha Khan todos`);
  console.log(`Seeded or updated ${meetingCount} manager meetings`);
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
