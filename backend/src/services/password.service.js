import { createHmac, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { env } from '../config/env.js';

const scryptAsync = promisify(scrypt);

export async function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await scryptAsync(password, salt, 64);

  return `scrypt:${salt}:${hash.toString('hex')}`;
}

export async function verifyPassword(password, passwordHash) {
  if (!passwordHash) {
    return false;
  }

  const [method, salt, stored] = passwordHash.split(':');

  if (method !== 'scrypt' || !salt || !stored) {
    return false;
  }

  const hash = await scryptAsync(password, salt, 64);
  const storedHash = Buffer.from(stored, 'hex');

  return storedHash.length === hash.length && timingSafeEqual(storedHash, hash);
}

export function createPasswordResetCode() {
  return String(randomInt(100_000, 1_000_000));
}

export function hashPasswordResetCode(code) {
  return createHmac('sha256', env.authSecret).update(String(code)).digest('hex');
}

export function verifyPasswordResetCode(code, codeHash) {
  const expected = Buffer.from(hashPasswordResetCode(code), 'hex');
  const actual = Buffer.from(String(codeHash || ''), 'hex');
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
