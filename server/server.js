import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { exec } from 'node:child_process';
import { openDb } from './db.js';
import { createApi, HttpError } from './api.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' };
const APP_CSP = "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";
const COOKIE = 'devcollab_session';

export function createApp({ dbFile, publicUrl, perAddress, proxied = false } = {}) {
  const db = openDb(dbFile), streams = new Set();
  const secure = !!publicUrl?.startsWith('https:');
  const api = createApi(db, {
    perAddress,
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
  // Behind ngrok every connection comes from this computer. ngrok adds the visitor's own address last.
  const visitor = req => (proxied && req.headers['x-forwarded-for']?.split(',').at(-1).trim()) || req.socket.remoteAddress;
  const cookie = req => /(?:^|;\s*)devcollab_session=([\w-]+)/.exec(req.headers.cookie ?? '')?.[1];
  const sessionCookie = t => `${COOKIE}=${t ?? ''}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${t ? 30 * 86400 : 0}${secure ? '; Secure' : ''}`;

  async function readBody(req) {
    let size = 0; const parts = [];
    for await (const c of req) { size += c.length; if (size > 100_000) throw new HttpError(413, 'That is too much to save at once.'); parts.push(c); }
    if (!size) return {};
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'Send JSON.');
    try { return JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new HttpError(400, 'That request could not be read.'); }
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
    try {
      if (!hostOk(req.headers.host)) throw new HttpError(421, 'Unknown host.');
      const url = new URL(req.url, 'http://x'), path = url.pathname;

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
      if (path.startsWith('/api/')) {
        // Browsers always send Origin on writes, so a page on another site cannot act as the user
        if (req.method !== 'GET' && req.headers.origin && URL.parse(req.headers.origin)?.host !== req.headers.host) throw new HttpError(403, 'Request refused.');
        const out = await api.handle({ method: req.method, path, query: url.searchParams, token: cookie(req), ip: visitor(req),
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
      if (/^\/(signup|login|w|invite)(\/[\w-]+)*\/?$/.test(path)) return file(res, 'app/index.html', { 'Content-Security-Policy': APP_CSP });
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
  const port = Number(process.env.PORT) || 4321, url = `http://localhost:${port}/`;
  const show = () => { if (process.argv.includes('--open') && process.platform === 'win32') exec(`start "" ${url}`); };
  const server = createApp({ dbFile: process.env.DB_FILE || join(ROOT, 'data', 'devcollab.db'), publicUrl: process.env.PUBLIC_URL });
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Something is already running at ${url}`); show(); setTimeout(() => process.exit(1), 500);
  });
  server.listen(port, process.env.HOST || '127.0.0.1', () => { console.log(`DevCollab is running at ${url}\nKeep this window open while you use it. Press Ctrl+C to stop.`); show(); });
}
