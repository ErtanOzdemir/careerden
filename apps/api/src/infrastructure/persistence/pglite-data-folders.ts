import { mkdir, stat } from "node:fs/promises";
import { join } from "node:path";

// The folders initdb creates in a PostgreSQL data folder. Most of them stay empty while the
// database is closed, and tools that remove empty folders, such as disk cleaners or some sync
// clients, delete them. PostgreSQL then refuses to start ("could not open directory
// \"pg_notify\""), which PGlite reports only as "PGlite failed to initialize properly", although
// no data was lost. Parents come before their children.
const postgresDataFolders = [
  "base",
  "global",
  "pg_commit_ts",
  "pg_dynshmem",
  "pg_logical",
  "pg_logical/mappings",
  "pg_logical/snapshots",
  "pg_multixact",
  "pg_multixact/members",
  "pg_multixact/offsets",
  "pg_notify",
  "pg_replslot",
  "pg_serial",
  "pg_snapshots",
  "pg_stat",
  "pg_stat_tmp",
  "pg_subtrans",
  "pg_tblspc",
  "pg_twophase",
  "pg_wal",
  "pg_wal/archive_status",
  "pg_wal/summaries",
  "pg_xact",
] as const;

// Recreates the standard folders missing from an existing PGlite data folder and returns the
// ones it created. A folder without PG_VERSION is left alone: it is either absent, so PGlite
// creates a new database, or not a database at all.
export async function restoreMissingPgliteFolders(pgliteDir: string): Promise<string[]> {
  if (!(await exists(join(pgliteDir, "PG_VERSION")))) return [];

  const created: string[] = [];
  for (const folder of postgresDataFolders) {
    const path = join(pgliteDir, folder);
    if (await exists(path)) continue;
    await mkdir(path);
    created.push(folder);
  }
  return created;
}

async function exists(path: string): Promise<boolean> {
  return stat(path).then(
    () => true,
    () => false,
  );
}
