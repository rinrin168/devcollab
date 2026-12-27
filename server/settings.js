// Settings come from environment variables, or from a .env file next to package.json.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Checks the public address, since every invite and reset link is built from it. */
export function publicAddress(value) {
  if (!value) return undefined;
  const u = URL.parse(value);
  if (!u || !/^https?:$/.test(u.protocol) || u.pathname !== '/' || u.search) throw new Error('PUBLIC_URL must be only the address, like https://devcollab.example.com');
  if (u.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(u.hostname)) throw new Error('PUBLIC_URL must start with https://, so passwords are never sent unencrypted.');
  return u.origin;
}

export function settings() {
  const file = join(ROOT, '.env');
  if (existsSync(file)) process.loadEnvFile(file);
  const env = process.env;
  return {
    port: Number(env.PORT) || 4321, host: env.HOST || '127.0.0.1',
    dbFile: env.DB_FILE || join(ROOT, 'data', 'devcollab.db'),
    publicUrl: publicAddress(env.PUBLIC_URL), proxied: Number(env.TRUST_PROXY) || 0
  };
}
