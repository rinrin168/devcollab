// Sends plain text email through any SMTP account. Set SMTP_URL and MAIL_FROM to switch it on.
import { connect as plain } from 'node:net';
import { connect as encrypted } from 'node:tls';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';

const ADDRESS = /^[\w.!#$%&'*+/=?^`{|}~-]+@[A-Za-z0-9.-]+$/;
const b64 = s => Buffer.from(s, 'utf8').toString('base64');
const oneLine = s => s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim();   // a line break here would start a new header

/** Header text in the form mail servers accept, split so that no piece cuts a character in half. */
function header(s) {
  s = oneLine(s);
  if (/^[\x20-\x7e]*$/.test(s) && !s.includes('=?')) return s;
  const parts = ['']; for (const c of s) { if (Buffer.byteLength(parts.at(-1) + c) > 45) parts.push(''); parts[parts.length - 1] += c; }
  return parts.map(p => `=?UTF-8?B?${b64(p)}?=`).join('\r\n ');
}

/** Reads whole replies, which can run over several lines, and checks each one is the answer we need. */
function conversation(socket) {
  let rest = '', lines = [], wake = () => {}, broken = null; const replies = [];
  const data = chunk => {
    rest += chunk; const all = rest.split('\r\n'); rest = all.pop();
    for (const l of all) { lines.push(l); if (/^\d{3}( |$)/.test(l)) { replies.push(lines); lines = []; } }
    wake();
  };
  const stop = e => { broken ??= e instanceof Error ? e : new Error('The mail server closed the connection.'); wake(); };
  socket.setEncoding('utf8').on('data', data).on('error', stop).on('close', stop);
  return {
    async expect(code) {
      while (!replies.length) { if (broken) throw broken; await new Promise(r => { wake = r; }); }
      const reply = replies.shift(), got = reply.at(-1).slice(0, 3);
      if (got !== String(code)) throw new Error(`The mail server answered ${got} instead of ${code}.`);
      return reply;
    },
    say(line, code) { socket.write(line + '\r\n'); return this.expect(code); },
    /** Hands the socket over to encryption. Anything already waiting was not protected, so it is refused. */
    release() { if (rest || replies.length || lines.length) throw new Error('The mail server sent something unexpected.'); socket.off('data', data).off('close', stop); }
  };
}

export function mailer({ url, from, timeout = 15000 }) {
  const u = new URL(url), direct = u.protocol === 'smtps:', here = ['localhost', '127.0.0.1'].includes(u.hostname);
  if (!direct && u.protocol !== 'smtp:') throw new Error('SMTP_URL must start with smtps:// or smtp://');
  const user = decodeURIComponent(u.username), pass = decodeURIComponent(u.password), port = Number(u.port) || (direct ? 465 : 587);
  const [, name, sender] = /^\s*(?:(.*?)\s*<)?([^<>\s]+@[^<>\s]+?)>?\s*$/.exec(from || user) ?? [];
  if (!sender || !ADDRESS.test(sender)) throw new Error('MAIL_FROM must be an email address, like DevCollab <hello@example.com>');

  async function deliver({ to, subject, text }, track) {
    if (!ADDRESS.test(to)) throw new Error('That address cannot receive email from here.');
    let socket = track(direct ? encrypted({ host: u.hostname, port, servername: u.hostname }) : plain({ host: u.hostname, port }));
    let c = conversation(socket); await c.expect(220); await c.say('EHLO localhost', 250);
    if (!direct && !here) {   // never send a password or a reset link unencrypted
      await c.say('STARTTLS', 220); c.release();
      socket = track(encrypted({ socket, servername: u.hostname })); await once(socket, 'secureConnect');
      c = conversation(socket); await c.say('EHLO localhost', 250);
    }
    if (user) await c.say(`AUTH PLAIN ${b64(`\0${user}\0${pass}`)}`, 235);
    await c.say(`MAIL FROM:<${sender}>`, 250); await c.say(`RCPT TO:<${to}>`, 250); await c.say('DATA', 354);
    await c.say([
      `From: ${header(name || 'DevCollab').replace(/^([^=].*)$/, (_, n) => `"${n.replace(/["\\]/g, '')}"`)} <${sender}>`, `To: <${to}>`, `Subject: ${header(subject)}`,
      `Date: ${new Date().toUTCString().replace('GMT', '+0000')}`, `Message-ID: <${randomUUID()}@${sender.split('@')[1]}>`,
      'MIME-Version: 1.0', 'Content-Type: text/plain; charset=utf-8', 'Content-Transfer-Encoding: base64', '',
      ...b64(text).match(/.{1,76}/g), '.'
    ].join('\r\n'), 250);
    socket.write('QUIT\r\n');
  }
  return {
    async send(message) {
      const open = []; let timer;
      const late = new Promise((_, no) => { timer = setTimeout(() => no(new Error('The mail server took too long.')), timeout); });
      const work = deliver(message, s => { s.on('error', () => {}); open.push(s); return s; });
      try { await Promise.race([work, late]); }
      finally { clearTimeout(timer); work.catch(() => {}); for (const s of open) s.end(); setTimeout(() => open.forEach(s => s.destroy()), 1000).unref(); }
    }
  };
}

/** The mailer described by the settings, or null when email is switched off. */
export const mailFromEnv = (env = process.env) => env.SMTP_URL ? mailer({ url: env.SMTP_URL, from: env.MAIL_FROM }) : null;
