import BetterSqlite3, { type Database } from 'better-sqlite3'
import { backupBeforeProfiles } from '../profiles/migrate'
import { runMigrations } from './migrations'
import { ArchivedRepo, BookmarksRepo, FoldersRepo, HistoryRepo, KvRepo, SpacesRepo, TabsRepo } from './repos'

export interface Db {
  raw: Database
  spaces: SpacesRepo
  folders: FoldersRepo
  tabs: TabsRepo
  archived: ArchivedRepo
  history: HistoryRepo
  bookmarks: BookmarksRepo
  kv: KvRepo
  close(): void
}

/** Open (and migrate) the database. No Electron imports: the caller passes the path. */
export function openDatabase(path: string | ':memory:'): Db {
  const raw = new BetterSqlite3(path)
  try {
    if (path !== ':memory:') raw.pragma('journal_mode = WAL')
    raw.pragma('foreign_keys = ON')
    raw.pragma('synchronous = NORMAL')
    backupBeforeProfiles(raw, path) // a copy of the pre-profiles database, before schema 7 touches it
    runMigrations(raw)
  } catch (e) {
    raw.close()
    throw e
  }
  const spaces = new SpacesRepo(raw)
  const folders = new FoldersRepo(raw)
  return {
    raw,
    spaces,
    folders,
    tabs: new TabsRepo(raw, spaces, folders),
    archived: new ArchivedRepo(raw),
    history: new HistoryRepo(raw),
    bookmarks: new BookmarksRepo(raw),
    kv: new KvRepo(raw),
    close: () => raw.close(),
  }
}
