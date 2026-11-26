import { User } from '../models/user.model.js';

const PRIVILEGED_ROLES = ['superadmin', 'admin'];

export function directReportFilter(userId) {
  return {
    status: 'active',
    role: { $nin: PRIVILEGED_ROLES },
    $or: [
      { reportingTo: userId },
      { reportingTo: { $exists: false }, manager: userId },
      { reportingTo: { $exists: false }, additionalDirectors: userId },
    ],
  };
}

export async function directReports(userId, fields = '_id') {
  return User.find(directReportFilter(userId)).select(fields).limit(1000);
}

export async function descendantIds(userId) {
  const visited = new Set([String(userId)]);
  let frontier = [userId];

  // shortcut: hierarchy traversal stops at 1,000 users; use a recursive database query if a larger organisation is required.
  while (frontier.length && visited.size < 1000) {
    const groups = await Promise.all(frontier.map((id) => directReports(id)));
    const next = groups.flat().filter((user) => !visited.has(String(user._id)));
    next.forEach((user) => visited.add(String(user._id)));
    frontier = next.map((user) => user._id);
  }

  return [...visited];
}
