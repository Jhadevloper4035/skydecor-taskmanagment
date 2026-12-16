export function normalizePhone(value) {
  if (typeof value !== 'string' || !/^\+?[\d().\s-]+$/.test(value.trim())) return '';
  const digits = value.replace(/\D/g, '');
  if (/^91[6-9]\d{9}$/.test(digits)) return `+${digits}`;
  if (!value.trim().startsWith('+') && /^[6-9]\d{9}$/.test(digits)) return `+91${digits}`;
  return '';
}
