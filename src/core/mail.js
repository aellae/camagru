import net from 'node:net';
import { randomBytes } from 'node:crypto';

const CONTROL = /[\r\n\0]/;
const addressOf = (s) => (/<([^<>\s]+)>/.exec(s)?.[1] ?? s.trim());

// RFC 2047 encoded-words so non-ASCII subjects survive, split to stay under 75 chars.
function encodeHeader(value) {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words = [];
  let chunk = '';
  for (const ch of value) {
    if (Buffer.byteLength(chunk + ch) > 42) { words.push(chunk); chunk = ''; }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ');
}

export function buildMessage({ from, to, subject, text, domain }) {
  const body = Buffer.from(text, 'utf8').toString('base64').replace(/.{1,76}/g, '$&\r\n');
  return [
    `From: ${from}`,
    `To: ${to}`,
    `Subject: ${encodeHeader(subject)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomBytes(12).toString('hex')}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: base64',
    '',
    body,
  ].join('\r\n');
}

// Minimal SMTP client (plain TCP, no auth), enough for a dev mail catcher or a local relay.
export function createMailer({ host, port, from }) {
  const sender = addressOf(from);
  const domain = sender.split('@')[1] || 'localhost';

  async function send({ to, subject, text }) {
    for (const value of [to, subject, from]) {
      if (CONTROL.test(value)) throw new Error('Refusing to send: control characters in a header value');
    }
    const message = buildMessage({ from, to, subject, text, domain });
    const dotStuffed = message.replace(/^\./gm, '..');

    const socket = net.connect({ host, port });
    socket.setEncoding('utf8');
    socket.setTimeout(10_000, () => socket.destroy(new Error('SMTP timeout')));

    let buffer = '';
    let failure = null;
    let wake = null;
    const poke = () => { if (wake) { const w = wake; wake = null; w(); } };
    socket.on('data', (d) => { buffer += d; poke(); });
    socket.on('error', (e) => { failure = e; poke(); });
    socket.on('close', () => { failure ||= new Error('SMTP connection closed'); poke(); });

    // Resolves with the next complete reply (handles multi-line "250-" replies).
    async function reply() {
      for (;;) {
        const lines = buffer.split('\r\n');
        const end = lines.findIndex((l, i) => i < lines.length - 1 && /^\d{3}(?: |$)/.test(l));
        if (end !== -1) {
          buffer = lines.slice(end + 1).join('\r\n');
          return lines.slice(0, end + 1).join('\n');
        }
        if (failure) throw failure;
        await new Promise((r) => { wake = r; });
      }
    }
    async function command(line, expected) {
      if (line !== null) socket.write(`${line}\r\n`);
      const text = await reply();
      if (!expected.includes(Number(text.slice(0, 3)))) throw new Error(`SMTP error: ${text}`);
    }

    try {
      await command(null, [220]);
      await command(`EHLO ${domain}`, [250]);
      await command(`MAIL FROM:<${sender}>`, [250]);
      await command(`RCPT TO:<${addressOf(to)}>`, [250, 251]);
      await command('DATA', [354]);
      socket.write(`${dotStuffed}\r\n.\r\n`);
      await command(null, [250]);
      socket.write('QUIT\r\n');
    } finally {
      socket.end();
    }
  }

  return { send };
}
