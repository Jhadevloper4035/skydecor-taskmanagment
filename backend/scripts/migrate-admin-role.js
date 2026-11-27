import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/db.js';
import { User } from '../src/models/user.model.js';
import { planAdminMigration } from '../src/services/admin-migration.service.js';
import { revokeAllSessions } from '../src/services/auth-session.service.js';

async function migrate() {
  await connectDatabase();
  const admins = await User.find({ role: 'admin' }).select('_id status').limit(2).lean();
  const legacy = await User.find({ role: 'superadmin' }).select('_id status').limit(2).lean();
  if (legacy.length) throw new Error('This migration is retired because superadmin is an active role.');

  const plan = planAdminMigration(admins, legacy);
  if (!plan) {
    console.log('No legacy superadmin account needs migration.');
    return;
  }
  const action = plan === 'retire-legacy' ? 'deactivate the legacy superadmin and retain the existing admin' : 'promote the existing superadmin account to admin';
  if (!process.argv.includes('--apply')) {
    console.log(`Dry run: would ${action}. Run with --apply to proceed.`);
    return;
  }
  const update = plan === 'retire-legacy'
    ? { role: 'retired', status: 'inactive', passwordChangedAt: new Date() }
    : { role: 'admin', passwordChangedAt: new Date() };
  await revokeAllSessions(legacy[0]._id);
  const result = await User.updateOne({ _id: legacy[0]._id, role: 'superadmin', status: legacy[0].status }, { $set: update });
  if (result.modifiedCount !== 1) throw new Error('The account changed during migration; no update was applied.');
  console.log(`Migration complete: ${action}.`);
}

try {
  await migrate();
} catch (error) {
  console.error('Admin migration failed:', error.message);
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
