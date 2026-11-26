import mongoose from 'mongoose';
import { env } from './env.js';

export async function connectDatabase() {
  if (env.isProduction) {
    let databaseName;
    try {
      databaseName = new mongoose.mongo.MongoClient(env.mongoUri).options.dbName;
    } catch {
      throw new Error('Invalid production MONGODB_URI');
    }
    if (!databaseName || databaseName.toLowerCase() === 'test') {
      throw new Error('Production MONGODB_URI must specify a database other than test');
    }
  }
  mongoose.set('strictQuery', true);
  await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 10000 });

  if (mongoose.connection.readyState !== 1) {
    throw new Error(`MongoDB did not reach connected state: ${databaseHealth().state}`);
  }

  console.log(`MongoDB connected to ${mongoose.connection.name}`);
}

export function databaseHealth() {
  const states = ['disconnected', 'connected', 'connecting', 'disconnecting'];
  return {
    state: states[mongoose.connection.readyState] || 'unknown',
    name: mongoose.connection.name || null,
  };
}
