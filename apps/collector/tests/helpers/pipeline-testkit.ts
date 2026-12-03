import { createMemoryFs, openStore, type StateFs } from '@byetevinn/storage';
import type { PipelineConfig } from '../../src/pipeline/pipeline.js';
import { simulatedCollector } from '../../src/collectors/simulation/simulate.js';

export const T0 = Date.parse('2026-03-10T15:00:00Z');
export const SRC = [
  { id: 'sim:1', kinds: ['commits', 'prs'] as const },
  { id: 'sim:2', kinds: ['commits', 'prs'] as const },
];
export const ids = (xs: Array<{ id: string }>) => new Set(xs.map((s) => s.id));

export const cfg = (fs: StateFs, over: Partial<PipelineConfig> = {}): PipelineConfig => ({
  mode: 'sync',
  fs,
  now: () => T0,
  owner: 'test',
  methodologyVersion: 'm1',
  collectors: [simulatedCollector('commits'), simulatedCollector('prs')],
  sources: SRC,
  authorization: { collect: ids(SRC), disclose: ids(SRC) },
  authorized: true,
  synthetic: true,
  budget: 500,
  dryRun: false,
  bootstrap: true,
  initialDays: 20,
  ...over,
});
export const snapshot = (fs: ReturnType<typeof createMemoryFs>): string =>
  JSON.stringify([...fs.files.entries()].sort(([a], [b]) => (a < b ? -1 : 1)));
export const approved = (fs: ReturnType<typeof createMemoryFs>): any =>
  JSON.parse(fs.files.get('published/approved.json') ?? 'null');
export async function allEvents(fs: StateFs): Promise<string[]> {
  const s = await openStore(fs, {
    owner: 'read',
    methodologyVersion: 'm1',
    now: () => T0 + 10 ** 9,
  });
  const ev = (await s.loadEvents()).map((e) => e.id);
  await s.close();
  return ev.sort();
}
