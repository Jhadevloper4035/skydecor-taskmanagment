import { User } from '../models/user.model.js';

const PRIVILEGED_ROLES = ['admin'];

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

export async function allDescendantIds(userId) {
  const visited = new Set([String(userId)]);
  let frontier = [userId];
  while (frontier.length) {
    const next = [];
    for (let offset = 0; offset < frontier.length; offset += 500) {
      const parents = frontier.slice(offset, offset + 500);
      const cursor = User.find({
        status: 'active',
        role: { $nin: PRIVILEGED_ROLES },
        $or: [
          { reportingTo: { $in: parents } },
          { reportingTo: { $exists: false }, manager: { $in: parents } },
          { reportingTo: { $exists: false }, additionalDirectors: { $in: parents } },
        ],
      }).select('_id').cursor();
      for await (const user of cursor) {
        const id = String(user._id);
        if (!visited.has(id)) { visited.add(id); next.push(user._id); }
      }
    }
    frontier = next;
  }
  return [...visited];
}
