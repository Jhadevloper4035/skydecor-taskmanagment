import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { listFailedEmailNotifications, listNotificationHistory, listUnreadNotifications, markNotificationsRead } from '../src/controllers/notification.controller.js';
import { Notification } from '../src/models/notification.model.js';
import { Task } from '../src/models/task.model.js';

const originalNotificationFind = Notification.find;
const originalNotificationCount = Notification.countDocuments;
const originalNotificationUpdateMany = Notification.updateMany;
const originalTaskFind = Task.find;

function res() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

afterEach(() => {
  Notification.find = originalNotificationFind;
  Notification.countDocuments = originalNotificationCount;
  Notification.updateMany = originalNotificationUpdateMany;
  Task.find = originalTaskFind;
});

test('old task-note notifications infer sender from the task note author', async () => {
  const taskId = '507f1f77bcf86cd799439011';
  const noteTime = new Date('2026-07-31T18:15:45.000Z');
  let notificationQuery;
  let taskQuery;
  Notification.countDocuments = async (query) => {
    assert.deepEqual(query, { user: 'user-1', channel: 'in-app', status: { $in: ['sent', 'delivered'] } });
    return 25;
  };

  Notification.find = (query) => {
    notificationQuery = query;
    return {
      sort() {
        return this;
      },
      limit() {
        return this;
      },
      lean() {
        return Promise.resolve([
          {
            _id: 'notification-1',
            createdAt: noteTime.toISOString(),
            metadata: { type: 'task.note', taskId },
          },
        ]);
      },
    };
  };
  Task.find = (query) => {
    taskQuery = query;
    return {
      select() { return this; },
      populate() {
        return this;
      },
      lean() {
        return Promise.resolve([
          {
            _id: taskId,
            createdBy: { name: 'Kavita Patel', role: 'manager' },
            notes: [{ createdAt: noteTime.toISOString(), createdBy: { name: 'Rohan Mehta', role: 'admin' } }],
          },
        ]);
      },
    };
  };

  const response = res();
  await listUnreadNotifications({ user: { _id: 'user-1', role: 'admin' } }, response);

  assert.deepEqual(notificationQuery, { user: 'user-1', channel: 'in-app', status: { $in: ['sent', 'delivered'] } });
  assert.equal(response.body.unreadCount, 25);
  assert.deepEqual(taskQuery, { _id: { $in: [taskId] } });
  assert.equal(response.body.data[0].metadata.fromName, 'Rohan Mehta');
  assert.equal(response.body.data[0].metadata.fromRole, 'admin');
});

test('task notification content is hidden when the user no longer has task access', async () => {
  const taskId = '507f1f77bcf86cd799439011';
  Notification.countDocuments = async () => 1;
  Notification.find = () => ({ sort() { return this; }, limit() { return this; }, lean: async () => [{ title: 'Confidential', body: 'Private update', metadata: { type: 'task.updated', taskId } }] });
  Task.find = () => ({ select() { return this; }, lean: async () => [] });
  const response = res();
  await listUnreadNotifications({ user: { _id: 'user-1', role: 'admin' } }, response);
  assert.equal(response.body.data[0].title, 'Task no longer available');
  assert.equal(response.body.data[0].body, '');
  assert.deepEqual(response.body.data[0].metadata, {});
});

test('notification history returns recent read and unread in-app notifications for the current user', async () => {
  let query;
  let sort;
  let limit;
  Notification.find = (filter) => {
    query = filter;
    return {
      sort(value) {
        sort = value;
        return this;
      },
      limit(value) {
        limit = value;
        return this;
      },
      lean() {
        return Promise.resolve([{ _id: 'notification-1', status: 'read' }, { _id: 'notification-2', status: 'sent' }]);
      },
    };
  };

  const response = res();
  await listNotificationHistory({ user: { _id: 'user-1' } }, response);

  assert.deepEqual(query, { user: 'user-1', channel: 'in-app' });
  assert.deepEqual(sort, { createdAt: -1 });
  assert.equal(limit, 1000);
  assert.deepEqual(response.body.data.map((item) => item.status), ['read', 'sent']);
});

test('marking notifications read only updates the current user requested notifications', async () => {
  let query;
  let update;
  Notification.updateMany = async (filter, updateData) => {
    query = filter;
    update = updateData;
    return { modifiedCount: 2 };
  };

  const response = res();
  await markNotificationsRead({ user: { _id: 'user-1' }, body: { ids: ['notification-1', 'notification-2'] } }, response);

  assert.deepEqual(query, { _id: { $in: ['notification-1', 'notification-2'] }, user: 'user-1', channel: 'in-app', status: { $in: ['sent', 'delivered'] } });
  assert.equal(update.status, 'read');
  assert.ok(update.readAt instanceof Date);
  assert.deepEqual(response.body, { data: { modifiedCount: 2 } });
});

test('mark all read clears every unread in-app notification for the current user', async () => {
  let query;
  Notification.updateMany = async (filter) => {
    query = filter;
    return { modifiedCount: 25 };
  };

  const response = res();
  await markNotificationsRead({ user: { _id: 'user-1' }, body: { all: true } }, response);

  assert.deepEqual(query, { user: 'user-1', channel: 'in-app', status: { $in: ['sent', 'delivered'] } });
  assert.equal(response.body.data.modifiedCount, 25);
});

test('only superadmins can view email deliveries that exhausted retries', async () => {
  const denied = res();
  await listFailedEmailNotifications({ user: { _id: 'user-1', role: 'admin' } }, denied);
  assert.equal(denied.statusCode, 403);

  let query;
  Notification.find = (filter) => {
    query = filter;
    return {
      populate() { return this; },
      sort() { return this; },
      limit() { return this; },
      lean() { return Promise.resolve([{ _id: 'email-1', status: 'failed' }]); },
    };
  };
  const allowed = res();
  await listFailedEmailNotifications({ user: { _id: 'superadmin-1', role: 'superadmin' } }, allowed);

  assert.deepEqual(query, { channel: 'email', status: 'failed', $or: [{ deliveryAttempts: { $gte: 5 } }, { failureCode: 'RECIPIENT_UNAVAILABLE' }] });
  assert.deepEqual(allowed.body.data, [{ _id: 'email-1', status: 'failed' }]);
});
