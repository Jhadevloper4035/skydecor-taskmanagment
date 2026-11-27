import { HeadBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { env } from '../config/env.js';
import { User } from '../models/user.model.js';
import { Notification } from '../models/notification.model.js';

const workers = new Map();
const alerted = new Map();
const storageClient = new S3Client({ region: env.s3.region, ...(env.s3.endpoint ? { endpoint: env.s3.endpoint, forcePathStyle: env.s3.forcePathStyle } : {}), maxAttempts: 1 });
let storage = { status: env.s3.bucket ? 'unknown' : 'not configured', checkedAt: null };

export function registerWorker(name, intervalMs) {
  workers.set(name, { startedAt: Date.now(), intervalMs, lastCompletedAt: null, lastFailedAt: null });
}

export async function runMonitoredWorker(name, operation) {
  const worker = workers.get(name);
  try {
    await operation();
    if (worker) { worker.lastCompletedAt = Date.now(); worker.lastFailedAt = null; }
  } catch (error) {
    if (worker) worker.lastFailedAt = Date.now();
    throw error;
  }
}

export function workerHealth(now = Date.now()) {
  return Object.fromEntries([...workers].map(([name, worker]) => {
    const lastRun = Math.max(worker.lastCompletedAt || 0, worker.lastFailedAt || 0);
    const stale = now - (lastRun || worker.startedAt) > worker.intervalMs * 3;
    const status = stale || (worker.lastFailedAt && worker.lastFailedAt >= (worker.lastCompletedAt || 0)) ? 'unhealthy' : lastRun ? 'healthy' : 'starting';
    return [name, { status, lastCompletedAt: worker.lastCompletedAt ? new Date(worker.lastCompletedAt) : null }];
  }));
}

export function storageHealth() { return storage; }

export async function checkStorage(client = storageClient) {
  if (!env.s3.bucket) return storage;
  try {
    await client.send(new HeadBucketCommand({ Bucket: env.s3.bucket }), { abortSignal: AbortSignal.timeout(5000) });
    storage = { status: 'reachable', checkedAt: new Date() };
  } catch {
    storage = { status: 'unreachable', checkedAt: new Date() };
  }
  return storage;
}

export async function checkServices(client = storageClient) {
  await checkStorage(client);
  const statuses = { storage: storage.status, ...Object.fromEntries(Object.entries(workerHealth()).map(([name, value]) => [name, value.status])) };
  for (const [name, status] of Object.entries(statuses)) {
    if (['unknown', 'starting', 'not configured'].includes(status)) continue;
    const failed = status === 'unreachable' || status === 'unhealthy';
    const previous = alerted.get(name);
    if (previous === failed || (previous === undefined && !failed)) { alerted.set(name, failed); continue; }
    try {
      const recipients = await User.find({ role: 'superadmin', status: 'active' }).select('_id').lean();
      if (!recipients.length) continue;
      await Notification.insertMany(recipients.map((user) => ({ user: user._id, channel: 'in-app', status: 'sent', title: `Service ${failed ? 'failure' : 'recovery'}: ${name}`, body: `${name} is ${status}. Open Notification Monitor for details.`, metadata: { type: 'service.health', service: name } })));
      alerted.set(name, failed);
    } catch {
      console.error('Service health alert could not be recorded');
    }
  }
}

export function startServiceMonitor() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try { await checkServices(); } catch { console.error('Service monitor failed'); } finally { running = false; }
  };
  run();
  const timer = setInterval(run, 60_000);
  timer.unref();
  return timer;
}
