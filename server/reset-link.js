// Makes a password reset link by hand, for when email is not set up.
// npm run reset-link -- person@example.com
import { openDb } from './db.js';
import { createReset } from './auth.js';
import { settings } from './settings.js';

const { dbFile, publicUrl, port } = settings(), mail = (process.argv[2] ?? '').trim().toLowerCase();
const base = process.argv[3] ? new URL(process.argv[3]).origin : publicUrl ?? `http://localhost:${port}`;
if (!mail) { console.log('Add the email address: npm run reset-link -- person@example.com'); process.exit(1); }
const db = openDb(dbFile), user = db.get('SELECT id FROM users WHERE email = ?', mail);
if (user) console.log(`${base}/reset/${createReset(db, user.id)}\n\nIt works once, for 1 hour. Give it only to the person who owns ${mail}.`);
else { console.log(`There is no account for ${mail}.`); process.exitCode = 1; }
db.close();
