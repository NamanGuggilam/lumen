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
  {
    // Phase 2.75: subpages replace folders; Locked == pinned; Inbox + private Spaces.
    version: 2,
    up: (db) => {
      db.exec(`
        ALTER TABLE tabs ADD COLUMN parent_id TEXT;
        ALTER TABLE tabs ADD COLUMN collapsed INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE tabs ADD COLUMN custom_title TEXT;
        CREATE INDEX idx_tabs_parent ON tabs(parent_id, sort_order);
        ALTER TABLE spaces ADD COLUMN kind TEXT NOT NULL DEFAULT 'normal';
        ALTER TABLE spaces ADD COLUMN private INTEGER NOT NULL DEFAULT 0;
      `)
      foldersToSubpages(db)
    },
  },
  {
    // Phase 4: snooze (tabs.snoozed_until) + restore-under-old-parent (archived_tabs.parent_id).
    version: 3,
    up: (db) => {
      db.exec(`
        ALTER TABLE tabs ADD COLUMN snoozed_until INTEGER;
        ALTER TABLE archived_tabs ADD COLUMN parent_id TEXT;
      `)
    },
  },
  {
    // Phase 6: remembered per-site permission decisions (persistent Spaces only; Private never stores).
    version: 4,
    up: (db) => {
      db.exec(`
        CREATE TABLE site_permissions (
          origin TEXT NOT NULL,
          permission TEXT NOT NULL,
          decision TEXT NOT NULL CHECK (decision IN ('allow', 'deny')),
          updated_at INTEGER NOT NULL,
          PRIMARY KEY (origin, permission)
        );
      `)
    },
  },
  {
    // Phase 6: bookmarks (Chrome import). Folders are rows too, so the tree survives:
    // parent_id points at another row's id (NULL = top level). `source` marks imported rows ('chrome').
    version: 5,
    up: (db) => {
      db.exec(`
        CREATE TABLE bookmarks (
          id TEXT PRIMARY KEY,
          parent_id TEXT,
          kind TEXT NOT NULL CHECK (kind IN ('url', 'folder')),
          title TEXT NOT NULL DEFAULT '',
          url TEXT,
          sort_order INTEGER NOT NULL DEFAULT 0,
          added_at INTEGER NOT NULL DEFAULT 0,
          source TEXT NOT NULL DEFAULT 'user'
        );
        CREATE INDEX idx_bookmarks_parent ON bookmarks(parent_id, sort_order);
        CREATE INDEX idx_bookmarks_url ON bookmarks(url);
      `)
    },
  },
  {
    // Phase 6: download list (persistent partitions only; private Spaces stay in memory).
    version: 6,
    up: (db) => {
      db.exec(`
        CREATE TABLE downloads (
          id TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          filename TEXT NOT NULL,
          path TEXT NOT NULL,
          state TEXT NOT NULL,
          received_bytes INTEGER NOT NULL DEFAULT 0,
          total_bytes INTEGER NOT NULL DEFAULT 0,
          started_at INTEGER NOT NULL,
          partition TEXT NOT NULL
        );
        CREATE INDEX idx_downloads_started ON downloads(started_at DESC);
      `)
    },
  },
  {
    // Phase 7: profiles (Arc-style sessions). spaces.profile_id is NULL for private Spaces; the
    // data mapping for existing installs happens at startup (src/main/profiles/migrate.ts), not here.
    version: 7,
    up: (db) => {
      db.exec(`
        CREATE TABLE profiles (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          partition TEXT NOT NULL UNIQUE,
          color TEXT NOT NULL,
          created_at INTEGER NOT NULL
        );
        ALTER TABLE spaces ADD COLUMN profile_id TEXT;
      `)
    },
  },
  {
    // Phase 7: Chrome extensions installed per profile (files live in userData/extensions/<profile>/<id>/).
    version: 8,
    up: (db) => {
      db.exec(`
        CREATE TABLE extension_installs (
          profile_id TEXT NOT NULL,
          extension_id TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          pinned INTEGER NOT NULL DEFAULT 0,
          allow_private INTEGER NOT NULL DEFAULT 0,
          installed_at INTEGER NOT NULL,
          PRIMARY KEY (profile_id, extension_id)
        );
      `)
    },
  },
  {
    // Sigma-style sidebar: per-Space extension use. `spaces` is NULL ('all Spaces') or a JSON array of
    // Space ids; `pinned_space_ids` is a JSON array of Space ids whose header row shows the icon.
    version: 9,
    up: (db) => {
      db.exec(`
        ALTER TABLE extension_installs ADD COLUMN spaces TEXT;
        ALTER TABLE extension_installs ADD COLUMN pinned_space_ids TEXT NOT NULL DEFAULT '[]';
      `)
    },
  },
  {
    // Arc-style Favorites: one set per profile (shared by every Space using it). A favorite's tab is an ordinary
    // `tabs` row carrying `favorite_id` (kept out of the Tabs list). Also: no emoji anywhere, so Space icons that
    // are not `lucide:<name>` (older emoji values) are cleared; the rail then shows the colour circle.
    version: 10,
    up: (db) => {
      db.exec(`
        CREATE TABLE favorites (
          id TEXT PRIMARY KEY,
          profile_id TEXT NOT NULL,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          favicon_url TEXT,
          sort_order INTEGER NOT NULL
        );
        CREATE INDEX idx_favorites_profile ON favorites(profile_id, sort_order);
        ALTER TABLE tabs ADD COLUMN favorite_id TEXT;
        UPDATE spaces SET icon = NULL WHERE icon IS NOT NULL AND icon NOT LIKE 'lucide:%';
      `)
    },
  },
  {
    // Built-in passwords: one store for all profiles (like a system keychain). `password` is ciphertext from the
    // OS key store (Electron safeStorage); plaintext never touches disk. `login_never` = sites you said Never to.
    version: 11,
    up: (db) => {
      db.exec(`
        CREATE TABLE logins (
          id TEXT PRIMARY KEY,
          origin TEXT NOT NULL,
          username TEXT NOT NULL,
          password BLOB NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          last_used_at INTEGER,
          UNIQUE (origin, username)
        );
        CREATE INDEX idx_logins_origin ON logins(origin);
        CREATE TABLE login_never (origin TEXT PRIMARY KEY, created_at INTEGER NOT NULL);
      `)
    },
  },
  {
    // Page notes (right panel → Notes): one note per page (`key` = shared/notes.ts noteKey).
    version: 12,
    up: (db) => {
      db.exec(`
        CREATE TABLE page_notes (
          key TEXT PRIMARY KEY,
          url TEXT NOT NULL,
          title TEXT NOT NULL,
          text TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX idx_page_notes_updated ON page_notes(updated_at);
      `)
    },
  },  {
    // Smart folders: site rules as a JSON array (NULL = a plain folder).
    version: 13,
    up: (db) => {
      db.exec('ALTER TABLE folders ADD COLUMN rules TEXT')
    },
  },
  {
    // My notes: free-standing notes in the right panel's Notes (not tied to a page).
    version: 14,
    up: (db) => {
      db.exec(`
        CREATE TABLE notes (
          id TEXT PRIMARY KEY,
          text TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );
        CREATE INDEX idx_notes_updated ON notes(updated_at);
      `)
    },
  },
  {
    // Tab groups: a folder flagged as a temporary group (grp = 1), and a chip colour for groups and folders.
    version: 15,
    up: (db) => {
      db.exec('ALTER TABLE folders ADD COLUMN grp INTEGER NOT NULL DEFAULT 0')
      db.exec('ALTER TABLE folders ADD COLUMN color TEXT')
    },
  },
  {
    // The trail: every page you land on, and the step it came from (shared/trail.ts).
    version: 16,
    up: (db) => {
      db.exec(`CREATE TABLE trail (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        tab_id TEXT NOT NULL,
        space_id TEXT NOT NULL,
        url TEXT NOT NULL,
        title TEXT NOT NULL DEFAULT '',
        at INTEGER NOT NULL,
        from_id INTEGER,
        via TEXT NOT NULL
      )`)
      db.exec('CREATE INDEX trail_at ON trail (at)')
      db.exec('CREATE INDEX trail_tab ON trail (tab_id, id)')
    },
  },
]

interface P2Tab {
  id: string
  space_id: string
  folder_id: string | null
  title: string
  sort_order: number
}
interface P2Folder {
  id: string
  space_id: string
  name: string
  collapsed: number
  sort_order: number
}

/**
 * One-time data migration. Per Space the loose list is the loose tabs and the folders sharing one
 * ordering. Each folder becomes its first tab (by order) carrying the folder name as custom_title
 * (unless it equals the tab's title) with the remaining tabs as its children, in order. The new
 * parent takes the folder's slot; empty folders vanish; the top level is renumbered densely.
 * Finally every folder_id is NULLed and the folders table is emptied (the table stays).
 */
export function foldersToSubpages(db: Database): void {
  const spaces = db.prepare('SELECT id FROM spaces').all() as { id: string }[]
  const loose = db.prepare('SELECT id, space_id, folder_id, title, sort_order FROM tabs WHERE pinned = 0 AND folder_id IS NULL AND space_id = ?')
  const folders = db.prepare('SELECT * FROM folders WHERE space_id = ?')
  const members = db.prepare('SELECT id, space_id, folder_id, title, sort_order FROM tabs WHERE pinned = 0 AND folder_id = ? ORDER BY sort_order, created_at, id')
  const setTop = db.prepare('UPDATE tabs SET sort_order = ?, parent_id = NULL WHERE id = ?')
  const setChild = db.prepare('UPDATE tabs SET sort_order = ?, parent_id = ? WHERE id = ?')
  const setParentMeta = db.prepare('UPDATE tabs SET custom_title = ?, collapsed = ? WHERE id = ?')

  for (const { id: spaceId } of spaces) {
    type Item = { kind: 't'; id: string; order: number } | { kind: 'f'; f: P2Folder; order: number }
    const items: Item[] = [
      ...(loose.all(spaceId) as P2Tab[]).map((t): Item => ({ kind: 't', id: t.id, order: t.sort_order })),
      ...(folders.all(spaceId) as P2Folder[]).map((f): Item => ({ kind: 'f', f, order: f.sort_order })),
    ].sort((a, b) => a.order - b.order || (a.kind === 'f' ? -1 : 1) - (b.kind === 'f' ? -1 : 1))

    let next = 0
    for (const item of items) {
      if (item.kind === 't') {
        setTop.run(next++, item.id)
        continue
      }
      const tabs = members.all(item.f.id) as P2Tab[]
      const first = tabs[0]
      if (!first) continue // empty folder: dropped
      setTop.run(next++, first.id)
      const title = item.f.name === first.title ? null : item.f.name
      const kids = tabs.slice(1)
      setParentMeta.run(title, kids.length > 0 && item.f.collapsed === 1 ? 1 : 0, first.id)
      kids.forEach((k, i) => setChild.run(i, first.id, k.id))
    }
  }
  db.exec('UPDATE tabs SET folder_id = NULL; DELETE FROM folders;')
}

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
