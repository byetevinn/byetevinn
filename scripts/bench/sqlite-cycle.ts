import { chmodSync, copyFileSync, existsSync, mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { openStateFs, withStateLock } from '../../packages/storage/src/index.js';
import { runPipeline } from '../../apps/collector/src/pipeline/pipeline.js';
import { simulatedCollector } from '../../apps/collector/src/collectors/simulation/simulate.js';

const ms = async (fn: () => Promise<void> | void): Promise<number> => {
  const t = performance.now();
  await fn();
  return Math.round((performance.now() - t) * 10) / 10;
};

/**
 * Measures end-to-end local SQLite state operations (open, integrity_check, incremental write,
 * WAL checkpoint/close, and VACUUM INTO backup/restore) using synthetic data.
 */
async function main(): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'bv-sqlite-cycle-'));
  try {
    const stateDir = join(root, 'state');
    const fs = openStateFs(stateDir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
    const sources = [{ id: 'sim:1', kinds: ['commits', 'prs', 'issues', 'reviews'] as const }];
    const ids = new Set(['sim:1']);
    let nowMs = Date.parse('2026-12-05T12:00:00Z');

    const seedMs = await ms(async () => {
      await runPipeline({
        mode: 'sync',
        fs,
        now: () => nowMs,
        owner: 'bench',
        methodologyVersion: 'm1',
        collectors: (['commits', 'prs', 'issues', 'reviews'] as const).map(simulatedCollector),
        sources,
        authorization: { collect: ids, disclose: ids },
        authorized: true,
        synthetic: true,
        bootstrap: true,
        budget: 100,
        dryRun: false,
      });
    });

    nowMs += 5 * 60 * 1000;
    const noopMs = await ms(async () => {
      await runPipeline({
        mode: 'sync',
        fs,
        now: () => nowMs,
        owner: 'bench',
        methodologyVersion: 'm1',
        collectors: (['commits', 'prs', 'issues', 'reviews'] as const).map(simulatedCollector),
        sources,
        authorization: { collect: ids, disclose: ids },
        authorized: true,
        synthetic: true,
        bootstrap: false,
        budget: 100,
        dryRun: false,
      });
    });

    const lockWriteMs = await ms(async () => {
      await withStateLock(
        fs,
        'bench-cas',
        () => nowMs,
        async (fenced) => {
          await fenced.writeAtomic('checkpoints/bench.json', JSON.stringify({ ts: nowMs }));
        },
      );
    });

    const closeCheckpointMs = await ms(async () => {
      await fs.close?.();
    });

    const dbPath = join(stateDir, 'state.sqlite');
    const backupPath = join(root, 'backup.sqlite');
    const backupMs = await ms(() => {
      const db = new DatabaseSync(dbPath, { readOnly: true });
      db.exec(`VACUUM INTO '${backupPath}'`);
      db.close();
      chmodSync(backupPath, 0o600);
    });

    const restoreVerifyMs = await ms(() => {
      const restorePath = join(root, 'restored.sqlite');
      copyFileSync(backupPath, restorePath);
      const db = new DatabaseSync(restorePath, { readOnly: true });
      const res = db.prepare('PRAGMA integrity_check').get() as { integrity_check: string };
      db.close();
      if (res.integrity_check !== 'ok') throw new Error('integrity_check failed');
    });

    console.log(
      JSON.stringify({
        node: process.version,
        seedMs,
        noopMs,
        lockWriteMs,
        closeCheckpointMs,
        backupMs,
        restoreVerifyMs,
        sqliteBytes: statSync(dbPath).size,
        walExistsAfterClose: existsSync(`${dbPath}-wal`),
      }),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

await main();
