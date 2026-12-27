import { h, api, say, field, form, input, select, when, showDate, isLate, initials, icon, tile as badge } from './lib.js';
import { go, sure, sentence, copyable } from './app.js';

const PRIORITIES = [['low', 'Low'], ['normal', 'Normal'], ['high', 'High'], ['urgent', 'Urgent']];

export function boardView({ project, base, ws }) {
  const status = document.getElementById('status');
  let state = project, dragging = null, stale = false, sheet = null, gone = false;
  const P = `/projects/${project.id}`, shells = new Map(), board = h('div', { class: 'board', role: 'list', 'aria-label': 'Board' });
  const sum = h('p', { class: 'quiet' }), bar = h('progress', { 'aria-label': 'Tasks done' }), team = h('ul', { class: 'team', 'aria-label': 'People who can take tasks' });
  const tile = p => [h('span', { 'aria-hidden': 'true' }, initials(p.name)), h('span', { class: 'sr' }, p.name)];

  // ---------- cards ----------
  const done = t => state.columns.find(c => c.id === t.columnId)?.isDone;
  function card(t) {
    const who = state.people.find(p => p.id === t.assigneeId), late = !done(t) && isLate(t.dueDate);
    const li = h('li', { class: 'card', 'data-id': t.id, draggable: state.can.edit ? 'true' : null },
      h('span', { class: 'mono' }, `${state.key}-${t.num}`),
      h('a', { href: `${base}?task=${t.num}`, draggable: 'false' }, t.title),
      h('div', { class: 'meta' },
        ['high', 'urgent'].includes(t.priority) && h('span', { class: t.priority === 'urgent' ? 'tag top' : 'tag' }, icon('priority'), t.priority === 'urgent' ? 'Urgent' : 'High'),
        t.dueDate && h('span', { class: late ? 'chip strong' : 'chip' }, icon('date'), late ? `Overdue, ${showDate(t.dueDate)}` : `Due ${showDate(t.dueDate)}`),
        t.pr && h('span', { class: 'chip' }, icon('pull'), `Pull request ${t.pr.number} ${t.pr.state}`),
        t.comments > 0 && h('span', { class: 'chip' }, icon('comment'), `${t.comments} ${t.comments === 1 ? 'comment' : 'comments'}`),
        who && h('span', { class: 'mono who tile', title: who.name }, h('span', { 'aria-hidden': 'true' }, initials(who.name)), h('span', { class: 'sr' }, `Assigned to ${who.name}`))));
    if (state.can.edit) {
      li.addEventListener('dragstart', e => { dragging = t.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `${state.key}-${t.num}`); requestAnimationFrame(() => li.classList.add('lifted')); });
      li.addEventListener('dragend', () => { dragging = null; li.classList.remove('lifted'); clearMarks(); if (stale) refresh(); });
    }
    return li;
  }
  const clearMarks = () => board.querySelectorAll('.before, .end').forEach(x => x.classList.remove('before', 'end'));
  const slot = (list, y) => [...list.children].find(li => li.dataset.id !== dragging && y < li.getBoundingClientRect().top + li.offsetHeight / 2);

  /** What an empty column is for, so a new board explains itself. */
  function hint(c, i) {
    if (!state.can.edit) return 'Nothing here yet.';
    if (c.isDone) return 'Finished tasks collect here.';
    if (i === 0) return state.tasks.length ? 'Nothing waiting.' : 'Write your first task below, then press Enter.';
    return i === 1 ? 'Drag a task here when someone starts it.' : 'Drag a task here when it is ready to be checked.';
  }
  function shell(c, i) {
    const count = h('span', { class: 'mono count' }), list = h('ul', { class: 'cards', 'aria-label': c.name }), none = h('p', { class: 'none' });
    const col = h('section', { class: 'col', role: 'listitem' }, h('h2', {}, h('span', { class: 'mark', 'data-step': c.isDone ? 3 : Math.min(i, 2) }), c.name, ' ', count,
      state.can.edit && h('button', { type: 'button', class: 'new', 'aria-label': `Add a task to ${c.name}`, onclick: () => col.querySelector('.add input').focus() }, icon('plus'))), list, none);
    if (state.can.edit) {
      col.addEventListener('dragover', e => { if (!dragging) return; e.preventDefault(); clearMarks(); const s = slot(list, e.clientY); (s ?? list).classList.add(s ? 'before' : 'end'); });
      col.addEventListener('dragleave', e => { if (!col.contains(e.relatedTarget)) clearMarks(); });
      col.addEventListener('drop', e => { if (!dragging) return; e.preventDefault(); move(dragging, c.id, slot(list, e.clientY)?.dataset.id ?? null); });
      const title = input('title', { 'aria-label': `New task in ${c.name}`, placeholder: 'Add a task', maxlength: 200 });
      col.append(h('form', { class: 'add', onsubmit: async e => {
        e.preventDefault(); if (!title.value.trim() || title.readOnly) return; title.readOnly = true;
        try { await api('POST', P + '/tasks', { title: title.value, columnId: c.id }); title.value = ''; await refresh(); } catch (x) { say(x.message); }
        title.readOnly = false; title.focus();
      } }, title));
    }
    return { col, list, count, none };
  }
  function draw() {
    const focused = document.activeElement?.closest?.('.card')?.dataset.id;
    for (const [i, c] of state.columns.entries()) {
      if (!shells.has(c.id)) { shells.set(c.id, shell(c, i)); board.append(shells.get(c.id).col); }
      const s = shells.get(c.id), tasks = state.tasks.filter(t => t.columnId === c.id);
      s.count.textContent = tasks.length; s.list.replaceChildren(...tasks.map(card));
      s.none.hidden = tasks.length > 0; s.none.textContent = hint(c, i);
    }
    const open = state.tasks.filter(t => !done(t)), late = open.filter(t => isLate(t.dueDate)).length;
    sum.textContent = state.tasks.length ? [`${open.length} open`, late && `${late} overdue`, `${state.tasks.length - open.length} done`].filter(Boolean).join(', ') : 'No tasks yet';
    bar.hidden = !state.tasks.length; bar.max = state.tasks.length || 1; bar.value = state.tasks.length - open.length;
    team.replaceChildren(...state.people.slice(0, 8).map(p => h('li', { class: 'mono tile', title: p.name }, tile(p))), ...(state.people.length > 8 ? [h('li', { class: 'mono tile' }, `+${state.people.length - 8}`)] : []));
    if (focused) board.querySelector(`[data-id="${focused}"] a`)?.focus({ preventScroll: true });
  }
  async function refresh() {
    if (dragging) { stale = true; return; }
    stale = false;
    try { const next = await api('GET', P); if (!gone && !dragging) { state = next; draw(); } else stale = true; }
    catch (e) { if (gone) return; if ([401, 404].includes(e.status)) { say(e.message); go('/w'); } else say(e.message); }
  }
  async function move(id, columnId, beforeId) {
    const t = state.tasks.find(x => x.id === id), to = state.columns.find(c => c.id === columnId), changed = t.columnId !== columnId;
    const rest = state.tasks.filter(x => x.id !== id), at = beforeId ? rest.findIndex(x => x.id === beforeId) : rest.length;
    rest.splice(at, 0, { ...t, columnId }); state = { ...state, tasks: rest }; dragging = null; draw();   // show it at once, then save
    try { await api('POST', `/tasks/${id}/move`, { columnId, beforeId }); if (changed) say(`${state.key}-${t.num} moved to ${to.name}.`); }
    catch (e) { say(e.message); }
    refresh();
  }

  // ---------- one task ----------
  async function openTask(num) {
    const t = state.tasks.find(x => x.num === num);
    if (!t) { say(`${state.key}-${num} is not on this board.`); return go(base, { replace: true }); }
    const mine = sheet = { num, id: t.id };
    let data; try { data = await api('GET', `/tasks/${t.id}`); } catch (e) { say(e.message); sheet = null; return go(base, { replace: true }); }
    if (sheet !== mine || gone) return;
    const edit = state.can.edit, controls = {}, saving = new Set();
    const save = (key, read = c => c.value) => async e => {
      const c = e.target; saving.add(key);
      try { data.task = await api('PATCH', `/tasks/${t.id}`, { [key]: read(c) }); say('Saved.'); } catch (x) { say(x.message); c.value = data.task[key] ?? ''; }
      saving.delete(key);
    };
    const people = () => [['', 'Nobody'], ...state.people.map(p => [p.id, p.name])];
    controls.title = h('textarea', { name: 'title', rows: 1, value: data.task.title, maxlength: 200, class: 'title', 'aria-label': 'Title', readonly: !edit, onchange: save('title', c => (c.value = c.value.replace(/\s+/g, ' ').trim())), onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); } } });
    controls.columnId = select('status', state.columns.map(c => [c.id, c.name]), data.task.columnId, { disabled: !edit, onchange: async e => {
      const c = e.target, columnId = c.value, name = c.selectedOptions[0].text; saving.add('columnId');
      try { await api('POST', `/tasks/${t.id}/move`, { columnId }); data.task.columnId = columnId; say(`Moved to ${name}.`); } catch (x) { say(x.message); c.value = data.task.columnId; }
      saving.delete('columnId');
    } });
    controls.assigneeId = select('assignee', people(), data.task.assigneeId, { disabled: !edit, onchange: save('assigneeId', c => c.value || null) });
    controls.priority = select('priority', PRIORITIES, data.task.priority, { disabled: !edit, onchange: save('priority') });
    controls.dueDate = input('due', { type: 'date', value: data.task.dueDate ?? '', disabled: !edit, onchange: save('dueDate', c => c.value || null) });
    controls.description = h('textarea', { name: 'description', rows: 5, maxlength: 20000, readonly: !edit, value: data.task.description, placeholder: edit ? 'What needs doing, and how you will know it is done' : 'No description', onchange: save('description') });

    const comments = h('ul', { class: 'comments' }), past = h('ul', { class: 'list history' }), code = h('div', { class: 'code' });
    const KIND = { pr: 'Pull request', branch: 'Branch', commit: 'Commit' }, branchName = title => `${state.key}-${num}-${title.normalize('NFD').toLowerCase().replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '')}`.replace(/-$/, '').toLowerCase();
    const linkRow = l => h('li', {}, h('div', { class: 'grow' }, l.url ? h('a', { href: l.url, target: '_blank', rel: 'noreferrer' }, l.title) : l.title,
      h('div', { class: 'quiet mono' }, [KIND[l.kind], l.kind === 'pr' && l.ref, l.kind === 'commit' && l.ref.slice(0, 7), l.author && `by ${l.author}`].filter(Boolean).join(' '))), l.state && h('span', { class: 'tag' }, l.state[0].toUpperCase() + l.state.slice(1)));
    const drawCode = () => {
      code.hidden = !state.github && !data.links.length;
      code.replaceChildren(h('h2', {}, 'Code'), data.links.length ? h('ul', { class: 'list' }, data.links.map(linkRow)) : h('p', { class: 'quiet' }, `Nothing linked yet. Use ${state.key}-${num} in a branch, commit or pull request.`),
        ...(state.github && edit && !data.links.length ? [copyable('Branch name', branchName(data.task.title))] : []));
    };
    const writer = state.can.comment && form({ action: 'Add comment', quiet: true, onsave: async f => { await api('POST', `/tasks/${t.id}/comments`, { body: f.body.value }); f.body.value = ''; await mine.reload(); } }, field('Comment', h('textarea', { name: 'body', rows: 3, maxlength: 5000 })));
    const comment = c => {
      const li = h('li', {}), body = h('p', { class: 'body' }, c.body);
      const read = () => li.replaceChildren(badge(c.author), h('div', { class: 'by' }, h('strong', {}, c.author), when(c.at), c.edited && h('span', { class: 'quiet' }, 'edited'),
        c.mine && state.can.comment && h('button', { type: 'button', class: 'link', onclick: write }, 'Edit'),
        c.canDelete && sure('Delete', async () => { await api('DELETE', `/comments/${c.id}`); await mine.reload(); }, 'link')), body);
      const write = () => { const box = h('textarea', { rows: 3, maxlength: 5000, value: c.body, 'aria-label': 'Edit comment' });
        li.dataset.editing = '1';
        li.replaceChildren(form({ action: 'Save comment', quiet: true, onsave: async () => { await api('PATCH', `/comments/${c.id}`, { body: box.value }); delete li.dataset.editing; await mine.reload(); } }, box), h('button', { type: 'button', class: 'link', onclick: () => { delete li.dataset.editing; read(); } }, 'Cancel')); box.focus(); };
      read(); return li;
    };
    const fill = () => {
      if (!comments.querySelector('[data-editing]')) comments.replaceChildren(...(data.comments.length ? data.comments.map(comment) : [h('li', { class: 'quiet' }, 'No comments yet.')]));
      if (!code.contains(document.activeElement)) drawCode();
      past.replaceChildren(...data.activity.map(a => sentence(a, base, true)));
    };
    let asked = 0;
    mine.reload = async () => {
      const ask = ++asked;
      try {
        const fresh = await api('GET', `/tasks/${t.id}`); if (sheet !== mine || ask !== asked) return;   // a newer answer is on its way
        data = fresh;
        for (const [k, c] of Object.entries(controls)) if (!saving.has(k) && (document.activeElement !== c || c.tagName === 'SELECT')) {
          if (k === 'assigneeId') c.replaceChildren(...people().map(([v, n]) => h('option', { value: v }, n)));
          c.value = data.task[k] ?? '';
        }
        fill();
      } catch (e) { if (sheet !== mine) return; say(e.status === 404 ? 'That task was deleted.' : e.message); if (e.status === 404) go(base, { replace: true }); }
    };
    fill();
    const close = () => go(base);
    mine.el = h('dialog', { class: 'sheet', 'aria-label': `${state.key}-${num}`, oncancel: e => { e.preventDefault(); close(); }, onclick: e => { if (e.target === mine.el) close(); } },
      h('div', { class: 'inner' },
        h('div', { class: 'bar' }, h('span', { class: 'mono' }, `${state.key}-${num}`), h('button', { type: 'button', class: 'link', onclick: close }, 'Close')),
        controls.title,
        h('div', { class: 'facts' }, field('Status', controls.columnId), field('Assignee', controls.assigneeId), field('Priority', controls.priority), field('Due date', controls.dueDate)),
        field('Description', controls.description),
        code,
        h('h2', {}, 'Comments'), comments, writer,
        h('h2', {}, 'History'), past,
        data.canDelete && h('div', { class: 'end-row' }, sure('Delete task', async () => { await api('DELETE', `/tasks/${t.id}`); say(`${state.key}-${num} deleted.`); go(base, { replace: true }); await refresh(); }))));
    document.body.append(mine.el); mine.el.append(status); mine.el.showModal();   // messages must sit inside the dialog to be seen and read out
  }
  function closeTask() {
    if (!sheet) return;
    const { el, id } = sheet; sheet = null; document.body.append(status); el?.close(); el?.remove();
    board.querySelector(`[data-id="${id}"] a`)?.focus({ preventScroll: true });
  }

  // ---------- live updates ----------
  // A browser allows about six open connections to one site, shared by all its tabs. A hidden
  // board gives its connection up, then catches up when it is looked at again.
  let live = null, soon = 0;
  const catchUp = () => { refresh(); sheet?.reload?.(); };
  function listen() {
    if (gone || document.hidden || live) return;
    const mine = live = new EventSource(`/api/events?project=${project.id}`);
    mine.addEventListener('change', () => { clearTimeout(soon); soon = setTimeout(catchUp, 80); });
    mine.addEventListener('closed', () => { hush(); say('This project is no longer shared with you.'); go('/w'); });
    let dropped = false;
    mine.addEventListener('error', () => { dropped = true; });
    mine.addEventListener('open', () => { if (dropped) { dropped = false; catchUp(); } });
  }
  function hush() { live?.close(); live = null; clearTimeout(soon); }
  const seen = () => { if (document.hidden) hush(); else { listen(); catchUp(); } };
  document.addEventListener('visibilitychange', seen);
  listen();

  draw();
  return {
    cls: 'wide', el: [h('div', { class: 'overview' }, sum, bar, team), board],
    actions: h('div', { class: 'actions' }, ws.can.manage && h('a', { class: 'btn plain', href: `/w/${ws.id}/people` }, 'Invite people'),
      state.can.edit && h('button', { type: 'button', class: 'btn', onclick: () => { const box = board.querySelector('.add input'); box.scrollIntoView({ block: 'center', inline: 'nearest' }); box.focus(); } }, icon('plus'), 'Add task')),
    update(query) {
      const num = Number(query.get('task')) || null;
      if (sheet && sheet.num !== num) closeTask();
      if (num && !sheet) openTask(num);
    },
    destroy() { gone = true; hush(); document.removeEventListener('visibilitychange', seen); closeTask(); }
  };
}
