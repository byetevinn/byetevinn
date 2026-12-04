import { spawn } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LEASE_TTL_MS } from '../lock.js';

const WORKER = resolve(import.meta.dirname, '../../../tests/helpers/worker.ts');
let dir = '';
afterEach(async () => dir && (await rm(dir, { recursive: true, force: true })));

function run(args: string[], killAfterMs?: number): Promise<string> {
  return new Promise((res) => {
    const p = spawn(process.execPath, ['--import', 'tsx', WORKER, ...args], {
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    let out = '';
    p.stdout.on('data', (d: Buffer) => (out += d.toString()));
    p.on('close', () => res(out.trim()));
    if (killAfterMs !== undefined) setTimeout(() => p.kill('SIGKILL'), killAfterMs);
  });
}

describe('REAL processes (node filesystem), not simulations', () => {
  it('takeover of an expired lease by 8 concurrent processes has exactly one winner', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-lock-'));
    await writeFile(
      join(dir, 'lock.json'),
      JSON.stringify({ owner: 'dead', token: 'old', acquiredAt: 0, renewedAt: 0 }),
    );
    const now = String(LEASE_TTL_MS + 60_000);
    const results = await Promise.all(Array.from({ length: 8 }, () => run(['lock', dir, now])));
    expect(results.filter((r) => r === 'WON')).toHaveLength(1);
    expect(results.filter((r) => r === 'LOCKED')).toHaveLength(7);
    expect(JSON.parse(await readFile(join(dir, 'lock/000000000001.json'), 'utf8')).token).not.toBe(
      'old',
    );
  }, 60_000);

  it('a multi-file commit killed (SIGKILL) at random moments always recovers to ONE generation', async () => {
    dir = await mkdtemp(join(tmpdir(), 'byetevinn-kill-'));
    await run(['commit', dir, '1', 'once']); // generation 1 fully in place
    for (const delay of [120, 160, 200, 250, 310, 380, 450, 520]) {
      await run(['commit', dir, '2'], delay); // killed mid-flight, at a different point each time
      expect(['clean', 'rolled-forward', 'rolled-back']).toContain(await run(['recover', dir]));
      const seen = new Set<string>();
      for (let i = 0; i < 12; i++) seen.add(await readFile(join(dir, `state/f${i}.json`), 'utf8'));
      expect(seen.size, `delay ${delay}: mixed generations ${[...seen]}`).toBe(1);
    }
  }, 120_000);
});
