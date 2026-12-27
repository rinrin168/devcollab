import { randomUUID } from 'node:crypto';
import { can, canComment, ROLES } from './permissions.js';
import { newToken, hashToken, hashPassword, checkPassword, createReset, limiter } from './auth.js';

import { applyEvent, readPayload, signedBy } from './github.js';

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const DAY = 86400000, SESSION = 30 * DAY, INVITE = 7 * DAY;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'];
const COLUMNS = ['To do', 'In progress', 'In review', 'Done'];

// ---------- input ----------
function text(v, label, max, { min = 1 } = {}) {
  if (typeof v !== 'string') fail(400, `${label} is missing.`);
  const s = v.replace(/\r\n/g, '\n').trim();
  if (s.length < min) fail(400, `${label} is missing.`);
  if (s.length > max) fail(400, `${label} is too long. The limit is ${max} characters.`);
  return s;
}
function email(v) {
  const s = text(v, 'Email', 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) fail(400, 'That email address does not look right.');
  return s;
}
function password(v) {
  if (typeof v !== 'string' || v.length < 10) fail(400, 'Use at least 10 characters for the password.');
  if (v.length > 200) fail(400, 'That password is too long.');
  return v;
}
function date(v) {
  if (v === null || v === '') return null;
  const ok = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().startsWith(v);
  return ok ? v : fail(400, 'That date is not valid.');
}

export function createApi(db, { notify = () => {}, perAddress = 60, mail = null } = {}) {
  const byAccount = limiter(10, 15 * 60000), byAddress = limiter(perAddress, 15 * 60000);
  // Email goes to people who did not ask for it, so both sides are limited: who sends, and who receives
  const mailFrom = limiter(30, 3600000), mailTo = limiter(3, 3600000);
  const now = () => Date.now();

  // ---------- who is asking, and what can they reach ----------
  const roleIn = (user, wid) => db.get('SELECT role FROM members WHERE workspace_id = ? AND user_id = ?', wid, user.id)?.role;
  function workspace(user, wid, action) {
    const w = db.get('SELECT * FROM workspaces WHERE id = ?', wid), role = w && roleIn(user, wid);
    if (!role) fail(404, 'That workspace does not exist, or you are not in it.');
    if (action && !can(role, action)) fail(403, 'Your role does not allow that.');
    return { w, role };
  }
  const access = (pid, uid) => db.get('SELECT * FROM project_access WHERE project_id = ? AND user_id = ?', pid, uid);
  function project(user, pid, action) {
    const p = db.get('SELECT * FROM projects WHERE id = ?', pid), role = p && roleIn(user, p.workspace_id);
    const a = role && access(pid, user.id);
    if (!role || !(can(role, 'project.seeAll') || a)) fail(404, 'That project does not exist, or it has not been shared with you.');
    if (action && !can(role, action)) fail(403, 'Your role does not allow that.');
    return { p, role, comment: canComment(role, a) };
  }
  function task(user, tid, action) {
    const t = db.get('SELECT * FROM tasks WHERE id = ?', tid);
    if (!t) fail(404, 'That task does not exist.');
    return { t, ...project(user, t.project_id, action) };
  }
  const mayOpen = (user, pid) => { try { project(user, pid); return true; } catch { return false; } };

  /** People who can be given a task: anyone but guests who can open the project. */
  const assignable = p => db.all(`SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id
    WHERE m.workspace_id = ? AND (m.role IN ('owner','admin','lead') OR (m.role = 'member' AND EXISTS
      (SELECT 1 FROM project_access a WHERE a.project_id = ? AND a.user_id = u.id))) ORDER BY u.name COLLATE NOCASE`, p.workspace_id, p.id);

  const log = (p, t, actor, type, data = {}) => db.run('INSERT INTO activity (project_id, task_id, actor_id, type, data, created_at) VALUES (?,?,?,?,?,?)',
    p.id, t?.id ?? null, actor.id, type, JSON.stringify({ ...(t && { ref: `${p.key}-${t.num}`, title: t.title }), ...data }), now());
  const readActivity = rows => rows.map(a => ({ id: a.id, type: a.type, actor: a.actor ?? 'Someone who left', taskNum: a.num ?? null, at: a.created_at, ...JSON.parse(a.data) }));
  const taskOut = t => ({ id: t.id, num: t.num, title: t.title, description: t.description, columnId: t.column_id, assigneeId: t.assignee_id,
    priority: t.priority, dueDate: t.due_date, createdBy: t.created_by, createdAt: t.created_at, updatedAt: t.updated_at, comments: t.comments ?? 0 });

  /** Removes open tasks from someone who can no longer hold them. */
  function unassign(actor, uid, projects) {
    const who = db.get('SELECT name FROM users WHERE id = ?', uid);
    for (const p of projects) for (const t of db.all('SELECT * FROM tasks WHERE project_id = ? AND assignee_id = ?', p.id, uid)) {
      db.run('UPDATE tasks SET assignee_id = NULL, updated_at = ? WHERE id = ?', now(), t.id);
      log(p, t, actor, 'task.assignee', { from: who.name, to: null });
    }
  }
  const projectsOf = wid => db.all('SELECT * FROM projects WHERE workspace_id = ?', wid);
  const revokeInvitesBy = (wid, uid) => db.run('UPDATE invites SET revoked_at = ? WHERE workspace_id = ? AND invited_by = ? AND accepted_at IS NULL AND revoked_at IS NULL', now(), wid, uid);

  function startSession(user) {
    const token = newToken();
    db.run('DELETE FROM sessions WHERE expires_at < ?', now());
    db.run('INSERT INTO sessions VALUES (?,?,?)', hashToken(token), user.id, now() + SESSION);
    return token;
  }
  const publicUser = u => ({ id: u.id, name: u.name, email: u.email });
  const memberships = u => db.all(`SELECT w.id, w.name, m.role FROM members m JOIN workspaces w ON w.id = m.workspace_id WHERE m.user_id = ? ORDER BY m.joined_at`, u.id);

  function invite(token) {
    const i = db.get(`SELECT i.*, w.name AS workspace, u.name AS inviter FROM invites i JOIN workspaces w ON w.id = i.workspace_id
      LEFT JOIN users u ON u.id = i.invited_by WHERE i.token_hash = ?`, hashToken(token));
    if (!i || i.revoked_at) fail(404, 'This invite link is no longer valid. Ask for a new one.');
    if (i.accepted_at) fail(410, 'This invite has already been used. Log in to open the workspace.');
    if (i.expires_at < now()) fail(410, 'This invite has expired. Ask for a new one.');
    return i;
  }

  const routes = [];
  const on = (method, path, handler, open = false) =>
    routes.push({ method, open, handler, re: new RegExp(`^/api${path.replace(/:(\w+)/g, '(?<$1>[\\w-]+)')}$`) });

  // ---------- accounts ----------
  on('POST', '/signup', async ({ body, ip }) => {
    if (byAddress.blocked(ip)) fail(429, 'Too many attempts. Try again in 15 minutes.');
    byAddress.hit(ip);
    const name = text(body.name, 'Name', 80), mail = email(body.email), hash = await hashPassword(password(body.password));
    if (db.get('SELECT 1 FROM users WHERE email = ?', mail)) fail(409, 'There is already an account with that email. Log in instead.');
    const user = { id: randomUUID(), name, email: mail };
    db.run('INSERT INTO users VALUES (?,?,?,?,?)', user.id, mail, name, hash, now());
    return { status: 201, session: startSession(user), json: { user } };
  }, true);
  on('POST', '/login', async ({ body, ip }) => {
    const mail = email(body.email), key = `${mail}|${ip}`;
    if (byAccount.blocked(key) || byAddress.blocked(ip)) fail(429, 'Too many attempts. Try again in 15 minutes.');
    const user = db.get('SELECT * FROM users WHERE email = ?', mail);
    if (!await checkPassword(String(body.password ?? '').slice(0, 200), user?.password)) {
      byAccount.hit(key); byAddress.hit(ip);
      fail(401, 'That email and password do not match.');
    }
    byAccount.clear(key);
    return { session: startSession(user), json: { user: publicUser(user) } };
  }, true);
  on('POST', '/logout', ({ sessionHash }) => { db.run('DELETE FROM sessions WHERE token_hash = ?', sessionHash); return { session: null, json: {} }; });
  on('POST', '/forgot', ({ body, ip, origin }) => {
    if (!mail) fail(503, 'This copy of DevCollab does not send email yet. Ask the person who runs it for a reset link.');
    if (byAddress.blocked(ip)) fail(429, 'Too many attempts. Try again in 15 minutes.');
    byAddress.hit(ip);
    const to = email(body.email), user = db.get('SELECT * FROM users WHERE email = ?', to);
    // The answer is the same either way, and does not wait for the email, so it never says who has an account
    if (user && !mailTo.blocked(`reset|${to}`)) {
      mailTo.hit(`reset|${to}`);
      mail.send({ to, subject: 'Choose a new DevCollab password', text: `Someone asked to reset the DevCollab password for ${to}.\n\nChoose a new one here:\n${origin}/reset/${createReset(db, user.id)}\n\nThe link works once, for 1 hour.\nIf this was not you, ignore this email. Your password stays the same.\n` })
        .catch(e => console.error(`A reset email was not sent. ${e.message}`));
    }
    return { json: {} };
  }, true);
  const reset = token => db.get('SELECT u.id, u.email FROM resets r JOIN users u ON u.id = r.user_id WHERE r.token_hash = ? AND r.expires_at > ?', hashToken(token), now())
    ?? fail(404, 'This reset link has been used or has expired. Ask for a new one.');
  on('GET', '/resets/:token', ({ params }) => ({ json: { email: reset(params.token).email } }), true);
  on('POST', '/resets/:token', async ({ params, body, ip }) => {
    reset(params.token);
    const hash = await hashPassword(password(body.password));
    const user = db.tx(() => {
      const u = reset(params.token);   // checked again, in case the link was used while the password was being prepared
      db.run('UPDATE users SET password = ? WHERE id = ?', hash, u.id);
      db.run('DELETE FROM resets WHERE user_id = ?', u.id); db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      return u;
    });
    byAccount.clear(`${user.email}|${ip}`);
    return { session: startSession(user), json: {} };
  }, true);

  /** Asks for the password again before anything that could lock the person out. */
  async function confirm(user, given) {
    const key = `confirm|${user.id}`;
    if (byAccount.blocked(key)) fail(429, 'Too many attempts. Try again in 15 minutes.');
    if (!await checkPassword(String(given ?? '').slice(0, 200), user.password)) { byAccount.hit(key); fail(403, 'That is not your current password.'); }
    byAccount.clear(key);
  }
  on('PATCH', '/me', ({ user, body }) => { db.run('UPDATE users SET name = ? WHERE id = ?', text(body.name, 'Name', 80), user.id); return { json: {} }; });
  on('POST', '/me/password', async ({ user, sessionHash, body }) => {
    const next = password(body.next); await confirm(user, body.current);
    const hash = await hashPassword(next);
    db.tx(() => {
      db.run('UPDATE users SET password = ? WHERE id = ?', hash, user.id);
      db.run('DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?', user.id, sessionHash); db.run('DELETE FROM resets WHERE user_id = ?', user.id);
    });
    return { json: {} };
  });
  on('DELETE', '/me', async ({ user, body }) => {
    await confirm(user, body.password);
    const changed = db.tx(() => {
      const teams = memberships(user), owned = teams.filter(w => w.role === 'owner');
      if (owned.length) fail(409, `You own ${owned.map(w => w.name).join(', ')}. Delete ${owned.length > 1 ? 'those workspaces' : 'that workspace'} first.`);
      const projects = teams.flatMap(w => projectsOf(w.id));
      unassign(user, user.id, projects);
      for (const w of teams) revokeInvitesBy(w.id, user.id);
      db.run('DELETE FROM users WHERE id = ?', user.id);
      return projects.map(p => p.id);
    });
    return { session: null, json: {}, changed };
  });
  on('GET', '/me', ({ user }) => ({ json: { user: publicUser(user), workspaces: memberships(user) } }));

  // ---------- workspaces ----------
  on('POST', '/workspaces', ({ user, body }) => {
    const id = randomUUID(), name = text(body.name, 'Workspace name', 80);
    db.tx(() => {
      db.run('INSERT INTO workspaces VALUES (?,?,?)', id, name, now());
      db.run('INSERT INTO members VALUES (?,?,?,?)', id, user.id, 'owner', now());
    });
    return { status: 201, json: { id, name, role: 'owner' } };
  });
  on('GET', '/workspaces/:wid', ({ user, params }) => {
    const { w, role } = workspace(user, params.wid);
    const projects = db.all(`SELECT p.id, p.name, p.key,
        (SELECT COUNT(*) FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.project_id = p.id AND c.is_done = 0) AS open,
        (SELECT COUNT(*) FROM tasks t JOIN columns c ON c.id = t.column_id WHERE t.project_id = p.id AND c.is_done = 1) AS done
      FROM projects p WHERE p.workspace_id = ? AND (? OR EXISTS (SELECT 1 FROM project_access a WHERE a.project_id = p.id AND a.user_id = ?))
      ORDER BY p.created_at`, w.id, can(role, 'project.seeAll') ? 1 : 0, user.id);
    return { json: { id: w.id, name: w.name, role, projects, can: {
      rename: can(role, 'workspace.rename'), remove: can(role, 'workspace.delete'), people: can(role, 'members.view'),
      manage: can(role, 'members.manage'), createProject: can(role, 'project.create') } } };
  });
  on('PATCH', '/workspaces/:wid', ({ user, params, body }) => {
    const { w } = workspace(user, params.wid, 'workspace.rename');
    db.run('UPDATE workspaces SET name = ? WHERE id = ?', text(body.name, 'Workspace name', 80), w.id);
    return { json: {} };
  });
  on('DELETE', '/workspaces/:wid', ({ user, params, body }) => {
    const { w } = workspace(user, params.wid, 'workspace.delete');
    if (body.name !== w.name) fail(400, 'Type the workspace name exactly to delete it.');
    db.tx(() => {
      db.run('DELETE FROM tasks WHERE project_id IN (SELECT id FROM projects WHERE workspace_id = ?)', w.id);
      db.run('DELETE FROM workspaces WHERE id = ?', w.id);
    });
    return { json: {} };
  });

  // ---------- people ----------
  on('GET', '/workspaces/:wid/people', ({ user, params }) => {
    const { w, role } = workspace(user, params.wid, 'members.view'), manage = can(role, 'members.manage');
    const people = db.all(`SELECT u.id, u.name, u.email, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? ORDER BY m.joined_at`, w.id);
    const invites = manage ? db.all(`SELECT id, email, role, expires_at AS expiresAt FROM invites
      WHERE workspace_id = ? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > ? ORDER BY created_at DESC`, w.id, now()) : [];
    return { json: { people: people.map(p => manage || p.id === user.id ? p : { id: p.id, name: p.name, role: p.role }), invites } };
  });
  on('PATCH', '/workspaces/:wid/people/:uid', ({ user, params, body }) => {
    const { w, role } = workspace(user, params.wid, 'members.manage');
    const target = db.get('SELECT * FROM members WHERE workspace_id = ? AND user_id = ?', w.id, params.uid) ?? fail(404, 'That person is not in this workspace.');
    if (!ROLES.includes(body.role) || body.role === 'owner') fail(400, 'Choose admin, lead, member or guest.');
    if (target.user_id === user.id) fail(403, 'You cannot change your own role.');
    if (target.role === 'owner') fail(403, 'The owner keeps their role.');
    if (role !== 'owner' && (target.role === 'admin' || body.role === 'admin')) fail(403, 'Only the owner can add or remove admins.');
    db.tx(() => {
      db.run('UPDATE members SET role = ? WHERE workspace_id = ? AND user_id = ?', body.role, w.id, target.user_id);
      if (!can(body.role, 'members.manage')) revokeInvitesBy(w.id, target.user_id);
      if (!can(body.role, 'project.seeAll')) unassign(user, target.user_id, projectsOf(w.id).filter(p => body.role === 'guest' || !access(p.id, target.user_id)));
    });
    return { json: {}, changed: projectsOf(w.id).map(p => p.id) };
  });
  on('DELETE', '/workspaces/:wid/people/:uid', ({ user, params }) => {
    const { w, role } = workspace(user, params.wid), self = params.uid === user.id;
    if (!self && !can(role, 'members.manage')) fail(403, 'Your role does not allow that.');
    const target = db.get('SELECT * FROM members WHERE workspace_id = ? AND user_id = ?', w.id, params.uid) ?? fail(404, 'That person is not in this workspace.');
    if (target.role === 'owner') fail(403, 'The owner cannot leave. Delete the workspace instead.');
    if (!self && role !== 'owner' && target.role === 'admin') fail(403, 'Only the owner can add or remove admins.');
    const projects = projectsOf(w.id);
    db.tx(() => {
      unassign(user, target.user_id, projects);
      revokeInvitesBy(w.id, target.user_id);
      for (const p of projects) db.run('DELETE FROM project_access WHERE project_id = ? AND user_id = ?', p.id, target.user_id);
      db.run('DELETE FROM members WHERE workspace_id = ? AND user_id = ?', w.id, target.user_id);
    });
    return { json: {}, changed: projects.map(p => p.id) };
  });

  // ---------- invites ----------
  on('POST', '/workspaces/:wid/invites', async ({ user, params, body, origin }) => {
    const { w, role } = workspace(user, params.wid, 'members.manage'), to = email(body.email);
    if (!['admin', 'lead', 'member', 'guest'].includes(body.role)) fail(400, 'Choose admin, lead, member or guest.');
    if (body.role === 'admin' && role !== 'owner') fail(403, 'Only the owner can add or remove admins.');
    if (db.get('SELECT 1 FROM members m JOIN users u ON u.id = m.user_id WHERE m.workspace_id = ? AND u.email = ?', w.id, to)) fail(409, 'That person is already in this workspace.');
    const own = new Set(projectsOf(w.id).map(p => p.id)), ids = Array.isArray(body.projectIds) ? [...new Set(body.projectIds)] : [];
    if (!ids.every(id => own.has(id))) fail(400, 'One of those projects is not in this workspace.');
    if (body.role === 'guest' && !ids.length) fail(400, 'Choose at least one project to share with a guest.');
    const token = newToken();
    db.tx(() => {
      db.run('UPDATE invites SET revoked_at = ? WHERE workspace_id = ? AND email = ? AND accepted_at IS NULL AND revoked_at IS NULL', now(), w.id, to);
      db.run('INSERT INTO invites (id, workspace_id, email, role, project_ids, can_comment, token_hash, invited_by, created_at, expires_at) VALUES (?,?,?,?,?,?,?,?,?,?)',
        randomUUID(), w.id, to, body.role, JSON.stringify(['member', 'guest'].includes(body.role) ? ids : []), body.canComment ? 1 : 0, hashToken(token), user.id, now(), now() + INVITE);
    });
    const path = `/invite/${token}`; let emailed = null;   // null: this copy does not send email
    if (mail) {
      emailed = !mailFrom.blocked(user.id) && !mailTo.blocked(`invite|${to}`);
      if (emailed) {
        mailFrom.hit(user.id); mailTo.hit(`invite|${to}`);
        const as = { admin: 'an admin', lead: 'a project lead', member: 'a member', guest: 'a guest' }[body.role];
        await mail.send({ to, subject: `${user.name} invited you to ${w.name} on DevCollab`, text: `${user.name} invited you to join ${w.name} on DevCollab as ${as}.\n\nJoin here:\n${origin}${path}\n\nThe link works once, for this address only, for 7 days.\nIf you were not expecting this, ignore this email.\n` })
          .catch(e => { emailed = false; console.error(`An invite email was not sent. ${e.message}`); });
      }
    }
    return { status: 201, json: { path, emailed } };
  });
  on('DELETE', '/workspaces/:wid/invites/:iid', ({ user, params }) => {
    const { w } = workspace(user, params.wid, 'members.manage');
    db.run('UPDATE invites SET revoked_at = ? WHERE id = ? AND workspace_id = ? AND accepted_at IS NULL', now(), params.iid, w.id);
    return { json: {} };
  });
  on('GET', '/invites/:token', ({ params }) => {
    const i = invite(params.token);
    return { json: { workspace: i.workspace, inviter: i.inviter, email: i.email, role: i.role, hasAccount: !!db.get('SELECT 1 FROM users WHERE email = ?', i.email) } };
  }, true);
  on('POST', '/invites/:token/accept', ({ user, params }) => {
    const i = invite(params.token);
    if (i.email !== user.email) fail(403, `This invite is for ${i.email}. You are logged in as ${user.email}.`);
    db.tx(() => {
      db.run('UPDATE invites SET accepted_at = ? WHERE id = ?', now(), i.id);
      if (roleIn(user, i.workspace_id)) return;
      db.run('INSERT INTO members VALUES (?,?,?,?)', i.workspace_id, user.id, i.role, now());
      for (const pid of JSON.parse(i.project_ids)) if (db.get('SELECT 1 FROM projects WHERE id = ?', pid))
        db.run('INSERT INTO project_access VALUES (?,?,?)', pid, user.id, i.can_comment);
    });
    return { json: { workspaceId: i.workspace_id } };
  });

  // ---------- projects ----------
  on('POST', '/workspaces/:wid/projects', ({ user, params, body }) => {
    const { w } = workspace(user, params.wid, 'project.create'), name = text(body.name, 'Project name', 80);
    const letters = name.normalize('NFD').toUpperCase().replace(/[^A-Z0-9 ]/g, '').split(/\s+/).filter(Boolean);
    let key = body.key ? text(body.key, 'Short code', 5).toUpperCase() : (letters.length > 1 ? letters.map(x => x[0]).join('') : letters[0] ?? '').replace(/^\d+/, '').slice(0, 3);
    if (!body.key && key.length < 2) key = 'PRJ';
    if (!/^[A-Z][A-Z0-9]{1,4}$/.test(key)) fail(400, 'The short code needs 2 to 5 letters or numbers, starting with a letter.');
    const taken = k => db.get('SELECT 1 FROM projects WHERE workspace_id = ? AND key = ?', w.id, k);
    if (taken(key)) {
      if (body.key) fail(409, `Another project already uses ${key}.`);
      const base = key.slice(0, 3); let n = 2; while (taken(base + n)) n++; key = base + n;
    }
    const p = { id: randomUUID(), key };
    db.tx(() => {
      db.run('INSERT INTO projects (id, workspace_id, name, key, created_at) VALUES (?,?,?,?,?)', p.id, w.id, name, key, now());
      COLUMNS.forEach((c, i) => db.run('INSERT INTO columns VALUES (?,?,?,?,?)', randomUUID(), p.id, c, i, c === 'Done' ? 1 : 0));
      log(p, null, user, 'project.created', { name });
    });
    return { status: 201, json: { id: p.id, name, key } };
  });
  on('GET', '/projects/:pid', ({ user, params }) => {
    const { p, role, comment } = project(user, params.pid), code = seesCode(role), prs = {};
    if (code) for (const l of db.all(`SELECT l.task_id, l.ref, l.state FROM links l JOIN tasks t ON t.id = l.task_id WHERE t.project_id = ? AND l.kind = 'pr' ORDER BY l.at`, p.id)) prs[l.task_id] = { number: l.ref, state: l.state };
    const tasks = db.all(`SELECT t.*, (SELECT COUNT(*) FROM comments c WHERE c.task_id = t.id) AS comments FROM tasks t WHERE t.project_id = ? ORDER BY t.position`, p.id);
    return { json: {
      id: p.id, name: p.name, key: p.key, workspace: { id: p.workspace_id, name: db.get('SELECT name FROM workspaces WHERE id = ?', p.workspace_id).name },
      columns: db.all('SELECT id, name, is_done AS isDone FROM columns WHERE project_id = ? ORDER BY position', p.id),
      tasks: tasks.map(t => ({ ...taskOut(t), pr: prs[t.id] ?? null })), people: assignable(p), github: code && !!connection(p),
      can: { edit: can(role, 'task.edit'), comment, settings: can(role, 'project.settings'), share: can(role, 'project.share') }
    } };
  });
  on('PATCH', '/projects/:pid', ({ user, params, body }) => {
    const { p } = project(user, params.pid, 'project.settings'), name = text(body.name, 'Project name', 80);
    if (name !== p.name) db.tx(() => { db.run('UPDATE projects SET name = ? WHERE id = ?', name, p.id); log(p, null, user, 'project.renamed', { from: p.name, to: name }); });
    return { json: {}, changed: [p.id] };
  });
  on('DELETE', '/projects/:pid', ({ user, params, body }) => {
    const { p } = project(user, params.pid, 'project.settings');
    if (body.name !== p.name) fail(400, 'Type the project name exactly to delete it.');
    db.tx(() => { db.run('DELETE FROM tasks WHERE project_id = ?', p.id); db.run('DELETE FROM projects WHERE id = ?', p.id); });
    return { json: {} };
  });
  on('GET', '/projects/:pid/activity', ({ user, params, query }) => {
    const { p, role } = project(user, params.pid), before = Number(query.get('before')) || Number.MAX_SAFE_INTEGER;
    const rows = db.all(`SELECT a.*, u.name AS actor, t.num FROM activity a LEFT JOIN users u ON u.id = a.actor_id LEFT JOIN tasks t ON t.id = a.task_id
      WHERE a.project_id = ? AND a.id < ? AND (? OR a.type NOT LIKE 'pr.%') ORDER BY a.id DESC LIMIT 51`, p.id, before, seesCode(role) ? 1 : 0);
    return { json: { items: readActivity(rows.slice(0, 50)), more: rows.length > 50 } };
  });
  on('GET', '/projects/:pid/access', ({ user, params }) => {
    const { p } = project(user, params.pid, 'project.share');
    return { json: db.all(`SELECT u.id, u.name, m.role, a.user_id IS NOT NULL AS access, COALESCE(a.can_comment, 0) AS canComment FROM members m JOIN users u ON u.id = m.user_id
      LEFT JOIN project_access a ON a.project_id = ? AND a.user_id = u.id WHERE m.workspace_id = ? ORDER BY m.joined_at`, p.id, p.workspace_id)
      .map(x => ({ ...x, always: can(x.role, 'project.seeAll'), access: can(x.role, 'project.seeAll') || !!x.access, canComment: x.role !== 'guest' || !!x.canComment })) };
  });
  on('PUT', '/projects/:pid/access/:uid', ({ user, params, body }) => {
    const { p } = project(user, params.pid, 'project.share');
    const role = roleIn({ id: params.uid }, p.workspace_id) ?? fail(404, 'That person is not in this workspace.');
    if (can(role, 'project.seeAll')) fail(400, 'Owners, admins and leads can always open every project.');
    db.tx(() => {
      if (body.access) db.run('INSERT INTO project_access VALUES (?,?,?) ON CONFLICT DO UPDATE SET can_comment = excluded.can_comment', p.id, params.uid, body.canComment ? 1 : 0);
      else { db.run('DELETE FROM project_access WHERE project_id = ? AND user_id = ?', p.id, params.uid); unassign(user, params.uid, [p]); }
    });
    return { json: {}, changed: [p.id] };
  });

  // ---------- GitHub ----------
  // Guests are often clients, so they never see anything about the code
  const seesCode = role => role !== 'guest';
  const linkOut = l => ({ kind: l.kind, repo: l.repo, ref: l.ref, title: l.title, url: l.url, state: l.state, author: l.author, at: l.at });
  const connection = p => db.get('SELECT * FROM github WHERE project_id = ?', p.id);
  on('GET', '/projects/:pid/github', ({ user, params }) => {
    const { p } = project(user, params.pid, 'project.settings'), g = connection(p);
    return { json: g ? { connected: true, repo: g.repo, lastAt: g.last_at, moveOnMerge: !!g.move_on_merge, path: `/api/hooks/github/${g.hook}` } : { connected: false } };
  });
  on('POST', '/projects/:pid/github', ({ user, params }) => {   // connects, or replaces the secret of a connected project
    const { p } = project(user, params.pid, 'project.settings'), secret = newToken();
    db.run('INSERT INTO github (project_id, hook, secret) VALUES (?,?,?) ON CONFLICT (project_id) DO UPDATE SET secret = excluded.secret', p.id, newToken(), secret);
    return { status: 201, json: { path: `/api/hooks/github/${connection(p).hook}`, secret }, changed: [p.id] };
  });
  on('PATCH', '/projects/:pid/github', ({ user, params, body }) => {
    const { p } = project(user, params.pid, 'project.settings');
    db.run('UPDATE github SET move_on_merge = ? WHERE project_id = ?', body.moveOnMerge ? 1 : 0, p.id);
    return { json: {} };
  });
  on('DELETE', '/projects/:pid/github', ({ user, params }) => {
    const { p } = project(user, params.pid, 'project.settings');
    db.run('DELETE FROM github WHERE project_id = ?', p.id);
    return { json: {}, changed: [p.id] };
  });

  // ---------- tasks ----------
  const checkAssignee = (p, id) => {
    if (id === null || id === '') return null;
    return assignable(p).find(x => x.id === id)?.id ?? fail(400, 'That person cannot be given tasks in this project.');
  };
  const checkColumn = (p, id) => db.get('SELECT * FROM columns WHERE id = ? AND project_id = ?', String(id), p.id) ?? fail(400, 'That column is not on this board.');
  const nameOf = id => id ? db.get('SELECT name FROM users WHERE id = ?', id)?.name ?? null : null;

  on('POST', '/projects/:pid/tasks', ({ user, params, body }) => {
    const { p } = project(user, params.pid, 'task.edit'), title = text(body.title, 'Title', 200);
    const col = body.columnId ? checkColumn(p, body.columnId) : db.get('SELECT * FROM columns WHERE project_id = ? ORDER BY position LIMIT 1', p.id);
    const id = randomUUID();
    db.tx(() => {
      const num = db.get('UPDATE projects SET next_num = next_num + 1 WHERE id = ? RETURNING next_num - 1 AS num', p.id).num;
      const pos = db.get('SELECT COALESCE(MAX(position) + 1, 0) AS n FROM tasks WHERE column_id = ?', col.id).n;
      db.run('INSERT INTO tasks (id, project_id, num, title, column_id, position, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)', id, p.id, num, title, col.id, pos, user.id, now(), now());
      log(p, { id, num, title }, user, 'task.created', { to: col.name });
    });
    return { status: 201, json: taskOut(db.get('SELECT * FROM tasks WHERE id = ?', id)), changed: [p.id] };
  });
  on('GET', '/tasks/:tid', ({ user, params }) => {
    const { t, role } = task(user, params.tid);
    const comments = db.all(`SELECT c.*, u.name AS author FROM comments c LEFT JOIN users u ON u.id = c.author_id WHERE c.task_id = ? ORDER BY c.created_at, c.rowid`, t.id);
    const activity = db.all('SELECT a.*, u.name AS actor FROM activity a LEFT JOIN users u ON u.id = a.actor_id WHERE a.task_id = ? AND (? OR a.type NOT LIKE \'pr.%\') ORDER BY a.id DESC LIMIT 100', t.id, seesCode(role) ? 1 : 0);
    const links = seesCode(role) ? db.all(`SELECT * FROM links WHERE task_id = ? ORDER BY CASE kind WHEN 'pr' THEN 0 WHEN 'branch' THEN 1 ELSE 2 END, at DESC LIMIT 50`, t.id) : [];
    return { json: { task: taskOut({ ...t, comments: comments.length }), author: nameOf(t.created_by), canDelete: can(role, 'task.deleteAny') || (can(role, 'task.edit') && t.created_by === user.id),
      comments: comments.map(c => ({ id: c.id, body: c.body, author: c.author ?? 'Someone who left', at: c.created_at, edited: !!c.edited_at, mine: c.author_id === user.id, canDelete: c.author_id === user.id || can(role, 'comment.deleteAny') })),
      activity: readActivity(activity), links: links.map(linkOut) } };
  });
  on('PATCH', '/tasks/:tid', ({ user, params, body }) => {
    const { t, p } = task(user, params.tid, 'task.edit'), set = {}, events = [];
    if ('title' in body) { const v = text(body.title, 'Title', 200); if (v !== t.title) { set.title = v; events.push(['task.renamed', { from: t.title, to: v }]); } }
    if ('description' in body) { const v = text(body.description, 'Description', 20000, { min: 0 }); if (v !== t.description) { set.description = v; events.push(['task.described', {}]); } }
    if ('priority' in body) { if (!PRIORITIES.includes(body.priority)) fail(400, 'That priority does not exist.'); if (body.priority !== t.priority) { set.priority = body.priority; events.push(['task.priority', { from: t.priority, to: body.priority }]); } }
    if ('dueDate' in body) { const v = date(body.dueDate); if (v !== t.due_date) { set.due_date = v; events.push(['task.due', { from: t.due_date, to: v }]); } }
    if ('assigneeId' in body) { const v = checkAssignee(p, body.assigneeId); if (v !== t.assignee_id) { set.assignee_id = v; events.push(['task.assignee', { from: nameOf(t.assignee_id), to: nameOf(v) }]); } }
    if (events.length) db.tx(() => {
      const keys = Object.keys(set);   // names come from the lines above, never from the request
      db.run(`UPDATE tasks SET ${keys.map(k => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`, ...Object.values(set), now(), t.id);
      const fresh = db.get('SELECT * FROM tasks WHERE id = ?', t.id);
      for (const [type, data] of events) log(p, fresh, user, type, data);
    });
    return { json: taskOut(db.get('SELECT * FROM tasks WHERE id = ?', t.id)), changed: events.length ? [p.id] : [] };
  });
  on('POST', '/tasks/:tid/move', ({ user, params, body }) => {
    const { t, p } = task(user, params.tid, 'task.edit'), to = checkColumn(p, body.columnId);
    db.tx(() => {
      const ids = db.all('SELECT id FROM tasks WHERE column_id = ? AND id <> ? ORDER BY position', to.id, t.id).map(x => x.id);
      const at = body.beforeId ? ids.indexOf(body.beforeId) : -1;
      ids.splice(at < 0 ? ids.length : at, 0, t.id);
      if (to.id !== t.column_id) {
        db.run('UPDATE tasks SET column_id = ?, updated_at = ? WHERE id = ?', to.id, now(), t.id);
        log(p, t, user, 'task.moved', { from: db.get('SELECT name FROM columns WHERE id = ?', t.column_id).name, to: to.name });
      }
      ids.forEach((id, i) => db.run('UPDATE tasks SET position = ? WHERE id = ?', i, id));
    });
    return { json: {}, changed: [p.id] };
  });
  on('DELETE', '/tasks/:tid', ({ user, params }) => {
    const { t, p, role } = task(user, params.tid, 'task.edit');
    if (!can(role, 'task.deleteAny') && t.created_by !== user.id) fail(403, 'You can delete only the tasks you created.');
    db.tx(() => { log(p, t, user, 'task.deleted'); db.run('DELETE FROM tasks WHERE id = ?', t.id); });
    return { json: {}, changed: [p.id] };
  });

  // ---------- comments ----------
  on('POST', '/tasks/:tid/comments', ({ user, params, body }) => {
    const { t, p, comment } = task(user, params.tid);
    if (!comment) fail(403, 'Comments are switched off for you on this project.');
    const id = randomUUID();
    db.tx(() => {
      db.run('INSERT INTO comments (id, task_id, author_id, body, created_at) VALUES (?,?,?,?,?)', id, t.id, user.id, text(body.body, 'Comment', 5000), now());
      log(p, t, user, 'comment.added');
    });
    return { status: 201, json: { id }, changed: [p.id] };
  });
  const findComment = (user, cid) => { const c = db.get('SELECT * FROM comments WHERE id = ?', cid) ?? fail(404, 'That comment does not exist.'); return { c, ...task(user, c.task_id) }; };
  on('PATCH', '/comments/:cid', ({ user, params, body }) => {
    const { c, p, comment } = findComment(user, params.cid);
    if (c.author_id !== user.id || !comment) fail(403, 'You can edit only your own comments.');
    db.run('UPDATE comments SET body = ?, edited_at = ? WHERE id = ?', text(body.body, 'Comment', 5000), now(), c.id);
    return { json: {}, changed: [p.id] };
  });
  on('DELETE', '/comments/:cid', ({ user, params }) => {
    const { c, p, role } = findComment(user, params.cid);
    if (c.author_id !== user.id && !can(role, 'comment.deleteAny')) fail(403, 'You can delete only your own comments.');
    db.run('DELETE FROM comments WHERE id = ?', c.id);
    return { json: {}, changed: [p.id] };
  });

  return {
    mayOpen,
    /** A message from GitHub. The secret signs every one, so nobody else can send them. */
    hook: id => db.get('SELECT * FROM github WHERE hook = ?', id),
    github({ hook, headers, raw }) {
      if (!signedBy(hook.secret, raw, headers['x-hub-signature-256'])) fail(401, 'The signature does not match. Check the secret in the webhook settings.');
      let body; try { body = readPayload(raw, headers['content-type']); } catch { fail(400, 'That message could not be read.'); }
      const p = db.get('SELECT * FROM projects WHERE id = ?', hook.project_id);
      const changed = db.tx(() => applyEvent(db, { p, hook, event: headers['x-github-event'], body, log, now }));
      if (changed) notify(p.id);
    },
    userFor(token) {
      const hash = hashToken(token ?? '');
      const row = token && db.get('SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?', hash, now());
      return row ? { user: row, sessionHash: hash } : {};
    },
    async handle({ method, path, query, body, token, ip, origin }) {
      const matches = routes.map(r => [r, r.re.exec(path)]).filter(([, m]) => m);
      if (!matches.length) fail(404, 'Not found.');
      const [route, m] = matches.find(([r]) => r.method === method) ?? fail(405, 'Not allowed.');
      const who = this.userFor(token);
      if (!route.open && !who.user) fail(401, 'Log in to continue.');
      const out = await route.handler({ ...who, params: m.groups ?? {}, query, body: body && typeof body === 'object' && !Array.isArray(body) ? body : {}, ip, origin });
      for (const pid of new Set(out.changed ?? [])) notify(pid);
      return out;
    }
  };
}
