import { describe, test as it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { createApp } from '../server/server.js';

let app, base;
before(async () => { app = createApp({ dbFile: ':memory:', perAddress: 1000 }); await new Promise(r => app.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${app.address().port}`; });
after(() => app.stop());

class Client {
  async call(method, path, body, headers = {}) {
    const res = await fetch(base + '/api' + path, { method, headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(this.cookie && { Cookie: this.cookie }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) { this.setCookie = set; this.cookie = set.split(';')[0]; }
    return { status: res.status, body: await res.json() };
  }
  async ok(method, path, body) { const r = await this.call(method, path, body); assert.ok(r.status < 300, `${method} ${path} gave ${r.status}: ${r.body.error}`); return r.body; }
  async no(status, method, path, body) { const r = await this.call(method, path, body); assert.equal(r.status, status, `${method} ${path} gave ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`); return r.body; }
}
let n = 0;
async function person(name) { const c = new Client(); c.email = `${name.toLowerCase()}${++n}@example.test`; c.id = (await c.ok('POST', '/signup', { name, email: c.email, password: 'correct horse' })).user.id; return c; }

/** A workspace with one of each role, two projects, and member and guest let into the first only. */
async function team() {
  const owner = await person('Olive'), w = await owner.ok('POST', '/workspaces', { name: 'Table' });
  const p1 = await owner.ok('POST', `/workspaces/${w.id}/projects`, { name: 'Dev Collab' }), p2 = await owner.ok('POST', `/workspaces/${w.id}/projects`, { name: 'Secret plans' });
  const join = async (name, role, extra = {}) => {
    const c = await person(name), { path } = await owner.ok('POST', `/workspaces/${w.id}/invites`, { email: c.email, role, projectIds: [p1.id], ...extra });
    await c.ok('POST', `/invites/${path.split('/').pop()}/accept`, {}); return c;
  };
  return { owner, w, p1, p2, admin: await join('Ada', 'admin'), lead: await join('Lee', 'lead'), member: await join('Mo', 'member'), guest: await join('Gus', 'guest'), join };
}

describe('api', { concurrency: 4 }, () => {
const test = it;
test('accounts: sign up, log in, log out, wrong password', async () => {
  const a = await person('Ann');
  assert.match(a.setCookie, /HttpOnly/); assert.match(a.setCookie, /SameSite=Lax/);
  assert.equal((await a.ok('GET', '/me')).user.name, 'Ann');
  const old = a.cookie; await a.ok('POST', '/logout'); a.cookie = old; await a.no(401, 'GET', '/me');
  const b = new Client();
  await b.no(401, 'POST', '/login', { email: a.email, password: 'wrong password' });
  await b.no(401, 'POST', '/login', { email: 'nobody@example.test', password: 'wrong password' });
  await b.ok('POST', '/login', { email: a.email.toUpperCase(), password: 'correct horse' });
  await b.no(409, 'POST', '/signup', { name: 'X', email: a.email, password: 'correct horse' });
  await b.no(400, 'POST', '/signup', { name: 'X', email: 'x@example.test', password: 'short' });
  assert.ok(!JSON.stringify(await b.ok('GET', '/me')).includes('password'));
});

test('login is slowed after repeated failures', async () => {
  const a = await person('Slow'), b = new Client();
  for (let i = 0; i < 10; i++) await b.no(401, 'POST', '/login', { email: a.email, password: 'nope nope nope' });
  await b.no(429, 'POST', '/login', { email: a.email, password: 'correct horse' });
});

test('one address cannot create accounts without limit', async () => {
  const small = createApp({ dbFile: ':memory:', perAddress: 2 }); await new Promise(r => small.listen(0, '127.0.0.1', r));
  const go = i => fetch(`http://127.0.0.1:${small.address().port}/api/signup`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'N', email: `n${i}@example.test`, password: 'correct horse' }) }).then(async r => { await r.text(); return r.status; });
  assert.deepEqual([await go(1), await go(2), await go(3)], [201, 201, 429]); await small.stop();
});

test('board: create, edit, move, order, delete, history', async () => {
  const { member: m, p1 } = await team(), P = `/projects/${p1.id}`;
  assert.equal(p1.key, 'DC');
  const [a, b, c] = [await m.ok('POST', P + '/tasks', { title: 'One' }), await m.ok('POST', P + '/tasks', { title: 'Two' }), await m.ok('POST', P + '/tasks', { title: 'Three' })];
  assert.deepEqual([a.num, b.num, c.num], [1, 2, 3]);
  let board = await m.ok('GET', P); const [todo, , , done] = board.columns;
  assert.deepEqual(board.columns.map(x => x.name), ['To do', 'In progress', 'In review', 'Done']);
  await m.ok('POST', `/tasks/${c.id}/move`, { columnId: todo.id, beforeId: a.id });
  board = await m.ok('GET', P); assert.deepEqual(board.tasks.map(t => t.title), ['Three', 'One', 'Two']);
  await m.ok('PATCH', `/tasks/${a.id}`, { assigneeId: m.id, priority: 'high', dueDate: '2027-01-04', title: 'One fixed', description: 'Line\nbreak' });
  await m.ok('POST', `/tasks/${a.id}/move`, { columnId: done.id });
  const full = await m.ok('GET', `/tasks/${a.id}`);
  assert.equal(full.task.assigneeId, m.id); assert.equal(full.task.columnId, done.id); assert.equal(full.task.dueDate, '2027-01-04');
  const moved = full.activity[0]; assert.deepEqual([moved.type, moved.from, moved.to, moved.ref], ['task.moved', 'To do', 'Done', 'DC-1']);
  assert.deepEqual(new Set(full.activity.map(x => x.type)), new Set(['task.moved', 'task.assignee', 'task.due', 'task.priority', 'task.renamed', 'task.described', 'task.created']));
  await m.ok('PATCH', `/tasks/${a.id}`, { priority: 'high' }); assert.equal((await m.ok('GET', `/tasks/${a.id}`)).activity.length, full.activity.length, 'no change, no history');
  for (const bad of [{ dueDate: '2027-02-31' }, { priority: 'red' }, { title: '  ' }, { assigneeId: 'nobody' }]) await m.no(400, 'PATCH', `/tasks/${a.id}`, bad);
  await m.ok('DELETE', `/tasks/${b.id}`); await m.no(404, 'GET', `/tasks/${b.id}`);
  assert.equal((await m.ok('GET', P + '/activity')).items[0].type, 'task.deleted');
});

test('strangers and other workspaces see nothing', async () => {
  const t = await team(), other = await team(), x = other.owner;
  const task = await t.owner.ok('POST', `/projects/${t.p1.id}/tasks`, { title: 'Private' });
  for (const [m, u, b] of [['GET', `/workspaces/${t.w.id}`], ['GET', `/workspaces/${t.w.id}/people`], ['GET', `/projects/${t.p1.id}`], ['GET', `/projects/${t.p1.id}/activity`], ['GET', `/projects/${t.p1.id}/access`],
    ['GET', `/tasks/${task.id}`], ['PATCH', `/tasks/${task.id}`, { title: 'Hacked' }], ['DELETE', `/tasks/${task.id}`], ['POST', `/tasks/${task.id}/comments`, { body: 'hi' }], ['DELETE', `/workspaces/${t.w.id}`, { name: 'Table' }]]) {
    await x.no(404, m, u, b); await new Client().no(401, m, u, b);
  }
  // Pieces from one workspace cannot be used in another
  const theirs = await x.ok('GET', `/projects/${other.p1.id}`);
  await t.owner.no(400, 'POST', `/tasks/${task.id}/move`, { columnId: theirs.columns[0].id });
  await t.owner.no(400, 'PATCH', `/tasks/${task.id}`, { assigneeId: x.id });
  await t.owner.no(400, 'POST', `/workspaces/${t.w.id}/invites`, { email: 'z@example.test', role: 'guest', projectIds: [other.p1.id] });
});

test('members and guests open only the projects shared with them', async () => {
  const { member, guest, lead, admin, p1, p2, w, owner } = await team();
  const hidden = await owner.ok('POST', `/projects/${p2.id}/tasks`, { title: 'Hidden' });
  for (const c of [member, guest]) {
    assert.deepEqual((await c.ok('GET', `/workspaces/${w.id}`)).projects.map(p => p.id), [p1.id]);
    await c.no(404, 'GET', `/projects/${p2.id}`); await c.no(404, 'GET', `/tasks/${hidden.id}`); await c.no(404, 'GET', `/api/none`);
  }
  for (const c of [lead, admin]) assert.equal((await c.ok('GET', `/workspaces/${w.id}`)).projects.length, 2);
  await lead.ok('PUT', `/projects/${p2.id}/access/${member.id}`, { access: true });
  await member.ok('GET', `/projects/${p2.id}`);
  await member.ok('PATCH', `/tasks/${hidden.id}`, { assigneeId: member.id });
  await lead.ok('PUT', `/projects/${p2.id}/access/${member.id}`, { access: false });
  await member.no(404, 'GET', `/projects/${p2.id}`);
  assert.equal((await owner.ok('GET', `/tasks/${hidden.id}`)).task.assigneeId, null, 'losing access also drops the task');
});

test('guests read, and comment only where allowed', async () => {
  const { owner, guest, member, p1, w } = await team(), task = await owner.ok('POST', `/projects/${p1.id}/tasks`, { title: 'Look at me' });
  const board = await guest.ok('GET', `/projects/${p1.id}`); assert.deepEqual(board.can, { edit: false, comment: false, settings: false, share: false });
  assert.ok(!board.people.some(p => p.id === guest.id)); assert.ok(!JSON.stringify(board).includes('@example.test'));
  await guest.no(403, 'POST', `/projects/${p1.id}/tasks`, { title: 'x' }); await guest.no(403, 'PATCH', `/tasks/${task.id}`, { title: 'x' });
  await guest.no(403, 'POST', `/tasks/${task.id}/move`, { columnId: board.columns[1].id }); await guest.no(403, 'DELETE', `/tasks/${task.id}`);
  await guest.no(403, 'GET', `/workspaces/${w.id}/people`); await guest.no(403, 'POST', `/tasks/${task.id}/comments`, { body: 'hello' });
  await owner.no(400, 'PATCH', `/tasks/${task.id}`, { assigneeId: guest.id });
  await owner.ok('PUT', `/projects/${p1.id}/access/${guest.id}`, { access: true, canComment: true });
  const { id } = await guest.ok('POST', `/tasks/${task.id}/comments`, { body: '<img src=x onerror=alert(1)>' });
  assert.equal((await owner.ok('GET', `/tasks/${task.id}`)).comments[0].body, '<img src=x onerror=alert(1)>', 'kept as plain text');
  await member.no(403, 'PATCH', `/comments/${id}`, { body: 'changed' }); await member.no(403, 'DELETE', `/comments/${id}`);
  await owner.no(403, 'PATCH', `/comments/${id}`, { body: 'changed' });
  await owner.ok('PUT', `/projects/${p1.id}/access/${guest.id}`, { access: true, canComment: false });
  await guest.no(403, 'PATCH', `/comments/${id}`, { body: 'changed' });
  await owner.ok('DELETE', `/comments/${id}`);
});

test('roles: nobody can climb above themselves', async () => {
  const { owner, admin, lead, member, guest, w, p1 } = await team(), P = u => `/workspaces/${w.id}/people/${u.id}`;
  for (const c of [lead, member, guest]) { await c.no(403, 'PATCH', P(c), { role: 'admin' }); await c.no(403, 'POST', `/workspaces/${w.id}/invites`, { email: 'q@example.test', role: 'member' }); }
  await admin.no(403, 'PATCH', P(owner), { role: 'member' }); await admin.no(403, 'DELETE', P(owner)); await admin.no(403, 'PATCH', P(member), { role: 'admin' });
  await admin.no(403, 'PATCH', P(admin), { role: 'lead' }); await admin.no(403, 'POST', `/workspaces/${w.id}/invites`, { email: 'q@example.test', role: 'admin' });
  await owner.no(400, 'PATCH', P(member), { role: 'owner' }); await owner.no(403, 'DELETE', P(owner));
  for (const c of [admin, lead, member, guest]) { await c.no(403, 'PATCH', `/workspaces/${w.id}`, { name: 'Mine' }); await c.no(403, 'DELETE', `/workspaces/${w.id}`, { name: 'Table' }); }
  for (const c of [lead, member, guest]) await c.no(403, 'DELETE', `/projects/${p1.id}`, { name: 'Dev Collab' });
  for (const c of [member, guest]) { await c.no(403, 'POST', `/workspaces/${w.id}/projects`, { name: 'Nope' }); await c.no(403, 'GET', `/projects/${p1.id}/access`); }
  assert.ok(!('email' in (await member.ok('GET', `/workspaces/${w.id}/people`)).people[0]), 'members do not see email addresses');
  await admin.ok('PATCH', P(member), { role: 'guest' }); await member.no(403, 'POST', `/projects/${p1.id}/tasks`, { title: 'x' });
  await member.ok('DELETE', P(member)); await member.no(404, 'GET', `/workspaces/${w.id}`);
});

test('invites: one person, one use, can be withdrawn', async () => {
  const { owner, admin, w, p1 } = await team(), a = await person('Bea'), b = await person('Cy'), I = `/workspaces/${w.id}/invites`;
  const make = async (by, email) => (await by.ok('POST', I, { email, role: 'member', projectIds: [p1.id] })).path.split('/').pop();
  const first = await make(owner, a.email), second = await make(owner, a.email);
  await a.no(404, 'POST', `/invites/${first}/accept`, {});            // replaced by the second
  await b.no(403, 'POST', `/invites/${second}/accept`, {});           // someone else's
  await new Client().no(401, 'POST', `/invites/${second}/accept`, {});
  assert.equal((await new Client().ok('GET', `/invites/${second}`)).workspace, 'Table');
  await a.ok('POST', `/invites/${second}/accept`, {}); await a.no(410, 'POST', `/invites/${second}/accept`, {});
  await owner.no(409, 'POST', I, { email: a.email, role: 'member' });
  await owner.no(400, 'POST', I, { email: 'g@example.test', role: 'guest', projectIds: [] });
  const third = await make(admin, b.email); await owner.ok('DELETE', `/workspaces/${w.id}/people/${admin.id}`);
  await b.no(404, 'POST', `/invites/${third}/accept`, {});            // the inviter was removed
  const fourth = await make(owner, b.email), { invites } = await owner.ok('GET', `/workspaces/${w.id}/people`);
  assert.ok(!JSON.stringify(invites).includes(fourth)); await owner.ok('DELETE', `${I}/${invites[0].id}`); await b.no(404, 'GET', `/invites/${fourth}`);
});

test('deleting needs the exact name, and removes everything', async () => {
  const { owner, w, p1 } = await team(), t = await owner.ok('POST', `/projects/${p1.id}/tasks`, { title: 'Gone soon' });
  await owner.ok('POST', `/tasks/${t.id}/comments`, { body: 'bye' });
  await owner.no(400, 'DELETE', `/projects/${p1.id}`, { name: 'dev collab' }); await owner.ok('DELETE', `/projects/${p1.id}`, { name: 'Dev Collab' });
  await owner.no(404, 'GET', `/tasks/${t.id}`);
  await owner.no(400, 'DELETE', `/workspaces/${w.id}`, {}); await owner.ok('DELETE', `/workspaces/${w.id}`, { name: 'Table' }); await owner.no(404, 'GET', `/workspaces/${w.id}`);
});

test('the web server refuses other sites, odd hosts and private files', async () => {
  const a = await person('Sue');
  for (const Origin of ['https://evil.example', 'null']) assert.equal((await a.call('POST', '/workspaces', { name: 'x' }, { Origin })).status, 403);
  assert.equal((await a.call('POST', '/workspaces', { name: 'x' }, { Origin: base })).status, 201);
  assert.equal((await a.call('POST', '/workspaces', { name: 'x' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await a.call('POST', '/workspaces', { name: 'x'.repeat(200000) })).status, 413);
  const raw = (path, host) => new Promise((ok, no) => request({ port: app.address().port, host: '127.0.0.1', path, headers: host ? { host } : {} }, r => { r.resume(); ok(r.statusCode); }).on('error', no).end());
  assert.equal(await raw('/', 'evil.example'), 421);
  for (const p of ['/data/devcollab.db', '/server/api.js', '/package.json', '/design.md', '/app/../server/api.js', '/assets/..%2f..%2fserver/api.js', '/.claude/launch.json', '/app/index.html']) assert.equal(await raw(p), 404, p);
  assert.equal(await raw('/'), 200); assert.equal(await raw('/assets/room.jpg'), 200);
});

test('shared through ngrok: only the public address works, and visitors are told apart', async () => {
  const url = 'https://table.ngrok-free.app', shared = createApp({ dbFile: ':memory:', publicUrl: url, proxied: true, perAddress: 2 });
  await new Promise(r => shared.listen(0, '127.0.0.1', r)); let n = 0;
  const go = (from, host = 'table.ngrok-free.app', origin = url) => new Promise((ok, no) => {
    const r = request({ port: shared.address().port, host: '127.0.0.1', method: 'POST', path: '/api/signup', headers: { host, origin, 'content-type': 'application/json', 'x-forwarded-for': from } }, x => { x.resume(); ok({ status: x.statusCode, cookie: x.headers['set-cookie']?.[0] }); }).on('error', no);
    r.end(JSON.stringify({ name: 'N', email: `s${++n}@example.test`, password: 'correct horse' }));
  });
  const first = await go('203.0.113.5'); assert.equal(first.status, 201); assert.match(first.cookie, /; Secure/);
  assert.equal((await go('203.0.113.5')).status, 201);
  assert.equal((await go('198.51.100.1, 203.0.113.5')).status, 429, 'an invented address in front changes nothing');
  assert.equal((await go('203.0.113.9')).status, 201, 'someone else is not held back');
  assert.equal((await go('203.0.113.9', 'localhost:4321')).status, 421);
  assert.equal((await go('203.0.113.9', undefined, 'https://evil.example')).status, 403);
  await shared.stop();
});

test('live updates reach people with access and stop when it is removed', async () => {
  const { owner, member, guest, p1, p2 } = await team();
  assert.equal((await fetch(`${base}/api/events?project=${p2.id}`, { headers: { Cookie: member.cookie } })).status, 404);
  const res = await fetch(`${base}/api/events?project=${p1.id}`, { headers: { Cookie: guest.cookie } }), reader = res.body.getReader(); let seen = '';
  const until = async s => { while (!seen.includes(s)) { const { value, done } = await reader.read(); if (done) throw new Error('closed early'); seen += Buffer.from(value).toString(); } };
  await owner.ok('POST', `/projects/${p1.id}/tasks`, { title: 'Ping' }); await until('event: change');
  await owner.ok('PUT', `/projects/${p1.id}/access/${guest.id}`, { access: false }); await until('event: closed');
  assert.equal((await reader.read()).done, true);
});
});
