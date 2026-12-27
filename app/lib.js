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
export const initials = n => { const w = n.trim().split(/\s+/); return ((w[0]?.[0] ?? '') + (w.length > 1 ? w.at(-1)[0] : '')).toUpperCase(); };
