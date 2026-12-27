// Shares DevCollab from this computer through ngrok, for testing with other people.
// ngrok gives the account's own https address, and the server then accepts only that address.
import { spawn, exec } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { createApp } from './server.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Says what went wrong without repeating ngrok's own text, which can include the account key. */
export function explain(text) {
  const code = /ERR_NGROK_\d+/.exec(text)?.[0];
  if (['ERR_NGROK_4018', 'ERR_NGROK_105', 'ERR_NGROK_106', 'ERR_NGROK_107'].includes(code))
    return `ngrok does not have a working key for your account yet (${code}). The README explains how to add it.`;
  if (code === 'ERR_NGROK_334') return `Your ngrok address is already in use (${code}). Close the other window that is sharing, then try again.`;
  return code ? `ngrok could not start (${code}). See https://ngrok.com/docs/errors/${code.toLowerCase()}` : 'ngrok could not start. Check your internet connection, then try again.';
}

const portFree = port => new Promise(r => {
  const probe = createServer().once('error', () => r(false)).once('listening', () => probe.close(() => r(true)));
  probe.listen(port, '127.0.0.1');
});

/** Starts ngrok and waits for the address it gives. */
function startNgrok(command, args, port) {
  const child = spawn(command, [...args, 'http', `127.0.0.1:${port}`, '--inspect=false', '--log=stdout', '--log-format=json'], { stdio: ['ignore', 'pipe', 'pipe'] });
  const address = new Promise((resolve, reject) => {
    let rest = '', trouble = '';
    const read = chunk => {
      const lines = (rest + chunk).split('\n'); rest = lines.pop();
      for (const line of lines) {
        let o; try { o = JSON.parse(line); } catch { trouble += line; continue; }
        if (o.msg === 'started tunnel' && /^https:\/\//.test(o.url)) resolve(new URL(o.url).origin);
        if (/^(eror|crit)$/.test(o.lvl)) trouble += ` ${o.err ?? ''}`;
      }
    };
    child.stdout.setEncoding('utf8').on('data', read);
    child.stderr.setEncoding('utf8').on('data', c => { trouble += c; });
    child.on('error', e => reject(new Error(e.code === 'ENOENT' ? 'ngrok is not installed. The README explains how to add it.' : 'ngrok could not be started.')));
    child.on('close', () => reject(new Error(explain(trouble))));
    setTimeout(() => reject(new Error(explain(trouble))), 30000).unref();
  });
  return { child, address };
}

export async function share({ port = 4321, dbFile, command = 'ngrok', args = [], get = fetch, tries = 15 }) {
  if (!await portFree(port)) throw new Error('DevCollab is already running. Close its other window first, then open this file again.');
  const { child, address } = startNgrok(command, args, port);
  let app;
  const stop = async () => { child.kill(); if (app?.listening) await app.stop(); };
  try {
    const url = await address;
    app = createApp({ dbFile, publicUrl: url, proxied: true });
    await new Promise((ok, no) => app.once('error', no).listen(port, '127.0.0.1', ok));
    // Ask for a page through the public address, to be sure visitors will reach this app
    for (let i = 0; ; i++) {
      const reached = await get(`${url}/api/me`, { headers: { 'ngrok-skip-browser-warning': '1' }, signal: AbortSignal.timeout(5000) })
        .then(async r => r.status === 401 && (await r.json()).error === 'Log in to continue.', () => false);
      if (reached) break;
      if (i + 1 >= tries) throw new Error('ngrok started, but DevCollab cannot be reached through it. Try again in a minute.');
      await sleep(1000);
    }
    return { url, child, stop };
  } catch (e) { await stop(); throw e; }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log('Starting DevCollab and asking ngrok for your address...');
  try {
    const { url, child, stop } = await share({ port: Number(process.env.PORT) || 4321, dbFile: process.env.DB_FILE || join(ROOT, 'data', 'devcollab.db') });
    console.log(`\nDevCollab is shared at ${url}\n`);
    console.log('Use that address yourself too, so the invite links you copy work for everyone.');
    console.log('Anyone who has it can create an account, but nobody sees your workspace without an invite.');
    console.log('Keep this window open. Close it, or press Ctrl+C, to stop sharing.');
    if (process.platform === 'win32') exec(`start "" "${url}"`);
    let ending = false;
    const end = async () => { if (!ending) { ending = true; await stop(); process.exit(0); } };
    for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGBREAK']) process.on(s, end);
    child.on('close', async () => { if (ending) return; ending = true; console.log('\nngrok stopped, so DevCollab is no longer shared.'); await stop(); process.exit(1); });
  } catch (e) { console.log(`\n${e.message}`); process.exit(1); }
}
