import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);
const N = 16384;
const R = 8;
const P = 1;
const KEY_LENGTH = 64;
const MAX_LENGTH = 1024; // refuse absurd inputs before spending CPU on them

// Format: scrypt$N$r$p$salt$hash (base64). Parameters travel with the hash so they can be raised later.
export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString('base64')}$${key.toString('base64')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || password.length > MAX_LENGTH) return false;
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, n, r, p, salt, hash] = parts;
  const expected = Buffer.from(hash, 'base64');
  const key = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(key, expected);
}

// Hash of a throwaway password, used so a login for an unknown user costs the same as a real one.
let dummy;
export const dummyHash = () => (dummy ||= hashPassword(randomBytes(16).toString('hex')));
