import mongoose from 'mongoose';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { env } from '../src/config/env.js';
import { normalizePhone } from '../src/services/phone.service.js';

const apply = process.argv.includes('--apply');
const resolutionIndex = process.argv.indexOf('--resolutions');
const resolutions = resolutionIndex === -1 ? {} : JSON.parse(readFileSync(process.argv[resolutionIndex + 1], 'utf8'));
if (!resolutions || typeof resolutions !== 'object' || Array.isArray(resolutions)) throw new Error('Phone resolutions must be a JSON object keyed by user ID.');
if (apply && !process.argv.includes('--confirm-app-stopped')) {
  throw new Error('Stop all application writers and pass --confirm-app-stopped before applying. Back up production first.');
}

const client = new mongoose.mongo.MongoClient(env.mongoUri);
try {
  await client.connect();
  const users = client.db().collection('users');
  const records = await users.find({}, { projection: { phone: 1 } }).toArray();
  const knownIds = new Set(records.map((user) => String(user._id)));
  if (Object.keys(resolutions).some((id) => !knownIds.has(id))) throw new Error('A phone resolution references an unknown user ID.');
  const seen = new Map();
  const invalid = [];
  let needsNormalization = 0;
  for (const user of records) {
    const phone = normalizePhone(Object.hasOwn(resolutions, String(user._id)) ? resolutions[String(user._id)] : user.phone);
    if (!phone) { invalid.push(String(user._id)); continue; }
    if (phone !== user.phone) needsNormalization += 1;
    const ids = seen.get(phone) || [];
    ids.push(String(user._id));
    seen.set(phone, ids);
  }
  const duplicates = [...seen.values()].filter((ids) => ids.length > 1);
  let uniquePhoneIndex = null;
  try {
    const indexes = await users.indexes();
    uniquePhoneIndex = indexes.some((index) => index.unique === true && !index.partialFilterExpression && !index.sparse && Object.keys(index.key).length === 1 && index.key.phone === 1);
  } catch (error) {
    if (error.code === 26) uniquePhoneIndex = false;
    else {
      console.error('Unable to inspect phone indexes. Check database permissions.');
      process.exitCode = 1;
    }
  }
  console.log(JSON.stringify({ users: records.length, needsNormalization, uniquePhoneIndex, invalidUserIds: invalid, duplicateUserIdGroups: duplicates, mode: apply ? 'apply' : 'check' }, null, 2));
  if (uniquePhoneIndex === null) throw new Error('Phone migration cannot proceed without index inspection.');
  if (invalid.length || duplicates.length) {
    process.exitCode = 1;
  } else if (apply) {
    const changes = records.map((user) => ({ user, phone: normalizePhone(Object.hasOwn(resolutions, String(user._id)) ? resolutions[String(user._id)] : user.phone), temporary: `__phone_migration_${randomUUID()}` })).filter(({ user, phone }) => phone !== user.phone);
    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        for (const { user, temporary } of changes) {
          const result = await users.updateOne({ _id: user._id, phone: user.phone }, { $set: { phone: temporary } }, { session });
          if (result.matchedCount !== 1) throw new Error('A user changed during migration; stop writers and run the check again.');
        }
        for (const { user, temporary, phone } of changes) {
          const result = await users.updateOne({ _id: user._id, phone: temporary }, { $set: { phone } }, { session });
          if (result.matchedCount !== 1) throw new Error('Phone migration could not be completed.');
        }
      });
    } finally { await session.endSession(); }
    await users.createIndex({ email: 1 }, { unique: true });
    await users.createIndex({ phone: 1 }, { unique: true });
    await users.createIndex({ reportingTo: 1, status: 1 });
    console.log('Phone numbers normalized and unique indexes created.');
  }
} finally {
  await client.close();
}
