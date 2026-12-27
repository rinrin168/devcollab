import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { exec } from 'node:child_process';
import { openDb } from './db.js';
import { createApi, HttpError } from './api.js';
import { mailFromEnv } from './mail.js';
import { settings } from './settings.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const COOKIE = 'devcollab_session';

export function createApp({ dbFile, publicUrl, perAddress, proxied = 0, mail = null } = {}) {
  const db = openDb(dbFile), streams = new Set();
  const secure = !!publicUrl?.startsWith('https:');
  const api = createApi(db, {
    perAddress, mail,
    // Tell everyone looking at this project to fetch it again. Access is checked again here,
    // so someone who has just been removed hears nothing more.
    notify(pid) {
      for (const s of streams) if (s.pid === pid) {
        const { user } = api.userFor(s.token);
        if (user && api.mayOpen(user, pid)) s.res.write('event: change\ndata: {}\n\n');
        else { s.res.write('event: closed\ndata: {}\n\n'); s.res.end(); }
      }
    }
  });

  const hostOk = host => publicUrl ? host === new URL(publicUrl).host : /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host ?? '');
  // Behind ngrok or a host every connection comes from a proxy. Each one adds the address it saw to the end,
  // so count back from there. Anything further left could be made up by the visitor.
  const visitor = req => (proxied && req.headers['x-forwarded-for']?.split(',').at(-proxied)?.trim()) || req.socket.remoteAddress;
  const cookie = req => /(?:^|;\s*)devcollab_session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const sessionCookie = t => `${COOKIE}=${t ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${t ? 30 * 86400 : 0}${secure ? '; Secure' : ''}`;

  async function readRaw(req, max) {
    let size = 0; const parts = [];
    for await (const c of req) { size += c.length; if (size > max) throw new HttpError(413, 'That is too much to save at once.'); parts.push(c); }
    return Buffer.concat(parts);
  }
  async function readBody(req) {
    const raw = await readRaw(req, 100_000);
    if (!raw.length) return {};
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
    try { return JSON.parse(raw.toString('utf8')); } catch { throw new HttpError(400, 'That request could not be read.'); }
  }

  async function file(res, path, headers = {}) {
    try {
      const body = await readFile(join(ROOT, path));
      res.writeHead(200, { 'Content-Type': TYPES[extname(path)], 'Cache-Control': 'no-cache', ...headers });
      res.end(body);
    } catch { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found'); }
  }

  const server = createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    try {
      const url = new URL(req.url, 'http://x'), path = url.pathname;
      // Hosts ask this to see whether the app is alive, often without using the public name
      if (path === '/healthz') { db.get('SELECT 1'); res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end('ok'); }
      if (!hostOk(req.headers.host)) throw new HttpError(421, 'Unknown host.');

      if (path === '/api/events' && req.method === 'GET') {
        const token = cookie(req), { user } = api.userFor(token), pid = url.searchParams.get('project');
        if (!user || !api.mayOpen(user, pid)) throw new HttpError(404, 'Not found.');
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', 'X-Accel-Buffering': 'no' });
        res.write('retry: 3000\n\n');
        const s = { res, pid, token }, beat = setInterval(() => res.write(': still here\n\n'), 25000);
        streams.add(s);
        res.on('close', () => { clearInterval(beat); streams.delete(s); });
        return;
      }
      const hooked = /^\/api\/hooks\/github\/([\w-]+)$/.exec(path);
      if (hooked && req.method === 'POST') {
        const hook = api.hook(hooked[1]);
        if (!hook) throw new HttpError(404, 'Not found.');   // checked before reading, so strangers cannot send large messages
        api.github({ hook, headers: req.headers, raw: await readRaw(req, 5_000_000) });
        res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end('{}');
      }
      if (path.startsWith('/api/')) {
        // Browsers always send Origin on writes, so a page on another site cannot act as the user
        if (req.method !== 'GET' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new HttpError(403, 'Request refused.');
        const out = await api.handle({ method: req.method, path, query: url.searchParams, token: cookie(req), ip: visitor(req), origin: publicUrl ? new URL(publicUrl).origin : `http://${req.headers.host}`,
          body: req.method === 'GET' ? {} : await readBody(req) });
        const headers = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
        if ('session' in out) headers['Set-Cookie'] = sessionCookie(out.session);
        res.writeHead(out.status ?? 200, headers);
        return res.end(JSON.stringify(out.json));
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Not allowed.');

      // Only these paths reach the disk. The database and server code are never served.
      if (path === '/') return file(res, 'index.html');
      if (/^\/(assets|app)\/[\w-]+\.(svg|jpg|css|js)$/.test(path)) return file(res, path.slice(1));
      if (/^\/(signup|login|forgot|reset|account|w|invite)(\/[\w-]+)*\/?$/.test(path)) return file(res, 'app/index.html', { 'Content-Security-Policy': APP_CSP });
      res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
    } catch (e) {
      const known = e instanceof HttpError;
      if (!known) console.error(e);
      if (res.headersSent) return res.end();
      if (!req.complete) { res.setHeader('Connection', 'close'); req.resume(); }   // never reuse a half-read connection
      res.writeHead(known ? e.status : 500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ error: known ? e.message : 'Something went wrong on our side. Try again.' }));
    }
  });
  server.on('close', () => db.close());
  server.stop = () => { for (const s of streams) s.res.end(); server.closeAllConnections(); return new Promise(r => server.close(r)); };
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let set, mail;
  try { set = settings(); mail = mailFromEnv(); } catch (e) { console.log(e.message); process.exit(1); }
  const { port, host, dbFile, publicUrl, proxied } = set, url = publicUrl ?? `http://localhost:${port}/`;
  const show = () => { if (process.argv.includes('--open') && process.platform === 'win32') exec(`start "" ${url}`); };
  const server = createApp({ dbFile, publicUrl, proxied, mail });
  for (const s of ['SIGINT', 'SIGTERM']) process.once(s, () => server.stop().then(() => process.exit(0)));
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Something is already running at ${url}`); show(); setTimeout(() => process.exit(1), 500);
  });
  server.listen(port, host, () => { console.log(`DevCollab is running at ${url}\nKeep this window open while you use it. Press Ctrl+C to stop.`); show(); });
}
