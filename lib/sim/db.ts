// The database handle, connected lazily so the site still builds and serves with nothing
// configured (skill §4): no DATABASE_URL means hasDatabase is false and every write refuses.
import postgres, { type Sql } from "postgres"

export const hasDatabase = Boolean(process.env.DATABASE_URL)

const g = globalThis as unknown as { __lilyhourSql?: Sql }

export function db(): Sql {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is not set: the world cannot run without its database")
  if (!g.__lilyhourSql) {
    g.__lilyhourSql = postgres(process.env.DATABASE_URL, {
      // Supabase's transaction pooler (6543) cannot hold prepared statements
      prepare: false,
      max: Number(process.env.DATABASE_POOL_MAX ?? 3),
      idle_timeout: 20,
      connect_timeout: 10,
      onnotice: () => {},
    })
  }
  return g.__lilyhourSql
}

export type { Sql }
