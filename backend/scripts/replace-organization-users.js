import { connectDatabase } from '../src/config/db.js';
import { AuthSession } from '../src/models/auth-session.model.js';
import { User } from '../src/models/user.model.js';
import { queueWelcomeEmail } from '../src/services/notification.service.js';
import { hashPassword } from '../src/services/password.service.js';
import organizationUsers from '../data/organization-users.json' with { type: 'json' };

const passwordEnvironmentVariable = organizationUsers.password?.environmentVariable;
const initialPassword = process.env[passwordEnvironmentVariable];
if (!initialPassword) throw new Error(`${passwordEnvironmentVariable || 'SEED_USER_PASSWORD'} is required to import organization users`);
const directors = organizationUsers.users.filter((user) => user.role === 'director');
const managers = organizationUsers.users.filter((user) => user.role === 'manager');

const activeUser = ({ name, email, phone, designation, role, manager }) => ({
  name,
  email,
  phone,
  whatsappNumber: phone,
  designation,
  role,
  manager,
  reportingTo: manager ? [manager] : [],
  status: 'active',
  timezone: 'Asia/Kolkata',
});

async function createUser(user, password) {
  return User.create({ ...user, passwordHash: await hashPassword(password) });
}

async function replaceOrganizationUsers() {
  await connectDatabase();

  const privilegedUsers = await User.find({ role: { $in: ['superadmin', 'admin'] } }).select('_id').lean();
  if (!privilegedUsers.length) throw new Error('At least one admin or superadmin account must be retained');

  const removedUsers = await User.find({ role: { $nin: ['superadmin', 'admin'] } }).select('_id').lean();
  const removedUserIds = removedUsers.map((user) => user._id);
  if (removedUserIds.length) {
    await AuthSession.deleteMany({ user: { $in: removedUserIds } });
    await User.deleteMany({ _id: { $in: removedUserIds } });
  }

  const directorByEmail = new Map();
  for (const directorData of directors) {
    const director = await createUser(activeUser(directorData), initialPassword);
    directorByEmail.set(directorData.email, director);
  }

  const createdManagers = [];
  for (const managerData of managers) {
    const director = directorByEmail.get(managerData.reportsTo);
    if (!director) throw new Error(`Missing reporting director for ${managerData.name}`);
    const manager = await createUser(activeUser({ ...managerData, manager: director._id }), initialPassword);
    createdManagers.push({ manager, director });
  }

  await Promise.all([
    ...[...directorByEmail.values()].map((director) => queueWelcomeEmail(director)),
    ...createdManagers.map(({ manager, director }) => queueWelcomeEmail(manager, director)),
  ]);

  console.log(JSON.stringify({ preservedPrivilegedAccounts: privilegedUsers.length, removedNonAdminUsers: removedUserIds.length, createdDirectors: directors.length, createdManagers: createdManagers.length }));
}

replaceOrganizationUsers()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
