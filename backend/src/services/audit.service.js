import { AuditLog } from '../models/audit-log.model.js';

export async function recordAudit(entityType, entityId, action, actor, details = '', session) {
  const entry = { entityType, entityId, action, actor, details };
  if (!session) return AuditLog.create(entry);
  const [created] = await AuditLog.create([entry], { session });
  return created;
}
