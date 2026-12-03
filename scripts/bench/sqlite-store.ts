import { DatabaseSync } from 'node:sqlite';
import type { SyntheticEvent } from './synthetic.js';

/** Candidate B: single SQLite file (node:sqlite, no dependency), WAL, upsert by primary key. */
export class SqliteStore {
  private readonly db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.db.exec(
      'CREATE TABLE IF NOT EXISTS events (id TEXT PRIMARY KEY, kind TEXT, occurred_at TEXT, source_id TEXT, updated_at TEXT);' +
        'CREATE INDEX IF NOT EXISTS idx_month ON events (substr(occurred_at,1,7));',
    );
  }

  upsert(events: SyntheticEvent[]): void {
    const stmt = this.db.prepare(
      'INSERT INTO events VALUES (?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at, kind=excluded.kind WHERE excluded.updated_at >= events.updated_at',
    );
    this.db.exec('BEGIN');
    for (const e of events) stmt.run(e.id, e.kind, e.occurredAt, e.sourceId, e.updatedAt);
    this.db.exec('COMMIT');
  }

  countByMonth(month: string): number {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM events WHERE substr(occurred_at,1,7) = ?')
      .get(month) as { n: number };
    return row.n;
  }

  total(): number {
    return (this.db.prepare('SELECT COUNT(*) AS n FROM events').get() as { n: number }).n;
  }

  integrityOk(): boolean {
    return (
      (this.db.prepare('PRAGMA integrity_check').get() as { integrity_check: string })
        .integrity_check === 'ok'
    );
  }

  close(): void {
    this.db.close();
  }
}
