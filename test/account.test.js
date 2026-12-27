import { describe, test as it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createApp } from '../server/server.js';
import { mailer } from '../server/mail.js';
import { openDb } from '../server/db.js';
import { publicAddress } from '../server/settings.js';

const sent = []; let app, base;
const mail = { send: async m => { if (m.to === 'fails@example.test') throw new Error('down'); sent.push(m); } };
const start = async opts => { const a = createApp({ dbFile: ':memory:', perAddress: 1000, ...opts }); await new Promise(r => a.listen(0, '127.0.0.1', r)); return a; };
before(async () => { app = await start({ mail }); base = `http://127.0.0.1:${app.address().port}`; });
after(() => app.stop());

class Client {
  async call(method, path, body, at = base) {
    const res = await fetch(at + '/api' + path, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(this.cookie && { Cookie: this.cookie }) }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  }
  async is(status, method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, status, `${method} ${path} gave ${r.status} ${JSON.stringify(r.body)}`); return r.body; }
}
let n = 0; const old = 'correct horse', fresh = 'battery staple';
async function person(name) { const c = new Client(); c.email = `${name.toLowerCase()}${++n}@example.test`; c.id = (await c.is(201, 'POST', '/signup', { name, email: c.email, password: old })).user.id; return c; }
const mailsTo = to => sent.filter(m => m.to === to), linkIn = (m, kind) => new RegExp(`${base}/${kind}/([\\w-]+)`).exec(m.text)[1];

describe('account', { concurrency: 8 }, () => {
it('a forgotten password: emailed link, one use, logs out everywhere', async () => {
  const a = await person('Ann'), x = new Client();
  await x.is(200, 'POST', '/forgot', { email: a.email.toUpperCase() }); await x.is(200, 'POST', '/forgot', { email: a.email });
  const [one, two] = mailsTo(a.email).map(m => linkIn(m, 'reset'));
  assert.equal((await x.is(200, 'GET', `/resets/${one}`)).email, a.email);
  await x.is(400, 'POST', `/resets/${one}`, { password: 'short' });      // a mistake does not use up the link
  const both = await Promise.all([1, 2].map(() => new Client().call('POST', `/resets/${one}`, { password: fresh })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 404], 'only one of two at the same moment works');
  await x.is(404, 'POST', `/resets/${two}`, { password: 'another password' });
  await a.is(401, 'GET', '/me'); await x.is(401, 'POST', '/login', { email: a.email, password: old });
  await x.is(200, 'POST', '/login', { email: a.email, password: fresh });
});
it('asking for a reset never says who has an account, and is limited', async () => {
  const a = await person('Quiet'), x = new Client();
  assert.deepEqual(await x.is(200, 'POST', '/forgot', { email: a.email }), await x.is(200, 'POST', '/forgot', { email: 'nobody@example.test' }));
  for (let i = 0; i < 4; i++) await x.is(200, 'POST', '/forgot', { email: a.email });
  assert.equal(mailsTo(a.email).length, 3); assert.equal(mailsTo('nobody@example.test').length, 0);
  await x.is(404, 'GET', '/resets/made-up'); await x.is(404, 'POST', '/resets/made-up', { password: fresh });
});
it('without email set up, the reset page says so', async () => {
  const none = await start({}), at = `http://127.0.0.1:${none.address().port}`;
  assert.equal((await new Client().call('POST', '/forgot', { email: 'a@example.test' }, at)).status, 503);
  assert.equal(await (await fetch(at + '/healthz')).text(), 'ok'); await none.stop();
});
it('changing name and password', async () => {
  const a = await person('Bo'), phone = new Client(); await phone.is(200, 'POST', '/login', { email: a.email, password: old });
  await a.is(200, 'POST', '/forgot', { email: a.email });
  await a.is(200, 'PATCH', '/me', { name: 'Bo Berg' }); assert.equal((await a.is(200, 'GET', '/me')).user.name, 'Bo Berg'); await a.is(400, 'PATCH', '/me', { name: ' ' });
  await a.is(403, 'POST', '/me/password', { current: 'wrong password', next: fresh }); await a.is(400, 'POST', '/me/password', { current: old, next: 'short' });
  await a.is(200, 'POST', '/me/password', { current: old, next: fresh });
  await a.is(200, 'GET', '/me'); await phone.is(401, 'GET', '/me');
  await phone.is(404, 'GET', `/resets/${linkIn(mailsTo(a.email)[0], 'reset')}`);
  await phone.is(200, 'POST', '/login', { email: a.email, password: fresh });
  for (const [m, u] of [['PATCH', '/me'], ['POST', '/me/password'], ['DELETE', '/me']]) await new Client().is(401, m, u, {});
});
it('guessing the current password is slowed', async () => {
  const a = await person('Guess'); for (let i = 0; i < 10; i++) await a.is(403, 'DELETE', '/me', { password: 'nope nope nope' });
  await a.is(429, 'DELETE', '/me', { password: old });
});
it('deleting an account leaves the team’s work in place', async () => {
  const o = await person('Olive'), m = await person('Mo'), w = await o.is(201, 'POST', '/workspaces', { name: 'Table' }), p = await o.is(201, 'POST', `/workspaces/${w.id}/projects`, { name: 'Dev Collab' });
  const inv = await o.is(201, 'POST', `/workspaces/${w.id}/invites`, { email: m.email, role: 'member', projectIds: [p.id] });
  assert.equal(inv.emailed, true); await m.is(200, 'POST', `/invites/${linkIn(mailsTo(m.email)[0], 'invite')}/accept`, {});
  const t = await m.is(201, 'POST', `/projects/${p.id}/tasks`, { title: 'Stays' }); await m.is(200, 'PATCH', `/tasks/${t.id}`, { assigneeId: m.id }); await m.is(201, 'POST', `/tasks/${t.id}/comments`, { body: 'Mine' });
  await m.is(403, 'DELETE', '/me', { password: 'wrong password' });
  assert.match((await o.is(409, 'DELETE', '/me', { password: old })).error, /You own Table/);
  const before = m.cookie; await m.is(200, 'DELETE', '/me', { password: old }); m.cookie = before; await m.is(401, 'GET', '/me');
  const left = await o.is(200, 'GET', `/tasks/${t.id}`);
  assert.equal(left.task.assigneeId, null); assert.equal(left.author, null); assert.equal(left.comments[0].author, 'Someone who left'); assert.equal(left.comments[0].body, 'Mine');
  assert.equal((await o.is(200, 'GET', `/workspaces/${w.id}/people`)).people.length, 1);
  await new Client().is(201, 'POST', '/signup', { name: 'Mo', email: m.email, password: old });
});
it('invite emails are limited, and a failure still gives a link', async () => {
  const o = await person('Ivy'), w = await o.is(201, 'POST', '/workspaces', { name: 'Line\nbreak' }), go = email => o.is(201, 'POST', `/workspaces/${w.id}/invites`, { email, role: 'member' });
  const got = []; for (let i = 0; i < 4; i++) got.push((await go('same@example.test')).emailed);
  assert.deepEqual(got, [true, true, true, false]);
  const failed = await go('fails@example.test');
  assert.equal(failed.emailed, false); assert.match(failed.path, /^\/invite\//);
});
it('email goes out in the form mail servers expect', async () => {
  const lines = []; let body = false;
  const server = createServer(s => { s.write('220 hi\r\n'); let rest = ''; s.setEncoding('utf8').on('error', () => {}).on('data', d => {
    const all = (rest + d).split('\r\n'); rest = all.pop();
    for (const l of all) { lines.push(l);
      if (body) { if (l === '.') { body = false; s.write('250 ok\r\n'); } }
      else if (l === 'DATA') { body = true; s.write('354 go\r\n'); }
      else if (l.startsWith('EHLO')) { s.write('250-hello\r\n250-SI'); setTimeout(() => s.write('ZE 1\r\n250 AUTH PLAIN\r\n'), 10); }
      else s.write(l.startsWith('AUTH') ? '235 ok\r\n' : l.includes('refused@') ? '550 no\r\n' : '250 ok\r\n'); }
  }); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); const at = `127.0.0.1:${server.address().port}`;
  const m = mailer({ url: `smtp://me%40x.test:p%3Aw@${at}`, from: 'DevCollab <hello@x.test>' });
  await m.send({ to: 'zoë@example.test', subject: 'x', text: 'x' }).then(() => assert.fail(), e => assert.match(e.message, /cannot receive/));
  await m.send({ to: 'ann@example.test', subject: 'Zoë\r\nBcc: evil@example.test invited you to a workspace with a long name', text: 'Hello Zoë\n.\nBye' });
  assert.ok(lines.includes(`AUTH PLAIN ${Buffer.from('\0me@x.test\0p:w').toString('base64')}`)); assert.ok(lines.includes('MAIL FROM:<hello@x.test>')); assert.ok(lines.includes('RCPT TO:<ann@example.test>'));
  assert.ok(lines.includes('From: "DevCollab" <hello@x.test>')); assert.ok(!lines.some(l => l.startsWith('Bcc')), 'a line break in a name cannot add a header');
  const from = lines.indexOf('Content-Transfer-Encoding: base64'); assert.equal(Buffer.from(lines.slice(from + 2, lines.indexOf('.')).join(''), 'base64').toString(), 'Hello Zoë\n.\nBye');
  await assert.rejects(m.send({ to: 'refused@example.test', subject: 'x', text: 'x' }), /answered 550/);
  server.close();
  const silent = createServer(() => {}); await new Promise(r => silent.listen(0, '127.0.0.1', r));
  await assert.rejects(mailer({ url: `smtp://127.0.0.1:${silent.address().port}`, from: 'a@x.test', timeout: 100 }).send({ to: 'a@x.test', subject: 'x', text: 'x' }), /too long/); silent.close();
});
it('settings that would be unsafe are refused', () => {
  assert.equal(publicAddress('https://a.example/'), 'https://a.example'); assert.equal(publicAddress(''), undefined);
  for (const bad of ['a.example', 'http://a.example', 'https://a.example/app', 'ftp://a.example']) assert.throws(() => publicAddress(bad), bad);
  for (const bad of [{ url: 'http://x.test', from: 'a@x.test' }, { url: 'smtps://x.test', from: 'nobody' }]) assert.throws(() => mailer(bad));
});
it('a database from the first version keeps its data', () => {
  const dir = mkdtempSync(join(tmpdir(), 'devcollab-')), file = join(dir, 'old.db');
  const now = openDb(file); now.run('INSERT INTO users VALUES (?,?,?,?,?)', 'u', 'a@x.test', 'A', 'x', 1); now.close();
  const raw = new DatabaseSync(file); raw.exec('DROP TABLE resets; DROP TABLE links; DROP TABLE github; PRAGMA user_version = 1;'); raw.close();
  for (let i = 0; i < 2; i++) { const db = openDb(file); assert.equal(db.get('SELECT name FROM users').name, 'A'); assert.equal(db.get('SELECT COUNT(*) AS n FROM resets').n, 0); db.close(); }
  rmSync(dir, { recursive: true });
});
});
