import { describe, test as it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createApp } from '../server/server.js';
import { ticketsIn } from '../server/github.js';

let app, base, n = 0;
before(async () => { app = createApp({ dbFile: ':memory:', perAddress: 1000 }); await new Promise(r => app.listen(0, '127.0.0.1', r)); base = `http://127.0.0.1:${app.address().port}`; });
after(() => app.stop());
class Client {
  async call(method, path, body) {
    const res = await fetch(base + '/api' + path, { method, headers: { ...(body && { 'Content-Type': 'application/json' }), ...(this.cookie && { Cookie: this.cookie }) }, body: body && JSON.stringify(body) });
    const set = res.headers.get('set-cookie'); if (set) this.cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  }
  async is(status, ...a) { const r = await this.call(...a); assert.equal(r.status, status, `${a[0]} ${a[1]} gave ${r.status} ${JSON.stringify(r.body)}`); return r.body; }
}
async function person(name) { const c = new Client(); c.email = `${name}${++n}@example.test`; c.id = (await c.is(201, 'POST', '/signup', { name, email: c.email, password: 'correct horse' })).user.id; return c; }
async function setup() {
  const o = await person('Olive'), w = await o.is(201, 'POST', '/workspaces', { name: 'Table' }), p = await o.is(201, 'POST', `/workspaces/${w.id}/projects`, { name: 'Dev Collab' });
  const join = async role => { const c = await person(role), { path } = await o.is(201, 'POST', `/workspaces/${w.id}/invites`, { email: c.email, role, projectIds: [p.id] }); await c.is(200, 'POST', `/invites/${path.split('/').pop()}/accept`, {}); return c; };
  const t = await o.is(201, 'POST', `/projects/${p.id}/tasks`, { title: 'Rate limit' }), g = await o.is(201, 'POST', `/projects/${p.id}/github`, {});
  const send = async (event, body, { secret = g.secret, form, path = g.path, repo = 'rae/site' } = {}) => {
    const json = JSON.stringify({ repository: { full_name: repo }, sender: { login: 'rae' }, ...body }), raw = form ? new URLSearchParams({ payload: json }).toString() : json;
    const r = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'X-GitHub-Event': event, ...(secret && { 'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', secret).update(raw).digest('hex') }) }, body: raw }); await r.text(); return r.status;
  };
  let clock = Date.parse('2026-12-27T10:00:00Z');
  const pr = (number, x = {}, opts) => send('pull_request', { pull_request: { number, title: 'DC-1 Limit it', state: 'open', html_url: `https://github.com/rae/site/pull/${number}`, user: { login: 'rae' }, head: { ref: 'work' }, updated_at: new Date(clock += 1000).toISOString(), ...x } }, opts);
  const column = async () => { const b = await o.is(200, 'GET', `/projects/${p.id}`), k = b.tasks.find(x => x.id === t.id); return b.columns.find(c => c.id === k.columnId).name; };
  return { o, w, p, t, g, send, pr, column, join, links: async (c = o) => (await c.is(200, 'GET', `/tasks/${t.id}`)).links };
}
const MERGED = { state: 'closed', merged: true };

describe('github', { concurrency: 8 }, () => {
it('finds ticket numbers, and only whole ones', () => {
  assert.deepEqual(ticketsIn('DC', 'feature/dc-142-login', 'DC-7: fix, see DC-142 and dc-8_x'), [142, 7, 8]);
  assert.deepEqual(ticketsIn('DC', 'ABDC-1 DC-2x DC- DC-99999999999 XDC-3', null), []);
});
it('only signed messages are accepted', async () => {
  const { send, g, links, o, p } = await setup(), body = { ref: 'refs/heads/dc-1-x' };
  assert.equal(await send('push', body, { secret: 'wrong' }), 401); assert.equal(await send('push', body, { secret: null }), 401);
  assert.equal(await send('push', body, { path: '/api/hooks/github/nope' }), 404); assert.deepEqual(await links(), []);
  assert.equal(await send('ping', {}), 200); assert.equal(await send('push', { ...body, pad: 'x'.repeat(5_100_000) }), 413);
  const seen = await o.is(200, 'GET', `/projects/${p.id}/github`); assert.equal(seen.repo, 'rae/site'); assert.ok(!JSON.stringify(seen).includes(g.secret));
  const again = await o.is(201, 'POST', `/projects/${p.id}/github`, {}); assert.equal(again.path, g.path);
  assert.equal(await send('ping', {}), 401, 'the old secret stops working'); assert.equal(await send('ping', {}, { secret: again.secret }), 200);
  await o.is(200, 'DELETE', `/projects/${p.id}/github`); assert.equal(await send('ping', {}, { secret: again.secret }), 404);
});
it('branches and commits', async () => {
  const { send, links } = await setup(), id = 'a'.repeat(40);
  const push = { ref: 'refs/heads/fix/dc-1-limit', commits: [{ id, message: 'DC-1 Count tries\n\nbody', url: `https://github.com/rae/site/commit/${id}`, author: { username: 'rae' }, timestamp: '2026-12-27T10:00:00Z' }, { id: 'b'.repeat(40), message: 'No ticket' }, { id: 'c'.repeat(40), message: 'dc-1 odd link', url: 'javascript:alert(1)', timestamp: '2026-12-27T11:00:00Z' }, null, { id: 'DC-1' }] };
  assert.equal(await send('push', push, { form: true }), 200); await send('push', push);
  const l = await links(); assert.deepEqual(l.map(x => [x.kind, x.title]), [['branch', 'fix/dc-1-limit'], ['commit', 'dc-1 odd link'], ['commit', 'DC-1 Count tries']]);
  assert.equal(l[0].url, 'https://github.com/rae/site/tree/fix/dc-1-limit'); assert.equal(l[1].url, null, 'only github.com addresses become links');
  await send('push', { ref: 'refs/heads/fix/dc-1-limit', deleted: true }); assert.equal((await links()).length, 2);
  for (const odd of [{ ref: 5 }, { ref: 'refs/tags/dc-1' }, { ref: 'refs/heads/dc-999' }, { repository: null }, { commits: 'x', ref: 'refs/heads/x' }]) assert.equal(await send('push', odd), 200);
  assert.equal(await send('pull_request', { pull_request: 'x' }), 200); assert.equal((await links()).length, 2);
});
it('merging the last open pull request moves the task to Done, once', async () => {
  const { pr, column, o, t, p, links } = await setup();
  await pr(5, { draft: true }); await pr(6, { title: 'More', head: { ref: 'dc-1-more' } }); await pr(5, MERGED); assert.equal(await column(), 'To do', 'one is still open');
  await pr(6, { title: 'More', head: { ref: 'dc-1-more' }, ...MERGED }); assert.equal(await column(), 'Done');
  const task = await o.is(200, 'GET', `/tasks/${t.id}`); assert.deepEqual(task.activity.slice(0, 2).map(a => [a.actor, a.type]), [['GitHub', 'task.moved'], ['rae on GitHub', 'pr.merged']]);
  const board = await o.is(200, 'GET', `/projects/${p.id}`); assert.deepEqual(board.tasks[0].pr, { number: '6', state: 'merged' });
  await o.is(200, 'POST', `/tasks/${t.id}/move`, { columnId: board.columns[0].id }); await pr(6, { title: 'More', head: { ref: 'dc-1-more' }, ...MERGED }); assert.equal(await column(), 'To do', 'a repeated message does not move it again');
  assert.equal(await pr(6, { updated_at: '2020-01-01T00:00:00Z' }), 200); assert.equal((await links()).find(l => l.ref === '6').state, 'merged', 'old news is dropped');
  await pr(5, { title: 'No ticket now' }); assert.equal((await links()).length, 1);
});
it('closing without merging, or switching it off, leaves the task alone', async () => {
  const { pr, column, o, p, links } = await setup();
  await pr(1); await pr(1, { state: 'closed' }); assert.equal((await links())[0].state, 'closed'); assert.equal(await column(), 'To do');
  await o.is(200, 'PATCH', `/projects/${p.id}/github`, { moveOnMerge: false }); await pr(2); await pr(2, MERGED); assert.equal(await column(), 'To do');
});
it('who can connect, and who can see', async () => {
  const { join, p, pr, links, o, t, send } = await setup(), [lead, member, guest] = [await join('lead'), await join('member'), await join('guest')], G = `/projects/${p.id}/github`;
  await pr(9); await pr(9, MERGED);
  for (const c of [lead, member, guest]) for (const m of ['GET', 'POST', 'PATCH', 'DELETE']) await c.is(403, m, G, m === 'GET' ? undefined : {});
  await (await person('x')).is(404, 'POST', G, {}); await new Client().is(401, 'POST', G, {});
  assert.equal((await links(member)).length, 1); assert.deepEqual(await links(guest), []);
  for (const u of [`/projects/${p.id}`, `/projects/${p.id}/activity`, `/tasks/${t.id}`]) assert.doesNotMatch(JSON.stringify(await guest.is(200, 'GET', u)), /pr\.|rae|"number"/);
  assert.match(JSON.stringify(await member.is(200, 'GET', `/projects/${p.id}/activity`)), /pr\.merged/);
  // another workspace with the same ticket number is untouched
  const other = await setup(); await send('push', { ref: 'refs/heads/dc-1-z' }); assert.deepEqual(await other.links(), []);
  await o.is(200, 'DELETE', `/projects/${p.id}`, { name: 'Dev Collab' }); assert.equal(await send('ping', {}), 404);
});
});
