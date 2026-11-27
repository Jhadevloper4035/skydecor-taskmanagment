import assert from 'node:assert/strict';
import { test } from 'node:test';
import { env } from '../src/config/env.js';
import { User } from '../src/models/user.model.js';
import { Notification } from '../src/models/notification.model.js';
import { checkServices, registerWorker, runMonitoredWorker, storageHealth, workerHealth } from '../src/services/service-monitor.service.js';

test('superadmin receives storage failure and recovery alerts', async () => {
  const originalBucket = env.s3.bucket;
  const originalFind = User.find;
  const originalInsert = Notification.insertMany;
  const alerts = [];
  try {
    env.s3.bucket = 'test-bucket';
    User.find = () => ({ select() { return this; }, lean: async () => [{ _id: 'superadmin' }] });
    Notification.insertMany = async (items) => { alerts.push(...items); };
    await checkServices({ send: async () => { throw new Error('unavailable'); } });
    assert.equal(storageHealth().status, 'unreachable');
    await checkServices({ send: async () => { throw new Error('unavailable'); } });
    await checkServices({ send: async () => ({}) });
    assert.equal(storageHealth().status, 'reachable');
    assert.deepEqual(alerts.map((item) => item.title), ['Service failure: storage', 'Service recovery: storage']);
    registerWorker('alert test worker', 60_000);
    await assert.rejects(runMonitoredWorker('alert test worker', async () => { throw new Error('failed'); }));
    await checkServices({ send: async () => ({}) });
    await runMonitoredWorker('alert test worker', async () => {});
    await checkServices({ send: async () => ({}) });
    assert.deepEqual(alerts.slice(2).map((item) => item.title), ['Service failure: alert test worker', 'Service recovery: alert test worker']);
    assert.ok(alerts.every((item) => item.user === 'superadmin' && item.channel === 'in-app'));
  } finally {
    env.s3.bucket = originalBucket;
    User.find = originalFind;
    Notification.insertMany = originalInsert;
  }
});

test('worker reports failures, recovery, and a stale scan', async () => {
  registerWorker('test worker', 1000);
  await assert.rejects(runMonitoredWorker('test worker', async () => { throw new Error('failed'); }));
  assert.equal(workerHealth()['test worker'].status, 'unhealthy');
  await runMonitoredWorker('test worker', async () => {});
  const recovered = workerHealth();
  assert.equal(recovered['test worker'].status, 'healthy');
  assert.equal(workerHealth(recovered['test worker'].lastCompletedAt.getTime() + 3001)['test worker'].status, 'unhealthy');
});
