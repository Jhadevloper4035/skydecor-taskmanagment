import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { normalizePhone } from '../src/services/phone.service.js';

// Read-only audit: review duplicate IDs and back up the database before a separate migration.
const client = new mongoose.mongo.MongoClient(env.mongoUri);
try {
  await client.connect();
  const users = client.db().collection('users').find({}, { projection: { phone: 1 } });
  const numbers = new Map();
  const invalid = [];
  for await (const user of users) {
    const phone = normalizePhone(user.phone);
    if (!phone) {
      invalid.push(String(user._id));
      continue;
    }
    const ids = numbers.get(phone) || [];
    ids.push(String(user._id));
    numbers.set(phone, ids);
  }
  const duplicates = [...numbers.values()].filter((ids) => ids.length > 1);
  console.log(JSON.stringify({ invalidUserIds: invalid, duplicateUserIdGroups: duplicates }, null, 2));
  if (invalid.length || duplicates.length) process.exitCode = 1;
} finally {
  await client.close();
}
