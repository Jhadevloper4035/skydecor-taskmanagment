export function planAdminMigration(admins, legacyUsers) {
  if (admins.length > 1 || legacyUsers.length > 1) {
    throw new Error('Multiple admin or legacy superadmin accounts found. Resolve the accounts manually before migration.');
  }
  if (admins.length && admins[0].status !== 'active') {
    throw new Error('The existing admin is inactive. Restore that account before migration.');
  }
  if (!admins.length && legacyUsers.length && legacyUsers[0].status !== 'active') {
    throw new Error('The legacy superadmin is inactive. Choose an active admin before migration.');
  }
  if (!legacyUsers.length) return null;
  return admins.length ? 'retire-legacy' : 'promote-legacy';
}
