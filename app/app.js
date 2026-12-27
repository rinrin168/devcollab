import { h, api, say, field, form, input, select, when, showDate, icon, tile } from './lib.js';
import { boardView } from './board.js';

const root = document.getElementById('app');
export const ROLE = {
  owner: ['Owner', 'Runs the workspace and can delete it.'],
  admin: ['Admin', 'Manages people and project settings.'],
  lead: ['Project lead', 'Creates projects, shares them, and sees them all.'],
  member: ['Member', 'Works on the projects shared with them.'],
  guest: ['Guest', 'Reads the boards you share. Comments only if you allow it.']
};
/** The same roles, said to the person being invited. */
const INVITED = {
  admin: 'You will manage people and project settings.', lead: 'You will create projects, share them, and see them all.',
  member: 'You will work on the projects shared with you.', guest: 'You will be able to read the boards shared with you.'
};
let me = null, current = null, turn = 0;

// ---------- moving between screens ----------
export function go(path, { replace = false } = {}) { history[replace ? 'replaceState' : 'pushState'](null, '', path); return show(); }
addEventListener('popstate', () => show());
document.addEventListener('click', e => {
  const a = e.target.closest('a[href]');
  if (!a || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || a.target || a.origin !== location.origin || !/^\/(signup|login|forgot|reset|account|w|invite)\b/.test(a.pathname)) return;
  e.preventDefault(); go(a.pathname + a.search);
});

const routes = [
  [/^\/signup\/?$/, () => authView('signup'), true], [/^\/login\/?$/, () => authView('login'), true],
  [/^\/forgot\/?$/, forgotView, true], [/^\/reset\/([\w-]+)$/, resetView, true], [/^\/account\/?$/, accountView],
  [/^\/invite\/([\w-]+)$/, inviteView, true], [/^\/w\/?$/, homeView],
  [/^\/w\/([\w-]+)$/, projectsView], [/^\/w\/([\w-]+)\/people$/, peopleView], [/^\/w\/([\w-]+)\/settings$/, settingsView],
  [/^\/w\/([\w-]+)\/p\/([\w-]+)$/, (w, p) => inProject(w, p, 'Board', boardView)],
  [/^\/w\/([\w-]+)\/p\/([\w-]+)\/history$/, (w, p) => inProject(w, p, 'History', historyView)],
  [/^\/w\/([\w-]+)\/p\/([\w-]+)\/access$/, (w, p) => inProject(w, p, 'Access', accessView)],
  [/^\/w\/([\w-]+)\/p\/([\w-]+)\/settings$/, (w, p) => inProject(w, p, 'Settings', projectSettingsView)]
];
async function show() {
  const path = location.pathname, query = new URLSearchParams(location.search);
  if (current?.path === path && current.update) return current.update(query);
  const mine = ++turn;
  current?.destroy?.(); current = { path };
  try {
    if (!me) me = await api('GET', '/me').catch(e => { if (e.status === 401) return null; throw e; });
    const [re, view, open] = routes.find(([r]) => r.test(path)) ?? [];
    if (!re) return go('/w', { replace: true });
    if (!me && !open) return go(`/login?next=${encodeURIComponent(path + location.search)}`, { replace: true });
    const out = await view(...re.exec(path).slice(1));
    if (mine !== turn || !out) { out?.destroy?.(); return; }
    current = { path, ...out };
    document.title = `${out.title} · DevCollab`;
    root.replaceChildren(out.el);
    scrollTo(0, 0);
    if (!out.el.querySelector('[autofocus]')) out.el.querySelector('h1')?.focus({ preventScroll: true });
    else out.el.querySelector('[autofocus]').focus();
    out.update?.(query);
  } catch (e) {
    if (mine !== turn) return;
    if (e.status === 401) { me = null; return go(`/login?next=${encodeURIComponent(path)}`, { replace: true }); }
    root.replaceChildren(frame({}, h('div', { class: 'page narrow' }, h1(e.status === 404 ? 'Nothing here for you' : 'That did not load'), h('p', {}, e.message),
      h('p', {}, e.status === 404 ? h('a', { href: '/w' }, 'Go to your workspaces') : h('button', { class: 'btn', onclick: () => show() }, 'Try again')))));
  }
}
const h1 = t => h('h1', { tabindex: '-1' }, t);
const reload = () => { current = null; return show(); };
const refreshMe = async () => { me = await api('GET', '/me'); };

function frame({ ws, tab, project, art }, ...content) {
  const link = (href, label) => h('a', { href, 'aria-current': tab === label ? 'page' : null }, icon(label.toLowerCase()), label);
  return h('div', { class: ws ? 'frame roomy' : art ? 'frame split' : 'frame' },
    h('a', { class: 'skip', href: '#main', onclick: e => { e.preventDefault(); document.getElementById('main').focus(); } }, 'Skip to content'),
    h('header', { class: 'side' },
      h('a', { class: 'brand', href: me ? '/w' : '/' }, h('img', { class: 'logo', src: '/assets/favicon.svg', alt: '', width: 24, height: 24 }), 'DevCollab'),
      ws && h('a', { class: 'ws', href: `/w/${ws.id}` }, tile(ws.name), ws.name),
      ws && h('nav', { 'aria-label': 'Workspace' }, link(`/w/${ws.id}`, 'Projects'),
        ws.projects.length > 0 && h('ul', { class: 'jump' }, ws.projects.map(p => h('li', {}, h('a', { href: `/w/${ws.id}/p/${p.id}`, 'aria-current': project?.id === p.id ? 'true' : null }, h('span', {}, p.name), h('span', { class: 'mono' }, p.key))))),
        ws.can.people && link(`/w/${ws.id}/people`, 'People'), link(`/w/${ws.id}/settings`, 'Settings')),
      me && h('div', { class: 'me' }, tile(me.user.name, 'soft'), h('a', { href: '/account', 'aria-label': `${me.user.name}, your account`, 'aria-current': tab === 'Account' ? 'page' : null }, me.user.name), h('button', { class: 'link', onclick: logout }, 'Log out'))),
    h('main', { id: 'main', tabindex: '-1' }, content),
    art && h('img', { class: 'art', src: '/assets/workflow.jpg', alt: '' }));
}
async function logout() { try { await api('POST', '/logout'); } catch (e) { if (e.status !== 401) return say(e.message); } me = null; go('/login'); }

// ---------- accounts ----------
function nextPath() { const n = new URLSearchParams(location.search).get('next') ?? ''; return /^\/(w|invite|account)(\/|$|\?)/.test(n) ? n : '/w'; }
function authView(kind, { mail = '', after = nextPath() } = {}) {
  if (me) { go(after, { replace: true }); return null; }
  const isNew = kind === 'signup', search = after === '/w' ? '' : `?next=${encodeURIComponent(after)}`;
  const el = form({ action: isNew ? 'Create account' : 'Log in', onsave: async f => {
    await api('POST', `/${kind}`, { name: f.elements.name?.value, email: f.email.value, password: f.password.value });
    await refreshMe(); go(after);
  } },
    isNew && field('Your name', input('name', { autocomplete: 'name', maxlength: 80, autofocus: true })),
    field('Email', input('email', { type: 'email', autocomplete: 'email', value: mail, readonly: !!mail, autofocus: !isNew && !mail })),
    field('Password', input('password', { type: 'password', autocomplete: isNew ? 'new-password' : 'current-password', autofocus: !isNew && !!mail }), isNew && 'At least 10 characters.'),
    !isNew && h('p', {}, h('a', { href: '/forgot' }, 'Forgot your password?')));
  return { title: isNew ? 'Create account' : 'Log in', el: frame({ art: true }, h('div', { class: 'page narrow' },
    h1(isNew ? 'Start a workspace' : 'Log in'), isNew && h('p', {}, 'First, an account. You name the workspace next.'), el,
    h('p', { class: 'aside' }, isNew ? 'Already have an account? ' : 'New here? ', h('a', { href: (isNew ? '/login' : '/signup') + search }, isNew ? 'Log in' : 'Create an account')))) };
}
function forgotView() {
  const page = h('div', { class: 'page narrow' }, h1('Reset your password'), h('p', {}, 'Enter the email you signed up with. We will send a link for choosing a new password.'),
    form({ action: 'Send reset link', onsave: async f => {
      const mail = f.email.value.trim(); await api('POST', '/forgot', { email: mail });
      const title = h1('Check your email');
      page.replaceChildren(title, h('p', {}, `If ${mail} has an account, a reset link is on its way. It works once, for 1 hour.`), h('p', { class: 'aside' }, 'Nothing after a few minutes? Look in your spam folder, or ', h('a', { href: '/forgot', onclick: e => { e.preventDefault(); reload(); } }, 'try again'), '.'));
      title.focus();
    } }, field('Email', input('email', { type: 'email', autocomplete: 'email', autofocus: true, value: me?.user.email }))),
    h('p', { class: 'aside' }, me ? h('a', { href: '/account' }, 'Back to your account') : h('a', { href: '/login' }, 'Back to log in')));
  return { title: 'Reset your password', el: frame({ art: true }, page) };
}
async function resetView(token) {
  let email;
  try { ({ email } = await api('GET', `/resets/${token}`)); } catch (e) {
    if (e.status !== 404) throw e;
    return { title: 'Link expired', el: frame({ art: true }, h('div', { class: 'page narrow' }, h1('This link no longer works'), h('p', {}, 'Reset links work once, for 1 hour.'), h('p', { class: 'aside' }, h('a', { href: '/forgot' }, 'Get a new link')))) };
  }
  return { title: 'Choose a new password', el: frame({ art: true }, h('div', { class: 'page narrow' }, h1('Choose a new password'), h('p', {}, 'This logs you out everywhere else.'),
    form({ action: 'Save new password', onsave: async f => { await api('POST', `/resets/${token}`, { password: f.password.value }); await refreshMe(); await go('/w', { replace: true }); say('Password changed. You are logged in.'); } },
      field('Email', input('email', { type: 'email', autocomplete: 'username', value: email, readonly: true })),
      field('New password', input('password', { type: 'password', autocomplete: 'new-password', autofocus: true }), 'At least 10 characters.')))) };
}
async function accountView() {
  await refreshMe();
  const owned = me.workspaces.filter(w => w.role === 'owner'), secret = (name, auto) => input(name, { type: 'password', autocomplete: auto });
  return { title: 'Your account', el: frame({ tab: 'Account' }, h('div', { class: 'page narrow' }, h1('Your account'), h('p', {}, `You log in with ${me.user.email}.`),
    form({ action: 'Save name', onsave: async f => { await api('PATCH', '/me', { name: f.elements.name.value }); await reload(); say('Name saved.'); } },
      field('Your name', input('name', { value: me.user.name, maxlength: 80, autocomplete: 'name' }), 'Everyone in your workspaces sees this.')),
    h('section', {}, h('h2', {}, 'Change your password'), form({ action: 'Change password', quiet: true, onsave: async f => {
      await api('POST', '/me/password', { current: f.current.value, next: f.next.value }); f.reset(); say('Password changed. Other devices were logged out.');
    } }, field('Current password', secret('current', 'current-password')), field('New password', secret('next', 'new-password'), 'At least 10 characters.'), h('p', {}, h('a', { href: '/forgot' }, 'Forgot your password?')))),
    h('section', {}, h('h2', {}, 'Delete your account'), owned.length
      ? [h('p', {}, 'You own the workspaces below. Delete them first, in their settings.'), h('ul', { class: 'list' }, owned.map(w => h('li', {}, h('a', { href: `/w/${w.id}/settings` }, w.name))))]
      : [h('p', {}, 'You leave every workspace, and your tasks become unassigned. Your comments stay, without your name. History still says which tasks you were given. This cannot be undone.'),
        form({ action: 'Delete account', quiet: true, onsave: async f => { await api('DELETE', '/me', { password: f.password.value }); me = null; await go('/login'); say('Your account was deleted.'); } }, field('Your password', secret('password', 'current-password')))]))) };
}
async function inviteView(token) {
  const i = await api('GET', `/invites/${token}`), path = `/invite/${token}`;
  const intro = h('p', {}, `${i.inviter ?? 'Someone'} invited ${i.email} to join as ${/^[aeiou]/i.test(ROLE[i.role][0]) ? 'an' : 'a'} ${ROLE[i.role][0].toLowerCase()}. ${INVITED[i.role]}`);
  let body;
  if (me?.user.email === i.email) body = form({ action: 'Join workspace', onsave: async () => { const { workspaceId } = await api('POST', `/invites/${token}/accept`); await refreshMe(); go(`/w/${workspaceId}`); } });
  else if (me) body = h('div', {}, h('p', {}, `You are logged in as ${me.user.email}. Log out, then open this link again with the invited address.`), h('button', { class: 'btn', onclick: async () => { await api('POST', '/logout'); me = null; reload(); } }, 'Log out'));
  else { const auth = authView(i.hasAccount ? 'login' : 'signup', { mail: i.email, after: path }); body = auth.el.querySelector('form'); }
  return { title: 'Invite', el: frame({ art: true }, h('div', { class: 'page narrow' }, h1(`Join ${i.workspace}`), intro, body)) };
}

// ---------- workspaces ----------
async function homeView() {
  await refreshMe();
  const list = me.workspaces, first = !list.length;
  const make = form({ action: 'Create workspace', onsave: async f => { const w = await api('POST', '/workspaces', { name: f.elements.name.value }); await refreshMe(); go(`/w/${w.id}`); } },
    field('Workspace name', input('name', { maxlength: 80, autofocus: first }), 'Usually your team or company name.'));
  return { title: 'Workspaces', el: frame({}, h('div', { class: 'page narrow' }, h1(first ? 'Name your workspace' : 'Your workspaces'),
    !first && h('ul', { class: 'list' }, list.map(w => h('li', {}, tile(w.name), h('a', { class: 'big', href: `/w/${w.id}` }, w.name), h('span', { class: 'quiet' }, ROLE[w.role][0])))),
    first ? make : h('details', {}, h('summary', {}, 'Create another workspace'), make))) };
}
async function projectsView(wid) {
  const ws = await api('GET', `/workspaces/${wid}`), first = !ws.projects.length;
  const make = ws.can.createProject && form({ action: 'Create project', onsave: async f => { const p = await api('POST', `/workspaces/${wid}/projects`, { name: f.elements.name.value, key: f.key.value || undefined }); go(`/w/${wid}/p/${p.id}`); } },
    field('Project name', input('name', { maxlength: 80, autofocus: first })), field('Short code, optional', input('key', { maxlength: 5, class: 'short' }), 'Goes in front of ticket numbers, like DC-142. Leave it empty and one is made from the name.'));
  return { title: ws.name, el: frame({ ws, tab: 'Projects' }, h('div', { class: 'page' }, h1(first && make ? 'Start with a project' : 'Projects'),
    first ? !make && h('p', {}, 'No project has been shared with you yet. Ask whoever invited you.')
      : h('ul', { class: 'list' }, ws.projects.map(p => h('li', {}, h('span', { class: 'mono tile soft' }, p.key), h('a', { class: 'big', href: `/w/${wid}/p/${p.id}` }, p.name), h('div', { class: 'progress' }, h('span', { class: 'quiet' }, p.open + p.done ? `${p.open} open, ${p.done} done` : 'No tasks yet'), p.open + p.done > 0 && h('progress', { max: p.open + p.done, value: p.done, 'aria-label': `${p.name}, tasks done` }))))),
    make && (first ? h('div', { class: 'narrow' }, make) : h('details', { class: 'narrow' }, h('summary', {}, 'Create another project'), make)))) };
}
async function settingsView(wid) {
  const ws = await api('GET', `/workspaces/${wid}`);
  return { title: 'Settings', el: frame({ ws, tab: 'Settings' }, h('div', { class: 'page narrow' }, h1('Workspace settings'),
    ws.can.rename && form({ action: 'Save name', onsave: async f => { await api('PATCH', `/workspaces/${wid}`, { name: f.elements.name.value }); say('Name saved.'); reload(); } }, field('Workspace name', input('name', { value: ws.name, maxlength: 80 }))),
    ws.can.remove
      ? danger('Delete this workspace', 'Every project, task and comment in it goes too. This cannot be undone.', ws.name, async name => { await api('DELETE', `/workspaces/${wid}`, { name }); say('Workspace deleted.'); go('/w'); })
      : h('section', {}, h('h2', {}, 'Leave this workspace'), h('p', {}, 'Your tasks become unassigned. You need a new invite to come back.'),
        sure('Leave workspace', async () => { await api('DELETE', `/workspaces/${wid}/people/${me.user.id}`); say('You left the workspace.'); go('/w'); })))) };
}
const danger = (title, warn, name, act) => h('section', {}, h('h2', {}, title), h('p', {}, warn),
  form({ action: title.replace(/this /, ''), quiet: true, onsave: f => act(f.elements.name.value) }, field(`Type ${name} to confirm`, input('name'))));
/** A button that asks once before it acts. */
export function sure(label, act, cls = 'btn plain') {
  const b = h('button', { type: 'button', class: cls, onclick: async () => {
    if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = `${label}? Click again to confirm`; setTimeout(() => { delete b.dataset.armed; b.textContent = label; }, 5000); return; }
    b.disabled = true; try { await act(); } catch (e) { say(e.message); } b.disabled = false;
  } }, label);
  return b;
}

// ---------- people ----------
async function peopleView(wid) {
  const [ws, { people, invites }] = await Promise.all([api('GET', `/workspaces/${wid}`), api('GET', `/workspaces/${wid}/people`)]);
  const boss = ws.role === 'owner', roles = ['admin', 'lead', 'member', 'guest'].filter(r => boss || r !== 'admin');
  const row = p => {
    const may = ws.can.manage && p.id !== me.user.id && p.role !== 'owner' && (boss || p.role !== 'admin');
    return h('li', {}, tile(p.name), h('div', { class: 'grow' }, h('strong', {}, p.name), p.id === me.user.id && h('span', { class: 'quiet' }, ' (you)'), p.email && h('div', { class: 'quiet' }, p.email)),
      may ? select('role', roles.map(r => [r, ROLE[r][0]]), p.role, { 'aria-label': `Role for ${p.name}`, onchange: async e => {
        try { await api('PATCH', `/workspaces/${wid}/people/${p.id}`, { role: e.target.value }); say(`${p.name} is now ${ROLE[e.target.value][0].toLowerCase()}.`); p.role = e.target.value; } catch (x) { e.target.value = p.role; say(x.message); }
      } }) : h('span', {}, ROLE[p.role][0]),
      may && sure('Remove', async () => { await api('DELETE', `/workspaces/${wid}/people/${p.id}`); say(`${p.name} was removed.`); reload(); }, 'link'));
  };
  let inviteForm;
  if (ws.can.manage) {
    const result = h('div', { 'aria-live': 'polite' }), about = h('p', { class: 'hint' });
    const projects = h('fieldset', {}, h('legend', {}, 'Projects to share'), ws.projects.length ? ws.projects.map(p => h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'project', value: p.id }), p.name)) : h('p', { class: 'hint' }, 'There are no projects yet.'));
    const comment = h('label', { class: 'check' }, h('input', { type: 'checkbox', name: 'canComment' }), 'Let this guest comment');
    const role = select('role', roles.map(r => [r, ROLE[r][0]]), 'member', { onchange: () => sync() });
    const sync = () => { about.textContent = ROLE[role.value][1]; projects.hidden = !['member', 'guest'].includes(role.value); comment.hidden = role.value !== 'guest'; };
    sync();
    inviteForm = h('section', {}, h('h2', {}, 'Invite someone'), form({ action: 'Create invite link', onsave: async f => {
      const mail = f.email.value.trim(), { path, emailed } = await api('POST', `/workspaces/${wid}/invites`, { email: mail, role: role.value, canComment: f.canComment.checked, projectIds: [...f.querySelectorAll('[name=project]:checked')].map(x => x.value) });
      const link = input('link', { value: location.origin + path, readonly: true, onfocus: e => e.target.select() });
      result.replaceChildren(h('div', { class: 'made' }, field(`Invite link for ${mail}`, link, `${emailed ? 'We emailed it to them. You can also send it yourself.' : emailed === false ? 'The email could not be sent, so send them this link yourself.' : 'Send it to them yourself, since this copy of DevCollab does not send email yet.'} It works once, for that address only, for 7 days. You will not see it again.` + (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) ? ' DevCollab is running only on this computer, so for now the link opens only here.' : '')),
        h('button', { type: 'button', class: 'btn plain', onclick: async () => { try { await navigator.clipboard.writeText(link.value); say('Link copied.'); } catch { link.focus(); say('Press Ctrl+C to copy the link.'); } } }, 'Copy link')));
      f.reset(); role.value = 'member'; sync(); drawInvites((await api('GET', `/workspaces/${wid}/people`)).invites);
    } }, field('Email', input('email', { type: 'email', autocomplete: 'off' })), field('Role', role), about, projects, comment), result);
  }
  const waiting = h('section', {});
  function drawInvites(list) {
    waiting.replaceChildren(...(list.length ? [h('h2', {}, 'Waiting to join'), h('ul', { class: 'list' }, list.map(i => h('li', {}, h('span', { class: 'grow' }, i.email), h('span', { class: 'quiet' }, ROLE[i.role][0]),
      sure('Withdraw', async () => { await api('DELETE', `/workspaces/${wid}/invites/${i.id}`); say('Invite withdrawn.'); drawInvites((await api('GET', `/workspaces/${wid}/people`)).invites); }, 'link'))))] : []));
  }
  drawInvites(invites);
  return { title: 'People', el: frame({ ws, tab: 'People' }, h('div', { class: 'page mid' }, h1('People'), h('ul', { class: 'list' }, people.map(row)), waiting, inviteForm)) };
}

// ---------- inside a project ----------
async function inProject(wid, pid, tab, view) {
  const [ws, project] = await Promise.all([api('GET', `/workspaces/${wid}`), api('GET', `/projects/${pid}`)]), base = `/w/${wid}/p/${pid}`;
  if (project.workspace.id !== wid) { go(`/w/${project.workspace.id}/p/${pid}`, { replace: true }); return null; }
  const link = (label, href) => h('a', { href, 'aria-current': tab === label ? 'page' : null }, icon(label === 'Board' ? 'projects' : label.toLowerCase()), label);
  const tabs = h('nav', { 'aria-label': 'Project' }, link('Board', base), link('History', `${base}/history`), project.can.share && link('Access', `${base}/access`), project.can.settings && link('Settings', `${base}/settings`));
  const out = await view({ project, base, ws, me: me.user });
  const head = h('div', { class: 'phead' }, h('div', { class: 'title-row' }, h1(project.name), out.actions), tabs);
  return { title: tab === 'Board' ? project.name : `${tab}, ${project.name}`, ...out, el: frame({ ws, project }, h('div', { class: `page ${out.cls ?? 'mid'}` }, head, out.el)) };
}
const PRIORITY = { low: 'Low', normal: 'Normal', high: 'High', urgent: 'Urgent' };
/** One line of history, in words. `short` leaves the ticket out, for use inside that ticket. */
export function sentence(a, base, short = false) {
  const ref = short ? 'this task' : a.taskNum ? h('a', { href: `${base}?task=${a.taskNum}` }, h('span', { class: 'mono' }, a.ref), ` ${a.title}`) : `${a.ref} ${a.title}`;
  const parts = {
    'project.created': () => ['created the project'], 'project.renamed': () => [`renamed the project from ${a.from} to ${a.to}`],
    'task.created': () => ['added ', ref, ` to ${a.to}`], 'task.moved': () => ['moved ', ref, ` from ${a.from} to `, h('strong', {}, a.to)],
    'task.assignee': () => a.to ? (a.from ? ['passed ', ref, ` from ${a.from} to ${a.to}`] : ['gave ', ref, ` to ${a.to}`]) : ['took ', ref, ` off ${a.from}`],
    'task.due': () => a.to ? ['set ', ref, ` due ${showDate(a.to)}`, a.from && `, was ${showDate(a.from)}`] : ['cleared the due date on ', ref],
    'task.priority': () => ['set ', ref, ` to ${PRIORITY[a.to].toLowerCase()} priority`], 'task.renamed': () => ['renamed ', short ? ref : h('span', { class: 'mono' }, a.ref), ` from ${a.from} to ${a.to}`],
    'task.described': () => ['edited the description of ', ref], 'task.deleted': () => ['deleted ', ref], 'comment.added': () => ['commented on ', ref],
    'pr.opened': () => [`opened pull request ${a.pr} for `, ref], 'pr.reopened': () => [`reopened pull request ${a.pr} for `, ref],
    'pr.merged': () => [`merged pull request ${a.pr} for `, ref], 'pr.closed': () => [`closed pull request ${a.pr} for `, ref, ' without merging']
  }[a.type]?.() ?? ['changed ', ref];
  return h('li', {}, h('span', { class: 'grow' }, h('strong', {}, a.actor), ' ', parts), when(a.at));
}
async function historyView({ project, base }) {
  const list = h('ul', { class: 'list history' }), more = h('button', { class: 'btn plain', onclick: () => load() }, 'Show earlier');
  let last;
  async function load() {
    more.disabled = true;
    try { const { items, more: rest } = await api('GET', `/projects/${project.id}/activity${last ? `?before=${last}` : ''}`); list.append(...items.map(a => sentence(a, base))); last = items.at(-1)?.id; more.hidden = !rest; }
    catch (e) { say(e.message); }
    more.disabled = false;
  }
  await load();
  return { el: h('div', {}, list, more) };
}
async function accessView({ project }) {
  const people = await api('GET', `/projects/${project.id}/access`);
  const save = async (p, change) => { const next = { ...p, ...change }; await api('PUT', `/projects/${project.id}/access/${p.id}`, { access: next.access, canComment: next.canComment }); Object.assign(p, next); say(`Access saved for ${p.name}.`); };
  return { el: h('div', {}, h('p', {}, 'Owners, admins and project leads can always open this project.'), h('ul', { class: 'list' }, people.map(p => {
    const box = (key, label, off) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p[key], disabled: off, 'aria-label': `${label}, ${p.name}`, onchange: async e => {
      try { await save(p, { [key]: e.target.checked }); const c = e.target.closest('li').querySelectorAll('input')[1]; if (c && key === 'access') c.disabled = !p.access; } catch (x) { e.target.checked = !e.target.checked; say(x.message); }
    } }), label);
    if (p.role === 'guest' && !p.access) p.canComment = false;
    return h('li', {}, tile(p.name), h('div', { class: 'grow' }, h('strong', {}, p.name), h('div', { class: 'quiet' }, ROLE[p.role][0])), box('access', 'Can open', p.always), p.role === 'guest' && box('canComment', 'Can comment', !p.access));
  }))) };
}
/** A read-only value with a button that copies it. */
export function copyable(label, value, hint) {
  const box = input('copy', { value, readonly: true, onfocus: e => e.target.select() });
  return h('div', { class: 'copy' }, field(label, box, hint), h('button', { type: 'button', class: 'btn plain', 'aria-label': `Copy ${label.toLowerCase()}`, onclick: async () => { try { await navigator.clipboard.writeText(value); say(`${label} copied.`); } catch { box.focus(); say('Press Ctrl+C to copy it.'); } } }, 'Copy'));
}
async function githubSection(project) {
  const url = `/projects/${project.id}/github`, box = h('section', {}), local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  async function draw(secret) {
    const g = await api('GET', url), act = f => async () => { try { await f(); } catch (e) { say(e.message); } };
    const connect = () => api('POST', url).then(r => draw(r.secret));
    const how = h('p', {}, `Put a ticket number like ${project.key}-12 in a branch name, commit message or pull request title. It then shows up on that task. Guests never see it.`);
    if (!g.connected) return box.replaceChildren(h('h2', {}, 'GitHub'), how, h('div', { class: 'row gap' }, h('button', { type: 'button', class: 'btn plain', onclick: act(connect) }, 'Connect GitHub')));
    const steps = secret && h('div', { class: 'made' },
      h('p', {}, 'Finish on GitHub. You need admin rights on the repository, and you will not see the secret again.'),
      local && h('p', { class: 'error' }, 'GitHub cannot reach DevCollab at this address. Do this from your public address instead.'),
      h('ol', {}, h('li', {}, 'Open the repository, then Settings, Webhooks, Add webhook.'), h('li', {}, 'Paste the address and the secret below.'), h('li', {}, 'Set Content type to application/json.'), h('li', {}, 'Choose "Let me select individual events", then tick Pushes and Pull requests only.'), h('li', {}, 'Press Add webhook, then come back here and check.')),
      copyable('Payload URL', location.origin + g.path), copyable('Secret', secret));
    const move = h('input', { type: 'checkbox', checked: g.moveOnMerge, onchange: async e => { try { await api('PATCH', url, { moveOnMerge: e.target.checked }); say('Saved.'); } catch (x) { e.target.checked = !e.target.checked; say(x.message); } } });
    box.replaceChildren(...[h('h2', {}, 'GitHub'), how,
      h('p', { class: 'strong-line' }, g.lastAt ? [`Connected to ${g.repo}. Last message `, when(g.lastAt), '.'] : 'Waiting for the first message from GitHub.'),
      steps, h('label', { class: 'check' }, move, 'Move a task to Done when its last open pull request is merged'),
      h('div', { class: 'row gap' }, h('button', { type: 'button', class: 'btn plain', onclick: act(async () => { await draw(secret); say('Checked.'); }) }, 'Check again'),
        sure(secret ? 'Make another secret' : 'Make a new secret', connect), sure('Disconnect', async () => { await api('DELETE', url); await draw(); say('GitHub disconnected. Links already made stay.'); }))].filter(Boolean));
  }
  await draw(); return box;
}
async function projectSettingsView({ project, base }) {
  const github = await githubSection(project);
  return { cls: 'narrow', el: h('div', {}, form({ action: 'Save name', onsave: async f => { await api('PATCH', `/projects/${project.id}`, { name: f.elements.name.value }); say('Name saved.'); reload(); } }, field('Project name', input('name', { value: project.name, maxlength: 80 }))), github,
    danger('Delete this project', 'Its tasks, comments and history go too. This cannot be undone.', project.name, async name => { await api('DELETE', `/projects/${project.id}`, { name }); say('Project deleted.'); go(base.split('/p/')[0]); })) };
}

show();
