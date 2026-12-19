import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { createMailer } from '../src/core/mail.js';

// Fake SMTP server that records the conversation.
function fakeSmtp({ rejectRcpt = false, ok = '250 ok' } = {}) {
  const log = { commands: [], data: '' };
  const server = net.createServer((sock) => {
    let inData = false;
    let buf = '';
    sock.write('220 fake ESMTP\r\n');
    sock.on('data', (d) => {
      buf += d.toString();
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end === -1) return;
          log.data = buf.slice(0, end);
          buf = buf.slice(end + 5);
          inData = false;
          sock.write('250 queued\r\n');
          continue;
        }
        const nl = buf.indexOf('\r\n');
        if (nl === -1) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        log.commands.push(line);
        if (/^EHLO/.test(line)) sock.write('250-fake\r\n250 8BITMIME\r\n');
        else if (/^RCPT/.test(line)) sock.write(rejectRcpt ? '550 no such user\r\n' : '250 ok\r\n');
        else if (line === 'DATA') { inData = true; sock.write('354 go\r\n'); }
        else if (line === 'QUIT') { sock.write('221 bye\r\n'); sock.end(); }
        else sock.write(`${ok}\r\n`);
      }
    });
  });
  return new Promise((r) => server.listen(0, '127.0.0.1', () => r({ server, log, port: server.address().port })));
}

const decodeBody = (data) => Buffer.from(data.split('\r\n\r\n')[1].replace(/\r\n/g, ''), 'base64').toString('utf8');

test('sends a well-formed message: envelope, headers, utf-8 body', async () => {
  const { server, log, port } = await fakeSmtp();
  const mailer = createMailer({ host: '127.0.0.1', port, from: 'Camagru Pictorial Advertiser <no-reply@camagru.local>' });
  await mailer.send({ to: 'mira@example.com', subject: 'Confirm your account', text: 'Hello Zoë,\nclick: http://x/y\n.\nbye' });
  assert.ok(log.commands.includes('MAIL FROM:<no-reply@camagru.local>'));
  assert.ok(log.commands.includes('RCPT TO:<mira@example.com>'));
  assert.match(log.data, /^From: Camagru Pictorial Advertiser <no-reply@camagru.local>/m);
  assert.match(log.data, /^Subject: Confirm your account$/m);
  assert.match(log.data, /Content-Type: text\/plain; charset=utf-8/);
  assert.equal(decodeBody(log.data), 'Hello Zoë,\nclick: http://x/y\n.\nbye');
  server.close();
});

test('non-ASCII subjects are RFC 2047 encoded', async () => {
  const { server, log, port } = await fakeSmtp();
  const mailer = createMailer({ host: '127.0.0.1', port, from: 'a@b.test' });
  await mailer.send({ to: 'x@y.test', subject: 'Benvenuta, Zoë! Il tuo account è pronto per le foto', text: 'hi' });
  const subject = log.data.match(/^Subject: ((?:.|\r\n )+)$/m)[1];
  const words = subject.split(/\r\n /);
  assert.ok(words.length > 1);
  for (const w of words) assert.match(w, /^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
  const decoded = words.map((w) => Buffer.from(w.slice(10, -2), 'base64').toString()).join('');
  assert.equal(decoded, 'Benvenuta, Zoë! Il tuo account è pronto per le foto');
  server.close();
});

test('header injection is refused before any connection is made', async () => {
  const mailer = createMailer({ host: '127.0.0.1', port: 1, from: 'a@b.test' });
  await assert.rejects(mailer.send({ to: 'x@y.test\r\nBcc: evil@z.test', subject: 's', text: 't' }), /control characters/);
  await assert.rejects(mailer.send({ to: 'x@y.test', subject: 'hi\r\nBcc: evil@z.test', text: 't' }), /control characters/);
});

test('SMTP rejection surfaces as an error', async () => {
  const { server, port } = await fakeSmtp({ rejectRcpt: true });
  const mailer = createMailer({ host: '127.0.0.1', port, from: 'a@b.test' });
  await assert.rejects(mailer.send({ to: 'x@y.test', subject: 's', text: 't' }), /550/);
  server.close();
});

test('connection failure rejects instead of hanging', async () => {
  const mailer = createMailer({ host: '127.0.0.1', port: 1, from: 'a@b.test' });
  await assert.rejects(mailer.send({ to: 'x@y.test', subject: 's', text: 't' }));
});

test('accepts replies that are only a code, with no text after it', async () => {
  const { server, log, port } = await fakeSmtp({ ok: '250' });
  const mailer = createMailer({ host: '127.0.0.1', port, from: 'a@b.test' });
  await mailer.send({ to: 'x@y.test', subject: 'Hi', text: 'hi' });
  assert.ok(log.commands.includes('MAIL FROM:<a@b.test>'));
  server.close();
});
