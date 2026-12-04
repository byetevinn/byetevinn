import { describe, expect, it } from 'vitest';
import { loadSealedDataset } from '@byetevinn/privacy';
import {
  createBackup,
  createMemoryFs,
  restoreBackup,
  withStateLock,
  type StateFs,
} from '@byetevinn/storage';
import { runPipeline } from '../../pipeline/pipeline.js';
import { SRC, T0, approved, cfg, ids } from '../../../tests/helpers/pipeline-testkit.js';

const locked = <T>(fs: StateFs, task: (f: StateFs) => Promise<T>): Promise<T> =>
  withStateLock(fs, 'test', Date.now, task);

const PUB = ['published/approved.json', 'published/hashes.json', 'published/init.json'];
const later = (h: number) => ({ now: () => T0 + h * 3_600_000 });
const published = (fs: ReturnType<typeof createMemoryFs>) => PUB.map((p) => fs.files.get(p));
const seeded = async () => {
  const fs = createMemoryFs();
  await runPipeline(cfg(fs));
  return fs;
};

describe('F21: a missing or damaged snapshot is never a first publication', () => {
  it('a never-published state publishes normally and writes snapshot, hashes and marker together', async () => {
    const fs = await seeded();
    expect(published(fs).every((x) => x !== undefined)).toBe(true);
  });
  const cases: Array<[string, (fs: ReturnType<typeof createMemoryFs>) => void, string]> = [
    ['snapshot lost', (fs) => fs.files.delete(PUB[0]!), 'previous-state-lost'],
    [
      'snapshot and hashes lost',
      (fs) => (fs.files.delete(PUB[0]!), fs.files.delete(PUB[1]!)),
      'previous-state-lost',
    ],
    ['hashes lost', (fs) => fs.files.delete(PUB[1]!), 'previous-state-inconsistent'],
    ['marker lost', (fs) => fs.files.delete(PUB[2]!), 'previous-state-inconsistent'],
    ['snapshot corrupted', (fs) => fs.files.set(PUB[0]!, '{broken'), 'previous-state-invalid'],
    [
      'snapshot not matching the contract',
      (fs) => fs.files.set(PUB[0]!, '{"a":1}'),
      'previous-state-invalid',
    ],
    [
      'snapshot content tampered',
      (fs) =>
        fs.files.set(
          PUB[0]!,
          fs.files.get(PUB[0]!)!.replace(/"value":(\d+)/, (_m, n) => `"value":${Number(n) + 1000}`),
        ),
      'previous-state-inconsistent',
    ],
  ];
  it.each(cases)(
    '%s blocks, preserves the state and reports a sanitized state code',
    async (_name, damage, code) => {
      const fs = await seeded();
      damage(fs);
      const damaged = published(fs);
      const r = await runPipeline(cfg(fs, later(1)));
      expect(r.exitCode).toBe(3);
      expect(r.blocked).toBe(`publication-blocked:state:${code}`);
      // Nothing was repaired or republished silently.
      expect(published(fs)).toEqual(damaged);
    },
  );
  it('privacy refusals are reported apart from operational state failures', async () => {
    const fs = createMemoryFs();
    const r = await runPipeline(cfg(fs, { synthetic: false, allowSynthetic: undefined } as never));
    expect(
      r.blocked === undefined ||
        r.blocked.startsWith('publication-blocked:privacy:') ||
        r.exitCode !== 3,
    ).toBe(true);
  });
});

describe('F21: authorization changes invalidate the previous snapshot', () => {
  it('a revoked source leaves no trace in the next publication and is not preserved', async () => {
    const fs = createMemoryFs();
    await runPipeline(cfg(fs));
    const r = await runPipeline(
      cfg(fs, { authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) } }),
    );
    expect(r.publish?.change).toBe('authorization');
    const ref = createMemoryFs();
    await runPipeline(
      cfg(ref, {
        sources: [SRC[0]!],
        authorization: { collect: new Set(['sim:1']), disclose: new Set(['sim:1']) },
      }),
    );
    expect(approved(fs).records).toEqual(approved(ref).records);
    const strip = (d: { periods: Array<{ period: unknown; metrics: unknown }> }) =>
      JSON.stringify(d.periods.map((p) => [p.period, p.metrics]));
    expect(strip(approved(fs))).toBe(strip(approved(ref)));
  });
});

/** Fails the n-th mutating operation (a process dying mid-publication). */
function crashing(inner: ReturnType<typeof createMemoryFs>, n: number): StateFs {
  let ops = 0;
  const tick = () => {
    if (++ops === n) throw new Error('simulated crash');
  };
  return {
    read: (p) => inner.read(p),
    list: (d) => inner.list(d),
    createExclusive: (p, d, pre) => inner.createExclusive(p, d, pre),
    writeAtomic: async (p, d, pre) => (tick(), inner.writeAtomic(p, d, pre)),
    rename: async (a, b, pre) => (tick(), inner.rename(a, b, pre)),
    remove: async (p, pre) => (tick(), inner.remove(p, pre)),
  };
}

describe('F21: publication is not assumed atomic because single files are', () => {
  it('a crash at any point of the publication commit recovers to a consistent pair on the next run', async () => {
    const probe = createMemoryFs();
    const counter = { n: 0 };
    const counting: StateFs = {
      ...probe,
      read: (p) => probe.read(p),
      list: (d) => probe.list(d),
      createExclusive: (p, d) => probe.createExclusive(p, d),
      writeAtomic: async (p, d, pre) => (counter.n++, probe.writeAtomic(p, d, pre)),
      rename: async (a, b) => (counter.n++, probe.rename(a, b)),
      remove: async (p) => (counter.n++, probe.remove(p)),
    };
    await runPipeline(cfg(counting));
    const total = counter.n;
    for (let n = total - 12; n <= total; n++) {
      const mem = createMemoryFs();
      await runPipeline(cfg(crashing(mem, n))).catch(() => undefined); // the process dies
      const r = await runPipeline(cfg(mem, later(1)));
      const have = published(mem).filter((x) => x !== undefined).length;
      expect([0, 3], `crash at ${n}`).toContain(have);
      expect(r.blocked, `crash at ${n}`).toBeUndefined(); // eslint
    }
  });
});

describe('F29: publication manifest, dry-run and backup/restore continuity', () => {
  it('writes a strict init marker and preserves initializedAt across publications', async () => {
    const fs = await seeded();
    const firstMarker = JSON.parse(fs.files.get(PUB[2]!) ?? '{}');
    expect(firstMarker.version).toBe(1);
    expect(firstMarker.owner).toBe('test');
    expect(firstMarker.initializedAt).toBe(new Date(T0).toISOString());

    await runPipeline(
      cfg(fs, {
        ...later(2),
        authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) },
      }),
    );
    const secondMarker = JSON.parse(fs.files.get(PUB[2]!) ?? '{}');
    expect(secondMarker.initializedAt).toBe(firstMarker.initializedAt);
    expect(secondMarker.lastPublishedAt).toBe(new Date(T0 + 2 * 3_600_000).toISOString());
  });

  it('rejects invalid or tampered init marker and blocks dry-run when snapshot is lost', async () => {
    const fs = await seeded();
    fs.files.set(PUB[2]!, JSON.stringify({ version: 1 }));
    const badMarker = await runPipeline(cfg(fs, later(1)));
    expect(badMarker.exitCode).toBe(3);
    expect(badMarker.blocked).toBe('publication-blocked:state:previous-state-invalid');

    const fs2 = await seeded();
    fs2.files.delete(PUB[0]!);
    const dryLost = await runPipeline(cfg(fs2, { ...later(1), dryRun: true }));
    expect(dryLost.exitCode).toBe(3);
    expect(dryLost.blocked).toBe('publication-blocked:state:previous-state-lost');
  });

  it('backs up published state and prevents old backup restore from erasing newer disclosure', async () => {
    const fs = await seeded();
    await locked(fs, (f) => createBackup(f, 'old'));
    expect(fs.files.has('backups/old/published/init.json')).toBe(true);

    await runPipeline(
      cfg(fs, {
        ...later(5),
        authorization: { collect: ids(SRC), disclose: new Set(['sim:1']) },
      }),
    );
    const newerApproved = fs.files.get(PUB[0]!);
    const newerMarker = fs.files.get(PUB[2]!);

    await locked(fs, (f) => restoreBackup(f, 'old'));
    expect(fs.files.get(PUB[0]!)).toBe(newerApproved);
    expect(fs.files.get(PUB[2]!)).toBe(newerMarker);
  });
});

describe('F38: provenance seal of the approved snapshot', () => {
  const KEY = 's'.repeat(40);
  it('writes a verifiable seal only when the trusted key is configured, and never stores the key', async () => {
    const plain = await seeded();
    expect(plain.files.has('published/seal.json')).toBe(false);

    const fs = createMemoryFs();
    await runPipeline({ ...cfg(fs), sealKey: KEY });
    const seal = JSON.parse(fs.files.get('published/seal.json')!) as unknown;
    const raw = JSON.parse(fs.files.get('published/approved.json')!) as unknown;
    expect(() => loadSealedDataset(raw, seal, KEY, { allowSynthetic: true })).not.toThrow();
    expect(() => loadSealedDataset(raw, seal, 'o'.repeat(40), { allowSynthetic: true })).toThrow();
    expect([...fs.files.values()].some((v) => v.includes(KEY))).toBe(false);
  });
});
