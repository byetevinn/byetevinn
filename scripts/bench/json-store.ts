import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { monthOf, type SyntheticEvent } from './synthetic.js';

/** Candidate A: one JSON file per month, atomic write via temp file + rename. */
export class JsonStore {
  constructor(private readonly dir: string) {
    mkdirSync(dir, { recursive: true });
  }
  private file = (month: string): string => join(this.dir, `events-${month}.json`);

  private load(month: string): Map<string, SyntheticEvent> {
    try {
      const rows = JSON.parse(readFileSync(this.file(month), 'utf8')) as SyntheticEvent[];
      return new Map(rows.map((r) => [r.id, r]));
    } catch {
      return new Map();
    }
  }

  /** Idempotent upsert; only affected months are rewritten. */
  upsert(events: SyntheticEvent[]): number {
    const byMonth = new Map<string, SyntheticEvent[]>();
    for (const e of events) byMonth.set(monthOf(e), [...(byMonth.get(monthOf(e)) ?? []), e]);
    for (const [month, rows] of byMonth) {
      const current = this.load(month);
      for (const r of rows) current.set(r.id, r);
      const tmp = `${this.file(month)}.tmp`;
      writeFileSync(tmp, JSON.stringify([...current.values()]));
      renameSync(tmp, this.file(month));
    }
    return byMonth.size;
  }

  countByMonth(month: string): number {
    return this.load(month).size;
  }

  total(): number {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .reduce(
        (n, f) => n + (JSON.parse(readFileSync(join(this.dir, f), 'utf8')) as unknown[]).length,
        0,
      );
  }
}
