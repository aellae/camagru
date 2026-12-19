import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export const ROOT = resolve(import.meta.dirname, '..', '..');

// Minimal .env parser. Real environment variables (Docker) win over the file.
export function loadEnv(file = join(ROOT, '.env')) {
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let value = m[2];
    if (/^(['"]).*\1$/.test(value)) value = value.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = value;
  }
}

function required(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name}. Copy .env.example to .env and fill it in.`);
  return value;
}

// No SESSION_SECRET configured (a fresh clone with plain `docker compose up`)? Make one on first start and
// keep it next to the database, readable only by the server. It never enters the repository or the image.
function persistedSecret(dbPath) {
  const file = join(dirname(dbPath), 'session-secret');
  if (existsSync(file)) return readFileSync(file, 'utf8').trim();
  mkdirSync(dirname(file), { recursive: true });
  const secret = randomBytes(32).toString('hex');
  writeFileSync(file, `${secret}\n`, { mode: 0o600 });
  return secret;
}

export function loadConfig() {
  const dbPath = resolve(ROOT, process.env.DB_PATH || './data/camagru.db');
  const sessionSecret = process.env.SESSION_SECRET || persistedSecret(dbPath);
  if (sessionSecret.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
  return {
    port: Number(process.env.PORT || 3000),
    baseUrl: required('BASE_URL'),
    dbPath,
    sessionSecret,
    smtp: { host: required('SMTP_HOST'), port: Number(required('SMTP_PORT')) },
    mailFrom: required('MAIL_FROM'),
    publicDir: join(ROOT, 'public'),
    migrationsDir: join(ROOT, 'migrations'),
    uploadsDir: join(ROOT, 'storage', 'uploads'),
    overlaysDir: join(ROOT, 'assets', 'overlays'),
  };
}
