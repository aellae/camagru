import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

// Random URL-safe token (default 256 bits). Send this to the user.
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

// Store this in the database instead of the token itself.
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');

// Constant-time string comparison.
export function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}
