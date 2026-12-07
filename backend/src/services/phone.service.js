export function normalizePhone(value) {
  if (typeof value !== 'string' || !/^[\d+().\s-]+$/.test(value)) return '';
  const digits = value.replace(/\D/g, '');
  return /^\d{6,20}$/.test(digits) ? digits : '';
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
  if (!hasUniqueIndex || await collection.findOne({ phone: { $not: /^\d{6,20}$/ } }, { projection: { _id: 1 } })) throw unavailable();
}
