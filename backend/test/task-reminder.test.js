import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Task } from '../src/models/task.model.js';
import { currentTaskReminderFilter, processTaskReminders } from '../src/services/task-reminder.service.js';

test('deadline reminders use separate day and hour windows and atomic assignee checks', async () => {
  const find = Task.find;
  const update = Task.updateOne;
  const now = new Date('2026-01-01T10:00:00Z');
  const tasks = [
    { _id: 'day-task', title: 'Report', ticketNumber: 'T-123456', assignee: 'alice', dueDate: new Date('2026-01-02T09:00:00Z') },
    { _id: 'hour-task', title: 'Notes', assignee: 'bob', dueDate: new Date('2026-01-01T10:30:00Z') },
  ];
  const queries = [];
  const updates = [];
  Task.find = (filter) => { const index = queries.push(filter) - 1; return { select() { return this; }, sort() { return this; }, limit() { return this; }, lean: async () => [tasks[index]] }; };
  Task.updateOne = async (filter, change) => { updates.push({ filter, change }); };
  try {
    await processTaskReminders(now);
    assert.equal(queries[0].dueDate.$gt.toISOString(), '2026-01-01T11:00:00.000Z');
    assert.equal(queries[1].dueDate.$lte.toISOString(), '2026-01-01T11:00:00.000Z');
    assert.deepEqual(queries[0].status.$nin, ['Review', 'Done']);
    assert.equal(updates[0].filter.reminderDayFor.$ne, 'alice');
    assert.equal(updates[1].filter.reminderHourFor.$ne, 'bob');
    assert.equal(updates[0].change.$push.notificationOutbox.metadata.reminderWindow, 'day');
    assert.equal(updates[1].change.$push.notificationOutbox.metadata.reminderWindow, 'hour');
    assert.equal(currentTaskReminderFilter('x', { assigneeId: 'alice', expectedDueAt: tasks[0].dueDate }, now).archivedAt, null);
  } finally { Task.find = find; Task.updateOne = update; }
});
