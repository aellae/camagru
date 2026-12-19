// Starts the real app on a throwaway database and a fake mail server, for the browser tests.
// GET /__mail returns every email "sent" so far, so a test can follow the confirmation link.
import net from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createApp } from '../src/app.js';
import { sendJson } from '../src/core/http.js';

const PORT = Number(process.env.E2E_PORT || 3100);
const root = join(import.meta.dirname, '..');
const dir = mkdtempSync(join(tmpdir(), 'camagru-e2e-'));
const messages = [];

const sink = net.createServer((sock) => {
  let inData = false;
  let buf = '';
  let to = '';
  sock.write('220 sink ESMTP\r\n');
  sock.on('data', (chunk) => {
    buf += chunk.toString();
    for (;;) {
      if (inData) {
        const end = buf.indexOf('\r\n.\r\n');
        if (end === -1) return;
        const [head, body = ''] = buf.slice(0, end).split('\r\n\r\n');
        buf = buf.slice(end + 5);
        inData = false;
        messages.push({ to, subject: (head.match(/^Subject: (.*)$/m) || [])[1], text: Buffer.from(body.replace(/\r\n/g, ''), 'base64').toString('utf8') });
        sock.write('250 queued\r\n');
        continue;
      }
      const nl = buf.indexOf('\r\n');
      if (nl === -1) return;
      const line = buf.slice(0, nl);
      buf = buf.slice(nl + 2);
      if (/^RCPT TO:<(.*)>/.test(line)) { to = line.match(/^RCPT TO:<(.*)>/)[1]; sock.write('250 ok\r\n'); }
      else if (line === 'DATA') { inData = true; sock.write('354 go\r\n'); }
      else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
      else sock.write('250 ok\r\n');
    }
  });
});
await new Promise((resolve) => sink.listen(0, '127.0.0.1', resolve));

const app = createApp({
  port: PORT,
  baseUrl: `http://localhost:${PORT}`,
  dbPath: join(dir, 'e2e.db'),
  sessionSecret: 'e'.repeat(48),
  smtp: { host: '127.0.0.1', port: sink.address().port },
  mailFrom: 'Camagru <no-reply@camagru.test>',
  publicDir: join(root, 'public'),
  migrationsDir: join(root, 'migrations'),
  uploadsDir: join(dir, 'uploads'),
  overlaysDir: join(root, 'assets', 'overlays'),
});
app.router.get('/__mail', (ctx) => sendJson(ctx.res, 200, messages));
app.server.listen(PORT, '127.0.0.1');

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => app.close().then(() => process.exit(0)));
