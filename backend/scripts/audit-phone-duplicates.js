import mongoose from 'mongoose';
import { env } from '../src/config/env.js';

// Read-only audit: review duplicate IDs and back up the database before a separate migration.
const client = new mongoose.mongo.MongoClient(env.mongoUri);
try {
  await client.connect();
  const users = client.db().collection('users').find({}, { projection: { phone: 1 } });
  const numbers = new Map();
  const invalid = [];
  for await (const user of users) {
    const phone = String(user.phone || '');
    const digits = phone.replace(/\D/g, '');
    if (!/^[\d+().\s-]+$/.test(phone) || digits.length < 6 || digits.length > 20) {
      invalid.push(String(user._id));
      continue;
    }
    const ids = numbers.get(digits) || [];
    ids.push(String(user._id));
    numbers.set(digits, ids);
  }
  const duplicates = [...numbers.values()].filter((ids) => ids.length > 1);
  console.log(JSON.stringify({ invalidUserIds: invalid, duplicateUserIdGroups: duplicates }, null, 2));
  if (invalid.length || duplicates.length) process.exitCode = 1;
} finally {
  await client.close();
}
