import type { Database } from 'better-sqlite3'

/**
 * Numbered migrations. Never edit an applied one: append a new entry.
 * Schema version is tracked in `PRAGMA user_version`.
 */
export interface Migration {
  version: number
  up: (db: Database) => void
}

export const MIGRATIONS: Migration[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(`
        CREATE TABLE spaces (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          color TEXT NOT NULL,
          icon TEXT,
          sort_order INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          partition TEXT NOT NULL
        );

        CREATE TABLE folders (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          name TEXT NOT NULL,
          collapsed INTEGER NOT NULL DEFAULT 0,
          sort_order INTEGER NOT NULL
        );
        CREATE INDEX idx_folders_space ON folders(space_id, sort_order);

        CREATE TABLE tabs (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          favicon_url TEXT,
          pinned INTEGER NOT NULL DEFAULT 0,
          pinned_url TEXT,
          sort_order INTEGER NOT NULL,
          created_at INTEGER NOT NULL,
          last_focused_at INTEGER NOT NULL,
          zoom REAL,
          nav_history TEXT
        );
        CREATE INDEX idx_tabs_container ON tabs(space_id, pinned, folder_id, sort_order);

        CREATE TABLE archived_tabs (
          id TEXT PRIMARY KEY,
          space_id TEXT NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          favicon_url TEXT,
          archived_at INTEGER NOT NULL,
          reason TEXT NOT NULL CHECK (reason IN ('auto', 'manual'))
        );
        CREATE INDEX idx_archived_at ON archived_tabs(archived_at);

        CREATE TABLE history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          url TEXT NOT NULL UNIQUE,
          title TEXT NOT NULL DEFAULT '',
          visit_count INTEGER NOT NULL DEFAULT 0,
          typed_count INTEGER NOT NULL DEFAULT 0,
          last_visit_at INTEGER NOT NULL DEFAULT 0,
          frecency INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_history_frecency ON history(frecency DESC);

        CREATE TABLE visits (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          history_id INTEGER NOT NULL REFERENCES history(id) ON DELETE CASCADE,
          visited_at INTEGER NOT NULL,
          typed INTEGER NOT NULL DEFAULT 0
        );
        CREATE INDEX idx_visits_history ON visits(history_id, visited_at DESC);

        CREATE VIRTUAL TABLE history_fts USING fts5(
          title, url, content='history', content_rowid='id'
        );
        CREATE TRIGGER history_ai AFTER INSERT ON history BEGIN
          INSERT INTO history_fts(rowid, title, url) VALUES (new.id, new.title, new.url);
        END;
        CREATE TRIGGER history_ad AFTER DELETE ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, title, url) VALUES ('delete', old.id, old.title, old.url);
        END;
        CREATE TRIGGER history_au AFTER UPDATE OF title, url ON history BEGIN
          INSERT INTO history_fts(history_fts, rowid, title, url) VALUES ('delete', old.id, old.title, old.url);
          INSERT INTO history_fts(rowid, title, url) VALUES (new.id, new.title, new.url);
        END;

        CREATE TABLE kv (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        );
      `)
    },
  },
]

export const LATEST_SCHEMA_VERSION = MIGRATIONS[MIGRATIONS.length - 1]!.version

/** Apply pending migrations, each in its own transaction. Returns the final version. */
export function runMigrations(db: Database, migrations: Migration[] = MIGRATIONS): number {
  let current = db.pragma('user_version', { simple: true }) as number
  for (const m of [...migrations].sort((a, b) => a.version - b.version)) {
    if (m.version <= current) continue
    db.transaction(() => {
      m.up(db)
      db.pragma(`user_version = ${m.version}`)
    })()
    current = m.version
  }
  return current
}
