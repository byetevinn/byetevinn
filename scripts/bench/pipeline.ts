import { mkdtemp, readdir, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { publishDataset } from '@byetevinn/privacy';
import {
  buildFrom,
  daysOf,
  fullAggregate,
  incrementalAggregate,
  parseEvents,
  type Coverage,
} from '@byetevinn/metrics';
import { createNodeFs, openStore } from '@byetevinn/storage';
import { simulatedDay } from '../../apps/collector/src/collectors/simulation/simulate.js';

/**
 * Synthetic, local-only benchmark of the real engine (storage, aggregation, dataset, privacy gate).
 * No network and no API latency is measured: those are separate and unproven (see docs/quality/benchmarks.md).
 * Usage: tsx scripts/bench/pipeline.ts [samples] [sizes...]
 */
const DAY = 86_400_000;
const START = Date.parse('2018-01-01T00:00:00Z');
const NOW = '2026-03-10T15:00:00Z';
const COVER: Coverage[] = (
  ['official', 'commits', 'prs', 'issues', 'reviews', 'languages'] as const
).map((source) => ({
  source,
  status: 'complete',
  from: '2018-01-01',
  to: '2026-03-10',
}));

function generate(n: number): ReturnType<typeof simulatedDay> {
  const out: ReturnType<typeof simulatedDay> = [];
  const kinds = [
    'commit.authored',
    'pr.created',
    'pr.merged.authored',
    'issue.created',
    'review.submitted',
  ] as const;
  const perDay = 2.5;
  const days = Math.ceil(n / perDay);
  for (let d = 0; out.length < n; d++) {
    for (const e of simulatedDay('bench', START + (d % (days + 1)) * DAY, kinds)) {
      out.push({
        ...e,
        id: `${e.id}#${Math.floor(d / (days + 1))}`,
        ...(d >= days + 1 && {
          occurredAt: new Date(Date.parse(e.occurredAt) + 7 * DAY)
            .toISOString()
            .replace(/\.\d{3}Z$/, 'Z'),
        }),
      });
      if (out.length >= n) break;
    }
  }
  return out;
}

const ms = (f: () => unknown): number => {
  const t = performance.now();
  f();
  return performance.now() - t;
};
const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[xs.length >> 1]!;

async function dirSize(dir: string): Promise<number> {
  let total = 0;
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    total += e.isDirectory() ? await dirSize(p) : (await stat(p)).size;
  }
  return total;
}

async function sample(n: number) {
  const dir = await mkdtemp(join(tmpdir(), 'byetevinn-bench-'));
  try {
    const events = generate(n);
    const rss0 = process.memoryUsage().rss;
    const store = await openStore(createNodeFs(dir), { owner: 'bench', methodologyVersion: 'm1' });
    let t = performance.now();
    await store.commit({ events });
    const persist = performance.now() - t;
    const parts = Object.keys(store.manifest().partitions).length;
    t = performance.now();
    const loaded = await store.loadEvents();
    const load = performance.now() - t;
    const parsed = parseEvents(loaded);
    let state = new Map();
    const full = ms(() => (state = fullAggregate(parsed)));
    const batch = events.slice(0, 100).map((e, i) => ({
      ...e,
      id: `${e.id}+new${i}`,
      updatedAt: NOW,
      occurredAt: '2026-03-09T15:00:00Z',
    }));
    t = performance.now();
    const r = await store.commit({ events: batch });
    const persistInc = performance.now() - t;
    const changedParts = r.changedPartitions.length;
    const days = new Set<string>();
    r.delta.forEach(
      (d) => d.after && daysOf(parseEvents([d.after])[0]!).forEach((x) => days.add(x)),
    );
    const touching = parseEvents(await store.loadEvents({ fromYm: '2026-02', toYm: '2026-03' }));
    const inc = ms(() =>
      incrementalAggregate(state, days, (ds) =>
        touching.filter((e) => daysOf(e).some((d) => ds.has(d))),
      ),
    );
    let candidate!: ReturnType<typeof buildFrom>['dataset'];
    const build = ms(
      () =>
        (candidate = buildFrom(
          {
            events: [],
            disclosed: new Set(),
            coverage: COVER,
            generatedAt: NOW,
            methodologyVersion: 'm1',
            sync: {
              state: 'ok',
              lastAttemptAt: NOW,
              lastPartialSyncAt: null,
              lastFullSyncAt: NOW,
              lastChangeAt: NOW,
              lastFullReconcileAt: null,
            },
            languages: [],
            synthetic: true,
          },
          state,
        ).dataset),
    );
    const gate = ms(() =>
      publishDataset(
        candidate,
        { authorized: true, allowSynthetic: true },
        { previous: 'first-publication' },
      ),
    );
    const size = await dirSize(dir);
    await store.close();
    return {
      persist,
      load,
      full,
      inc,
      persistInc,
      changedParts,
      parts,
      build,
      gate,
      size,
      rssMb: (process.memoryUsage().rss - rss0) / 1e6,
      requests: 0,
    };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const [samplesArg, ...sizeArgs] = process.argv.slice(2);
const samples = Number(samplesArg ?? 3);
const sizes = (sizeArgs.length ? sizeArgs : ['10000', '100000', '500000']).map(Number);
console.log(`node ${process.version}; samples/size: ${samples}; medians in ms unless noted`);
console.log(
  '| events | persist | load | full agg | +100 persist | incr agg | dataset | gate | partitions (changed/total) | disk MB | rss delta MB |',
);
console.log('| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |');
for (const n of sizes) {
  const runs: Array<Awaited<ReturnType<typeof sample>>> = [];
  for (let i = 0; i < samples; i++) runs.push(await sample(n));
  const m = (
    k: 'persist' | 'load' | 'full' | 'inc' | 'persistInc' | 'build' | 'gate' | 'size' | 'rssMb',
  ): number => median(runs.map((r) => r[k]));
  const f = (x: number): string => (x < 10 ? x.toFixed(1) : Math.round(x).toString());
  console.log(
    `| ${n} | ${f(m('persist'))} | ${f(m('load'))} | ${f(m('full'))} | ${f(m('persistInc'))} | ${f(m('inc'))} | ${f(m('build'))} | ${f(m('gate'))} | ${runs[0]!.changedParts}/${runs[0]!.parts} | ${(m('size') / 1e6).toFixed(1)} | ${f(m('rssMb'))} |`,
  );
}
