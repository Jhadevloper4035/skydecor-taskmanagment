import assert from 'node:assert/strict';
import { test } from 'node:test';
import { planAdminMigration } from '../src/services/admin-migration.service.js';

test('admin migration keeps an existing admin and retires the legacy account', () => {
  assert.equal(planAdminMigration([{ status: 'active' }], [{ status: 'active' }]), 'retire-legacy');
});

test('admin migration promotes a sole active legacy account', () => {
  assert.equal(planAdminMigration([], [{ status: 'active' }]), 'promote-legacy');
});

test('admin migration refuses ambiguous or inactive accounts', () => {
  assert.throws(() => planAdminMigration([{ status: 'active' }, { status: 'active' }], []), /Multiple/);
  assert.throws(() => planAdminMigration([], [{ status: 'inactive' }]), /inactive/);
  assert.throws(() => planAdminMigration([{ status: 'inactive' }], [{ status: 'active' }]), /inactive/);
  assert.equal(planAdminMigration([{ status: 'active' }], []), null);
});
