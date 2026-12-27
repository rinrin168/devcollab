/** Builds elements. Text always goes in as text, so nothing a person types can run as code. */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  el.append(...kids.flat(Infinity).filter(x => x !== null && x !== undefined && x !== false));
  if (tag === 'select' && props?.value !== undefined) el.value = props.value ?? '';   // options exist only now
  return el;
}

/** Line icons, drawn on a 16 by 16 grid. Decoration only: the words beside them carry the meaning. */
const ICONS = {
  projects: 'M2.5 2.5H7v11H2.5zM9.5 2.5h4V9h-4z', people: 'M6 7.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4M11 3a2.3 2.3 0 0 1 0 4.4M12.2 9.8c1.5.6 2.3 1.9 2.3 3.7',
  settings: 'M2 5h6.2M11.8 5H14M2 11h2.2M7.8 11H14M10 3.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6zM6 9.2a1.8 1.8 0 1 0 0 3.6 1.8 1.8 0 0 0 0-3.6z', history: 'M8 14A6 6 0 1 0 8 2a6 6 0 0 0 0 12zM8 4.8V8l2.2 1.5',
  access: 'M3.5 7h9v6.5h-9zM5.5 7V5a2.5 2.5 0 0 1 5 0v2', plus: 'M8 3v10M3 8h10', date: 'M2.5 3.5h11v10h-11zM2.5 6.5h11M5.5 2v3M10.5 2v3', comment: 'M2.5 3h11v8H7l-3 2.5V11H2.5z', priority: 'M3.5 13v-3M8 13V7M12.5 13V3.5',
  pull: 'M4 5.5v5M4 5.5A1.75 1.75 0 1 0 4 2a1.75 1.75 0 0 0 0 3.5zM4 14a1.75 1.75 0 1 0 0-3.5A1.75 1.75 0 0 0 4 14zM12 14a1.75 1.75 0 1 0 0-3.5 1.75 1.75 0 0 0 0 3.5zM12 10.5v-4a2 2 0 0 0-2-2H7.8M9.5 2.5l-2 2 2 2'
};
export function icon(name) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('class', 'icon'); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]); svg.append(path); return svg;
}

export class ApiError extends Error { constructor(status, message) { super(message); this.status = status; } }
export async function api(method, path, body) {
  let res;
  try {
    res = await fetch('/api' + path, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
  } catch { throw new ApiError(0, 'DevCollab cannot be reached. Check that it is still running, then try again.'); }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, json.error ?? 'Something went wrong. Try again.');
  return json;
}

let hush;
export function say(message) {
  const box = document.getElementById('status');
  box.textContent = message; box.classList.add('on');
  clearTimeout(hush); hush = setTimeout(() => box.classList.remove('on'), 5000);
}

let ids = 0;
export function field(label, control, hint) {
  const id = control.id ||= `f${++ids}`;
  const note = hint && h('p', { class: 'hint', id: `${id}h` }, hint);
  if (note) control.setAttribute('aria-describedby', note.id);
  return h('div', { class: 'field' }, h('label', { for: id }, label), control, note);
}
/** A form that disables itself while saving and shows the server's reason if it fails. */
export function form({ onsave, action, cls = '', quiet = false }, ...kids) {
  const err = h('p', { class: 'error', role: 'alert' });
  const button = h('button', { class: quiet ? 'btn plain' : 'btn', type: 'submit' }, action);
  const el = h('form', { class: cls, novalidate: true, onsubmit: async e => {
    e.preventDefault(); if (button.disabled) return;
    err.textContent = ''; button.disabled = true;
    try { await onsave(el); } catch (x) { err.textContent = x.message; } finally { button.disabled = false; }
  } }, ...kids, err, h('div', { class: 'row' }, button));
  return el;
}
export const input = (name, props = {}) => h('input', { name, type: 'text', autocomplete: 'off', ...props });
export const select = (name, options, value, props = {}) => h('select', { name, value: value ?? '', ...props }, options.map(([v, t]) => h('option', { value: v }, t)));

const rtf = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });
export function ago(ms) {
  const s = (ms - Date.now()) / 1000, a = Math.abs(s);
  if (a < 60) return 'just now';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 7 * 86400) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(ms).toLocaleDateString('en', { day: 'numeric', month: 'short', year: 'numeric' });
}
export const when = ms => h('time', { datetime: new Date(ms).toISOString(), title: new Date(ms).toLocaleString() }, ago(ms));
/** A due date is a calendar day where the reader is, not a moment in another time zone. */
const day = d => { const [y, m, n] = d.split('-').map(Number); return new Date(y, m - 1, n); };
export const showDate = d => day(d).toLocaleDateString('en', { day: 'numeric', month: 'short', ...(day(d).getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) });
export const isLate = d => { const t = new Date(); t.setHours(0, 0, 0, 0); return !!d && day(d) < t; };
/** Someone's initials in a small tile. The name is always written nearby, so it is hidden from screen readers. */
export const tile = (name, cls = '') => h('span', { class: `mono tile ${cls}`.trim(), 'aria-hidden': 'true' }, initials(name));
export const initials = n => { const w = n.trim().split(/\s+/); return ((w[0]?.[0] ?? '') + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };
