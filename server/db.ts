import type { D1Database } from "@cloudflare/workers-types";
export type Value = string | number | null;
export type Statement = [string, ...Value[]];
export interface Database {
  first<T>(sql: string, ...args: Value[]): Promise<T | null>;
  all<T>(sql: string, ...args: Value[]): Promise<T[]>;
  run(sql: string, ...args: Value[]): Promise<number>;
  batch(stmts: Statement[]): Promise<number[]>;
}
export function cloudDatabase(db: D1Database): Database {
  const bind = ([sql, ...args]: Statement) => db.prepare(sql).bind(...args);
  return {
    first: <T>(sql: string, ...args: Value[]) =>
      bind([sql, ...args]).first<T>(),
    all: async <T>(sql: string, ...args: Value[]) =>
      (await bind([sql, ...args]).all<T>()).results,
    run: async (...stmt) => (await bind(stmt).run()).meta.changes,
    batch: async (stmts) =>
      (await db.batch(stmts.map(bind))).map((r) => r.meta.changes),
  };
}
