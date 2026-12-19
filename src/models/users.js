import { randomToken, hashToken } from '../core/crypto.js';

export const VERIFY_TTL_MS = 24 * 60 * 60 * 1000;
export const RESET_TTL_MS = 60 * 60 * 1000;
const isoIn = (ms) => new Date(Date.now() + ms).toISOString();
export const isUniqueError = (err) => /UNIQUE/i.test(String(err?.message));

export const findById = (db, id) => db.get('SELECT * FROM users WHERE id = ?', id);
export const findByUsername = (db, username) => db.get('SELECT * FROM users WHERE username = ?', username);
export const findByEmail = (db, email) => db.get('SELECT * FROM users WHERE email = ?', email);

export function createUser(db, { username, email, passwordHash }) {
  return Number(db.run(
    'INSERT INTO users (username, email, password_hash) VALUES (?, ?, ?)', username, email, passwordHash,
  ).lastInsertRowid);
}

export const deleteUser = (db, id) => db.run('DELETE FROM users WHERE id = ?', id);

// Creates a confirmation token (signup, or a new email address). Only the hash is stored.
export function issueVerification(db, userId, pendingEmail = null) {
  const token = randomToken();
  db.run(
    'UPDATE users SET verify_token_hash = ?, verify_expires = ?, pending_email = ? WHERE id = ?',
    hashToken(token), isoIn(VERIFY_TTL_MS), pendingEmail, userId,
  );
  return token;
}

// Consumes a confirmation token. Returns { kind: 'signup' | 'email', user } or { error }.
export function confirmVerification(db, token) {
  const user = db.get('SELECT * FROM users WHERE verify_token_hash = ?', hashToken(token));
  if (!user || !user.verify_expires || user.verify_expires < new Date().toISOString()) return { error: 'invalid' };
  try {
    if (user.pending_email) {
      db.run(
        'UPDATE users SET email = pending_email, pending_email = NULL, verify_token_hash = NULL, verify_expires = NULL WHERE id = ?',
        user.id,
      );
      return { kind: 'email', user };
    }
    db.run('UPDATE users SET verified = 1, verify_token_hash = NULL, verify_expires = NULL WHERE id = ?', user.id);
    return { kind: 'signup', user };
  } catch (err) {
    if (isUniqueError(err)) return { error: 'taken' };
    throw err;
  }
}

export function issuePasswordReset(db, userId) {
  const token = randomToken();
  db.run('UPDATE users SET reset_token_hash = ?, reset_expires = ? WHERE id = ?', hashToken(token), isoIn(RESET_TTL_MS), userId);
  return token;
}

export function findByResetToken(db, token) {
  const user = db.get('SELECT * FROM users WHERE reset_token_hash = ?', hashToken(token));
  if (!user || !user.reset_expires || user.reset_expires < new Date().toISOString()) return null;
  return user;
}

// Sets a new password and burns any reset token (single use).
export function setPassword(db, userId, passwordHash) {
  db.run('UPDATE users SET password_hash = ?, reset_token_hash = NULL, reset_expires = NULL WHERE id = ?', passwordHash, userId);
}

export const setUsername = (db, id, username) => db.run('UPDATE users SET username = ? WHERE id = ?', username, id);
export const setNotify = (db, id, on) => db.run('UPDATE users SET notify_comments = ? WHERE id = ?', on ? 1 : 0, id);
