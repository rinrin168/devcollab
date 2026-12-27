// Receives GitHub webhooks and links branches, commits and pull requests to tickets by number, like DC-142.
import { createHmac, timingSafeEqual } from 'node:crypto';

const line = (v, max) => String(v ?? '').split('\n')[0].trim().slice(0, max);
const own = url => /^https:\/\/github\.com\/[^\s]+$/.test(url ?? '') ? url : null;   // the only addresses ever shown as links

/** Ticket numbers mentioned in a text. dc-142-login counts, ABDC-142 and DC-142x do not. */
export function ticketsIn(key, ...texts) {
  const re = new RegExp(`(?<![A-Za-z0-9])${key}-(\\d{1,9})(?![A-Za-z0-9])`, 'gi');
  return [...new Set(texts.flatMap(t => [...String(t ?? '').matchAll(re)].map(m => Number(m[1]))))];
}
export function signedBy(secret, raw, header) {
  const want = Buffer.from(`sha256=${createHmac('sha256', secret).update(raw).digest('hex')}`), got = Buffer.from(String(header ?? ''));
  return want.length === got.length && timingSafeEqual(want, got);
}
/** GitHub sends JSON, or a form with the JSON inside, depending on what was picked during setup. */
export function readPayload(raw, type) {
  const s = raw.toString('utf8'), body = JSON.parse(/^application\/x-www-form-urlencoded\b/.test(type ?? '') ? new URLSearchParams(s).get('payload') : s);
  if (!body || typeof body !== 'object') throw new Error('empty');
  return body;
}

/** Saves what one webhook says about project p. Returns whether anything on the board changed. */
export function applyEvent(db, { p, hook, event, body, log, now }) {
  const repo = line(body.repository?.full_name, 200);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) return false;
  db.run('UPDATE github SET repo = ?, last_at = ? WHERE project_id = ?', repo, now(), p.id);
  const tasks = (...texts) => ticketsIn(p.key, ...texts).slice(0, 50).map(n => db.get('SELECT * FROM tasks WHERE project_id = ? AND num = ?', p.id, n)).filter(Boolean);
  const save = (t, kind, ref, x) => db.run(`INSERT INTO links (task_id, kind, repo, ref, title, url, state, author, at) VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT DO UPDATE SET title = excluded.title, url = excluded.url, state = excluded.state, at = excluded.at`, t.id, kind, repo, ref, x.title, x.url, x.state ?? null, x.author, x.at);
  const forget = (kind, ref) => db.run('DELETE FROM links WHERE kind = ? AND repo = ? AND ref = ? AND task_id IN (SELECT id FROM tasks WHERE project_id = ?)', kind, repo, ref, p.id).changes;
  const who = line(body.sender?.login, 60) || 'Someone', by = { actor: `${who} on GitHub` };
  let changed = false;

  if (event === 'push' && String(body.ref).startsWith('refs/heads/')) {
    const branch = line(body.ref.slice(11), 250);
    if (body.deleted) return forget('branch', branch) > 0;
    for (const t of tasks(branch)) { save(t, 'branch', branch, { title: branch, url: own(`https://github.com/${repo}/tree/${branch.split('/').map(encodeURIComponent).join('/')}`), author: who, at: now() }); changed = true; }
    for (const c of (Array.isArray(body.commits) ? body.commits : []).slice(0, 500)) {
      if (!/^[0-9a-f]{7,64}$/.test(c?.id ?? '')) continue;
      for (const t of tasks(c.message)) { save(t, 'commit', c.id, { title: line(c.message, 200), url: own(c.url), author: line(c.author?.username || c.author?.name, 60), at: Date.parse(c.timestamp) || now() }); changed = true; }
    }
  }

  if (event === 'pull_request' && Number.isInteger(body.pull_request?.number)) {
    const pr = body.pull_request, ref = String(pr.number), at = Date.parse(pr.updated_at) || now();
    const known = db.all(`SELECT l.* FROM links l JOIN tasks t ON t.id = l.task_id WHERE l.kind = 'pr' AND l.repo = ? AND l.ref = ? AND t.project_id = ?`, repo, ref, p.id);
    if (known.some(l => l.at > at)) return false;   // messages can arrive late or twice, so older news is dropped
    const state = pr.merged ? 'merged' : pr.state === 'closed' ? 'closed' : pr.draft ? 'draft' : 'open';
    const found = tasks(pr.title, pr.head?.ref);
    for (const l of known) if (!found.some(t => t.id === l.task_id)) { db.run('DELETE FROM links WHERE id = ?', l.id); changed = true; }   // the ticket number was edited out
    for (const t of found) {
      const before = known.find(l => l.task_id === t.id)?.state, live = s => s === 'open' || s === 'draft';
      save(t, 'pr', ref, { title: line(pr.title, 200), url: own(pr.html_url), state, author: line(pr.user?.login, 60), at }); changed = true;
      if (before === state) continue;
      const word = state === 'merged' || state === 'closed' ? state : !before ? 'opened' : live(before) ? null : 'reopened';
      if (word) log(p, t, { id: null }, `pr.${word}`, { ...by, pr: pr.number });
      if (state !== 'merged' || !hook.move_on_merge) continue;
      const waiting = db.get(`SELECT 1 FROM links WHERE task_id = ? AND kind = 'pr' AND state IN ('open','draft')`, t.id);
      const from = db.get('SELECT * FROM columns WHERE id = ?', t.column_id), to = db.get('SELECT * FROM columns WHERE project_id = ? AND is_done = 1 ORDER BY position LIMIT 1', p.id);
      if (waiting || !to || from.is_done) continue;
      db.run('UPDATE tasks SET column_id = ?, position = (SELECT COALESCE(MAX(position) + 1, 0) FROM tasks WHERE column_id = ?), updated_at = ? WHERE id = ?', to.id, to.id, now(), t.id);
      log(p, t, { id: null }, 'task.moved', { actor: 'GitHub', from: from.name, to: to.name });
    }
  }
  return changed;
}
