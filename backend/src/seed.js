import mongoose from 'mongoose';
import { connectDatabase } from './config/db.js';
import { Role } from './models/role.model.js';
import { Task } from './models/task.model.js';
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

const demoTasks = [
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

  const creator = await User.findOne({ status: 'active', role: { $in: ['admin', 'superadmin'] } }).sort({ role: 1, createdAt: 1 });
  const assignees = await User.find({ status: 'active', role: { $ne: 'superadmin' } }).sort({ createdAt: 1 });
  const assigneeByEmail = new Map(assignees.map((user) => [user.email, user]));
  let taskCount = 0;

  if (creator && assignees.length) {
    for (const [index, task] of demoTasks.entries()) {
      if (!(await Task.exists({ title: task.title }))) {
        const assignee = assigneeByEmail.get(task.assigneeEmail) || assignees[index % assignees.length];
        const { assigneeEmail, noteTitle, noteDescription, ...taskFields } = task;
        await Task.create({
          ...taskFields,
          assignee: assignee._id,
          createdBy: creator._id,
          completedBy: task.status === 'Done' ? assignee._id : undefined,
          notes: noteTitle && noteDescription ? [{ title: noteTitle, description: noteDescription, createdBy: creator._id }] : [],
        });
        taskCount += 1;
      }
    }
  } else {
    console.log('Skipped demo tasks; create one active admin/superadmin and one active non-superadmin user first');
  }

  console.log(`Seeded ${roleCount} roles`);
  console.log(`Seeded ${userCount} demo users`);
  console.log(`Seeded ${taskCount} demo tasks`);
}

seed()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => mongoose.disconnect());
