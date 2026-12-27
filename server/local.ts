import { DatabaseSync } from "node:sqlite";
import { readFileSync, mkdirSync, readdirSync } from "node:fs";
import { dirname } from "node:path";
import type { Database, Statement, Value } from "./db.ts";
export function localDatabase(path = ":memory:") {
  mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS migrations(name TEXT PRIMARY KEY)",
  );
  const dir = new URL("../drizzle/", import.meta.url);
  for (const file of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    if (!db.prepare("SELECT 1 FROM migrations WHERE name=?").get(file)) {
      db.exec("BEGIN IMMEDIATE");
      db.exec(readFileSync(new URL(file, dir), "utf8"));
      db.prepare("INSERT INTO migrations VALUES(?)").run(file);
      db.exec("COMMIT");
    }
  }
  const run = ([sql, ...args]: Statement) =>
    Number(db.prepare(sql).run(...args).changes);
  const adapter: Database = {
    first: async <T>(sql: string, ...args: Value[]) =>
      (db.prepare(sql).get(...args) as T) ?? null,
    all: async <T>(sql: string, ...args: Value[]) =>
      db.prepare(sql).all(...args) as T[],
    run: async (...stmt) => run(stmt),
    batch: async (stmts) => {
      db.exec("BEGIN IMMEDIATE");
      try {
        const result = stmts.map(run);
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return Object.assign(adapter, { close: () => db.close() });
}
