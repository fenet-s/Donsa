import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Database from "better-sqlite3";
import { drizzle, type BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import { schema } from "./schema.js";

export type AppDatabase = BetterSQLite3Database<typeof schema>;

export interface DbHandle {
  db: AppDatabase;
  sqlite: Database.Database;
  close(): void;
}

export function createDbConnection(databaseUrl: string): DbHandle {
  if (databaseUrl !== ":memory:") {
    fs.mkdirSync(path.dirname(path.resolve(databaseUrl)), { recursive: true });
  }
  const sqlite = new Database(databaseUrl);
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");
  sqlite.pragma("busy_timeout = 5000");

  const db = drizzle(sqlite, { schema });
  runMigrations(sqlite);

  return {
    db,
    sqlite,
    close() {
      sqlite.close();
    },
  };
}

export function runMigrations(sqlite: Database.Database): void {
  const __dirname = path.dirname(fileURLToPath(import.meta.url));
  const distMigrations = path.resolve(__dirname, "migrations");
  const srcFallback = path.resolve(__dirname, "../../src/db/migrations");
  const migrationsDir = fs.existsSync(distMigrations) ? distMigrations : srcFallback;
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  const applied = new Set<string>(
    (sqlite.prepare("SELECT version FROM _schema_migrations").all() as Array<{ version: string }>).map(
      (r) => r.version
    )
  );

  for (const file of files) {
    if (applied.has(file)) continue;
    const sql = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const tx = sqlite.transaction(() => {
      sqlite.exec(sql);
      sqlite
        .prepare("INSERT INTO _schema_migrations (version, applied_at) VALUES (?, ?)")
        .run(file, new Date().toISOString());
    });
    tx();
  }
}
