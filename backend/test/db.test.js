import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import mongoose from 'mongoose';
import { connectDatabase } from '../src/config/db.js';
import { env } from '../src/config/env.js';

const originalProduction = env.isProduction;
const originalUri = env.mongoUri;

afterEach(() => {
  mock.restoreAll();
  mongoose.connection.readyState = 0;
  env.isProduction = originalProduction;
  env.mongoUri = originalUri;
});

test('production refuses an omitted or test database before connecting', async () => {
  env.isProduction = true;
  const connect = mock.method(mongoose, 'connect', async () => {});
  for (const uri of ['mongodb://localhost:27017/', 'mongodb://localhost:27017/test', 'mongodb://localhost:27017/TEST']) {
    env.mongoUri = uri;
    await assert.rejects(connectDatabase(), /must specify a database other than test/);
  }
  assert.equal(connect.mock.callCount(), 0);
});

test('production uses the explicit database in MONGODB_URI', async () => {
  env.isProduction = true;
  env.mongoUri = 'mongodb://localhost:27017/production';
  let suppliedUri;
  mock.method(mongoose, 'connect', async (uri) => { suppliedUri = uri; mongoose.connection.readyState = 1; });
  await connectDatabase();
  assert.equal(suppliedUri, env.mongoUri);
});

test('invalid production MongoDB URI does not expose its contents', async () => {
  env.isProduction = true;
  env.mongoUri = 'not-a-uri-with-secret';
  await assert.rejects(connectDatabase(), { message: 'Invalid production MONGODB_URI' });
});

test('connectDatabase rejects when MongoDB is not connected after connect returns', async () => {
  mock.method(mongoose, 'connect', async () => {
    mongoose.connection.readyState = 2;
  });

  await assert.rejects(connectDatabase(), /did not reach connected state: connecting/);
});

test('connectDatabase resolves only after MongoDB is connected', async () => {
  mock.method(mongoose, 'connect', async () => {
    mongoose.connection.readyState = 1;
  });

  await connectDatabase();

  assert.equal(mongoose.connection.readyState, 1);
});
