export function normalizePhone(value) {
  if (typeof value !== 'string' || !/^\+?[\d().\s-]+$/.test(value.trim())) return '';
  const digits = value.replace(/\D/g, '');
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (!value.trim().startsWith('+') && /^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  return '';
}

export async function requireUniquePhones(collection) {
  const unavailable = () => Object.assign(new Error('Phone number setup is incomplete. Contact the administrator.'), { statusCode: 503 });
  let indexes;
  try {
    indexes = await collection.indexes();
  } catch {
    throw unavailable();
  }
  const hasUniqueIndex = indexes.some((index) => index.unique === true && !index.partialFilterExpression && !index.sparse && Object.keys(index.key).length === 1 && index.key.phone === 1);
  if (!hasUniqueIndex || await collection.findOne({ phone: { $not: /^\+91[6-9]\d{9}$/ } }, { projection: { _id: 1 } })) throw unavailable();
}
