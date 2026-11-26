import { AuditLog } from '../models/audit-log.model.js';

export function recordAudit(entityType, entityId, action, actor, details = '') {
  return AuditLog.create({ entityType, entityId, action, actor, details });
}
