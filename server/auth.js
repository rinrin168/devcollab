import { randomBytes, scrypt as _scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(_scrypt);
const COST = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

export const newToken = () => randomBytes(32).toString('base64url');
export const hashToken = t => createHash('sha256').update(String(t)).digest('hex');

export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await scrypt(password.normalize('NFKC'), salt, 32, COST)).toString('hex')}`;
}
const DUMMY = `${'00'.repeat(16)}:${'00'.repeat(32)}`;
/** Takes the same time whether or not the account exists. */
export async function checkPassword(password, stored) {
  const [salt, hash] = (stored ?? DUMMY).split(':').map(x => Buffer.from(x, 'hex'));
  const ok = timingSafeEqual(await scrypt(password.normalize('NFKC'), salt, 32, COST), hash);
  return ok && !!stored;
}

/** A one-time link for choosing a new password. Only its hash is kept. */
export const RESET = 3600000;
export function createReset(db, userId) {
  const token = newToken();
  db.run('DELETE FROM resets WHERE expires_at < ?', Date.now());
  db.run('INSERT INTO resets VALUES (?,?,?)', hashToken(token), userId, Date.now() + RESET);
  return token;
}

/** Counts failures per key inside a sliding window. */
export function limiter(max, windowMs) {
  const hits = new Map();
  const recent = k => (hits.get(k) ?? []).filter(t => t > Date.now() - windowMs);
  setInterval(() => { for (const k of hits.keys()) if (!recent(k).length) hits.delete(k); }, windowMs).unref();
  return {
    blocked: k => recent(k).length >= max,
    hit: k => hits.set(k, [...recent(k), Date.now()]),
    clear: k => hits.delete(k)
  };
}
