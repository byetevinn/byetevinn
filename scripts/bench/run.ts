import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync, truncateSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { JsonStore } from './json-store.js';
import { SqliteStore } from './sqlite-store.js';
import { generate } from './synthetic.js';

const ms = (fn: () => void): number => {
  const t = performance.now();
  fn();
  return Math.round(performance.now() - t);
};
const dirSize = (dir: string): number =>
  readdirSync(dir).reduce((n, f) => n + statSync(join(dir, f)).size, 0);

function bench(count: number): Record<string, number | string> {
  const root = mkdtempSync(join(tmpdir(), 'bench-'));
  const events = generate(count);
  const incremental = generate(1000, 1, 99).map((e, i) => ({
    ...e,
    id: i % 2 ? e.id : events[i]!.id,
    updatedAt: '2026-01-02T00:00:00.000Z',
  }));
  const out: Record<string, number | string> = { events: count };

  const json = new JsonStore(join(root, 'json'));
  out['json_bulk_ms'] = ms(() => json.upsert(events));
  out['json_incr1000_ms'] = ms(() => json.upsert(incremental));
  out['json_month_query_ms'] = ms(() => json.countByMonth('2025-06'));
  out['json_idempotent'] = (() => {
    const a = json.total();
    json.upsert(incremental);
    return a === json.total() ? 'yes' : 'NO';
  })();
  out['json_size_mb'] = +(dirSize(join(root, 'json')) / 1e6).toFixed(1);
  const victim = readdirSync(join(root, 'json')).find((f) => f.endsWith('.json'))!;
  truncateSync(join(root, 'json', victim), 10);
  out['json_corrupt_detected'] = (() => {
    try {
      json.total();
      return 'no';
    } catch {
      return 'yes (parse error)';
    }
  })();

  const sql = new SqliteStore(join(root, 'ev.sqlite'));
  out['sqlite_bulk_ms'] = ms(() => sql.upsert(events));
  out['sqlite_incr1000_ms'] = ms(() => sql.upsert(incremental));
  out['sqlite_month_query_ms'] = ms(() => void sql.countByMonth('2025-06'));
  out['sqlite_idempotent'] = (() => {
    const a = sql.total();
    sql.upsert(incremental);
    return a === sql.total() ? 'yes' : 'NO';
  })();
  sql.close();
  out['sqlite_size_mb'] = +(statSync(join(root, 'ev.sqlite')).size / 1e6).toFixed(1);
  writeFileSync(join(root, 'ev.sqlite'), Buffer.concat([Buffer.alloc(100, 1)]), { flag: 'r+' });
  out['sqlite_corrupt_detected'] = (() => {
    try {
      return new SqliteStore(join(root, 'ev.sqlite')).integrityOk()
        ? 'no'
        : 'yes (integrity_check)';
    } catch {
      return 'yes (open error)';
    }
  })();
  rmSync(root, { recursive: true, force: true });
  return out;
}

const sizes = process.argv.slice(2).map(Number);
console.log(`node ${process.version}`);
console.table((sizes.length ? sizes : [10_000, 100_000, 500_000]).map(bench));
