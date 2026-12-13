import { DatabaseSync, type SQLInputValue } from 'node:sqlite'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

function transaction<T>(db: DatabaseSync, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
}

class Statement {
  constructor(
    readonly db: DatabaseSync,
    readonly sql: string,
    readonly values: SQLInputValue[] = [],
  ) {}
  bind(...values: SQLInputValue[]) {
    return new Statement(
      this.db,
      this.sql,
      values.map((value) => (value instanceof ArrayBuffer ? new Uint8Array(value) : value)),
    )
  }
  private statement() {
    return this.db.prepare(this.sql)
  }
  async first(column?: string) {
    const row = this.statement().get(...this.values)
    if (!row) return null
    if (column === undefined) return row
    if (!Object.hasOwn(row, column)) throw new Error('Missing column ' + column)
    return row[column]
  }
  async raw(options?: { columnNames?: boolean }) {
    const stmt = this.statement()
    stmt.setReturnArrays(true)
    const rows = stmt.all(...this.values)
    return options?.columnNames ? [stmt.columns().map((c) => c.name), ...rows] : rows
  }
  execute() {
    const stmt = this.statement()
    const before = this.db.prepare('SELECT total_changes() AS n').get()!.n
    const results = stmt.all(...this.values)
    const after = this.db
      .prepare(
        'SELECT total_changes() AS n, changes() AS changes, last_insert_rowid() AS last_row_id',
      )
      .get()!
    return {
      success: true,
      results,
      meta: {
        changes: before === after.n ? 0 : Number(after.changes),
        last_row_id: Number(after.last_row_id),
      },
    }
  }
  async all() {
    return this.execute()
  }
  async run() {
    return this.execute()
  }
}

export class SQLite {
  private readonly db: DatabaseSync
  constructor(path: string, migrations = 'migrations') {
    this.db = new DatabaseSync(path)
    try {
      this.db.exec('PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;')
      this.db.exec(
        'CREATE TABLE IF NOT EXISTS local_migrations(name TEXT PRIMARY KEY, applied INTEGER NOT NULL DEFAULT(unixepoch()))',
      )
      const files = readdirSync(migrations)
        .filter((n) => n.endsWith('.sql'))
        .sort()
      if (!files.length) throw new Error('No migrations found')
      for (const file of files) {
        transaction(this.db, () => {
          if (this.db.prepare('SELECT 1 FROM local_migrations WHERE name=?').get(file)) return
          this.db.exec(readFileSync(join(migrations, file), 'utf8'))
          this.db.prepare('INSERT INTO local_migrations(name) VALUES(?)').run(file)
        })
      }
    } catch (e) {
      this.close()
      throw e
    }
  }
  prepare(sql: string) {
    return new Statement(this.db, sql)
  }
  async batch(statements: Statement[]) {
    // No await inside the transaction. Other HTTP requests cannot join this batch.
    return transaction(this.db, () =>
      statements.map((s) => {
        if (s.db !== this.db) throw new Error('Foreign statement')
        return s.execute()
      }),
    )
  }
  close() {
    this.db.close()
  }
}
