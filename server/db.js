import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA = `
CREATE TABLE users (
  id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL, password TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
);
CREATE TABLE workspaces (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE members (
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('owner','admin','lead','member','guest')),
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, user_id)
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL, key TEXT NOT NULL, next_num INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL,
  UNIQUE (workspace_id, key)
);
-- Which projects a member or guest may open. Owners, admins and leads see every project.
CREATE TABLE project_access (
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  can_comment INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (project_id, user_id)
);
CREATE TABLE columns (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  name TEXT NOT NULL, position INTEGER NOT NULL, is_done INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE tasks (
  id TEXT PRIMARY KEY, project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  num INTEGER NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
  column_id TEXT NOT NULL REFERENCES columns(id), position INTEGER NOT NULL,
  assignee_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  priority TEXT NOT NULL DEFAULT 'normal' CHECK (priority IN ('low','normal','high','urgent')),
  due_date TEXT, created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
  UNIQUE (project_id, num)
);
CREATE INDEX tasks_by_column ON tasks (column_id, position);
CREATE TABLE comments (
  id TEXT PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL, body TEXT NOT NULL,
  created_at INTEGER NOT NULL, edited_at INTEGER
);
CREATE INDEX comments_by_task ON comments (task_id, created_at);
CREATE TABLE activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL, data TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX activity_by_project ON activity (project_id, id);
CREATE INDEX activity_by_task ON activity (task_id, id);
CREATE TABLE invites (
  id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  email TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','lead','member','guest')),
  project_ids TEXT NOT NULL DEFAULT '[]', can_comment INTEGER NOT NULL DEFAULT 0,
  token_hash TEXT NOT NULL UNIQUE, invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, accepted_at INTEGER, revoked_at INTEGER
);
`;

/** Changes to databases made by earlier versions. Add to the end, never edit one that has shipped. */
const LATER = [
  `CREATE TABLE resets (
    token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
  );`,
  `CREATE TABLE github (
    project_id TEXT PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE, hook TEXT NOT NULL UNIQUE, secret TEXT NOT NULL,
    move_on_merge INTEGER NOT NULL DEFAULT 1, repo TEXT, last_at INTEGER
  );
  CREATE TABLE links (
    id INTEGER PRIMARY KEY, task_id TEXT NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('branch','commit','pr')), repo TEXT NOT NULL, ref TEXT NOT NULL,
    title TEXT NOT NULL, url TEXT, state TEXT, author TEXT, at INTEGER NOT NULL,
    UNIQUE (task_id, kind, repo, ref)
  );`
];

export function openDb(file) {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const raw = new DatabaseSync(file);
  raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 3000;');
  const { user_version: at } = raw.prepare('PRAGMA user_version').get();
  [SCHEMA, ...LATER].forEach((sql, i) => { if (i >= at) raw.exec(`BEGIN; ${sql} PRAGMA user_version = ${i + 1}; COMMIT;`); });

  const cache = new Map();
  const stmt = sql => cache.get(sql) ?? (cache.set(sql, raw.prepare(sql)), cache.get(sql));
  return {
    get: (sql, ...a) => stmt(sql).get(...a),
    all: (sql, ...a) => stmt(sql).all(...a),
    run: (sql, ...a) => stmt(sql).run(...a),
    /** Everything inside fn is saved together or not at all. fn must be synchronous. */
    tx(fn) {
      raw.exec('BEGIN IMMEDIATE');
      try { const out = fn(); raw.exec('COMMIT'); return out; }
      catch (e) { raw.exec('ROLLBACK'); throw e; }
    },
    close: () => raw.close()
  };
}
