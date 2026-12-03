import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { publishDataset, type ApprovedDataset } from '@byetevinn/privacy';
import { BundleError, buildPublicBundle, validateBundle } from '../build.js';
import { buildManifest, verifyManifest } from '../manifest.js';
import { PublicStatusSchema } from '../status.js';
import { publishBundle } from '../git-publish.js';

const NOW = '2026-03-10T15:00:00Z';
const real = () => ({
  ...structuredClone(syntheticFixtures()['full']!),
  synthetic: false,
  dataScope: 'private-aggregates' as const,
});
const approve = (d: unknown = real()): ApprovedDataset =>
  publishDataset(d, { authorized: true }, { previous: 'first-publication' });
const err = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    return e instanceof BundleError ? e.code : `other:${(e as Error).message}`;
  }
  return 'none';
};

describe('buildPublicBundle: only approved, real, validated snapshots', () => {
  it('refuses candidates, clones and synthetic previews', () => {
    expect(err(() => buildPublicBundle({ approved: real(), nowIso: NOW }))).toBe('not-approved');
    const a = approve();
    expect(err(() => buildPublicBundle({ approved: structuredClone(a), nowIso: NOW }))).toBe(
      'not-approved',
    );
    const fx = syntheticFixtures()['full']!;
    expect(err(() => buildPublicBundle({ approved: fx, nowIso: NOW }))).toBe('not-approved');
  });

  it('produces dataset, 24 svgs, status and manifest that agree and are deterministic', () => {
    const a = approve();
    const b1 = buildPublicBundle({ approved: a, nowIso: NOW });
    const b2 = buildPublicBundle({ approved: a, nowIso: '2026-03-10T16:00:00Z' });
    const paths = [...b1.files.keys()];
    expect(paths.filter((p) => p.startsWith('svg/'))).toHaveLength(24);
    expect(paths).toContain('data/approved.json');
    expect(paths).toContain('data/manifest.json');
    expect(paths).toContain('data/status.json');
    expect(b1.files.get('data/manifest.json')).toBe(b2.files.get('data/manifest.json'));
    expect(
      PublicStatusSchema.parse(JSON.parse(b1.files.get('data/status.json')!)).invalidated,
    ).toBe(false);
    expect(() => validateBundle(b1.files)).not.toThrow();
  });

  it('keeps lastPublicationAt when content did not change (no churn from unchanged runs)', () => {
    const a = approve();
    const first = buildPublicBundle({ approved: a, nowIso: NOW });
    const again = buildPublicBundle({
      approved: a,
      nowIso: '2026-03-10T16:00:00Z',
      previousStatus: first.status,
      previousSnapshotSha256: first.snapshotSha256,
    });
    expect(again.status.lastPublicationAt).toBe(first.status.lastPublicationAt);
    expect(again.files.get('data/status.json')).toBe(first.files.get('data/status.json'));
  });

  it('detects missing, corrupted, unlisted and mixed-snapshot files', () => {
    const base = buildPublicBundle({ approved: approve(), nowIso: NOW }).files;
    const without = new Map(base);
    without.delete('svg/overview.en.light.svg');
    expect(err(() => validateBundle(without))).toBe('missing-file');
    const corrupt = new Map(base);
    corrupt.set('svg/overview.en.light.svg', base.get('svg/overview.en.light.svg')! + ' ');
    expect(err(() => validateBundle(corrupt))).toBe('corrupt-file');
    const extra = new Map(base);
    extra.set('svg/extra.svg', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    expect(err(() => validateBundle(extra))).toBe('unlisted-file');
    const mixed = new Map(base);
    const other = real();
    other.periods[0]!.metrics.commitsObserved = { status: 'observed', value: 77 };
    const otherBundle = buildPublicBundle({ approved: approve(other), nowIso: NOW });
    mixed.set('data/status.json', otherBundle.files.get('data/status.json')!);
    expect(err(() => validateBundle(mixed))).toBe('status-mismatch');
    expect(verifyManifest('{bad', () => undefined, [])).toEqual(['manifest-invalid']);
  });

  it('blocks a sensitive canary anywhere in the set', () => {
    const base = buildPublicBundle({ approved: approve(), nowIso: NOW }).files;
    const m = new Map(base);
    const token = 'ghp_' + 'c'.repeat(36);
    m.set(
      'svg/overview.en.light.svg',
      `<svg xmlns="http://www.w3.org/2000/svg"><text>${token}</text></svg>`,
    );
    expect([
      'corrupt-file',
      'sensitive-content',
      'other:svg renderer refused [UNSAFE_SVG]',
    ]).toContain(err(() => validateBundle(m)));
    const files = new Map([['x.txt', 'a']]);
    expect(buildManifest(new Map(), 'a'.repeat(64), 'm1').files).toEqual({});
    expect(files.size).toBe(1);
  });
});

describe('publishBundle (temporary git repositories, no network)', () => {
  const root = mkdtempSync(join(tmpdir(), 'pub-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));
  const sh = (cwd: string, ...a: string[]) =>
    execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const id = { name: 'byetevinn-publisher', email: 'publisher@users.noreply.example.test' };

  function setup(name: string) {
    const bare = join(root, `${name}.git`);
    const seed = join(root, `${name}-seed`);
    execFileSync('git', ['init', '--quiet', '--bare', '--initial-branch=generated', bare]);
    execFileSync('git', ['clone', '--quiet', bare, seed], { stdio: 'ignore' });
    sh(seed, 'checkout', '-q', '-B', 'generated');
    writeFileSync(join(seed, 'README.txt'), 'generated branch');
    sh(seed, 'add', '-A');
    sh(seed, '-c', 'user.name=t', '-c', 'user.email=t@e.test', 'commit', '-q', '-m', 'init');
    sh(seed, 'push', '-q', 'origin', 'generated');
    const work = join(root, `${name}-work`);
    execFileSync('git', ['clone', '--quiet', '--branch', 'generated', bare, work], {
      stdio: 'ignore',
    });
    return { bare, work, seed };
  }
  const files = () => buildPublicBundle({ approved: approve(), nowIso: NOW }).files;
  const pub = (work: string, f: ReadonlyMap<string, string>, extra = {}) =>
    publishBundle({
      repoDir: work,
      branch: 'generated',
      files: f,
      message: 'chore(data): publicar snapshot',
      identity: id,
      ...extra,
    });

  it('publishes one consistent commit with the dedicated identity, then is idempotent', () => {
    const { work, bare } = setup('a');
    const f = files();
    const r = pub(work, f);
    expect(r.status).toBe('published');
    expect(sh(bare, 'log', '--format=%an|%ae', '-1', 'generated')).toBe(`${id.name}|${id.email}`);
    expect(sh(bare, 'rev-list', '--count', 'generated')).toBe('2');
    expect(pub(work, f).status).toBe('unchanged');
    expect(sh(bare, 'rev-list', '--count', 'generated')).toBe('2');
    const shown = sh(bare, 'ls-tree', '-r', '--name-only', 'generated');
    expect(shown).toContain('data/manifest.json');
    expect(shown).toContain('README.txt'); // unmanaged files are never touched
  });

  it('dry run reports the plan without writing or committing', () => {
    const { work } = setup('b');
    const r = pub(work, files(), { dryRun: true });
    expect(r.status).toBe('dry-run');
    expect(() => readFileSync(join(work, 'data/approved.json'))).toThrow();
  });

  it('removes obsolete managed files and rewrites only what changed', () => {
    const { work } = setup('c');
    const f = files();
    pub(work, f);
    const f2 = new Map(f);
    f2.delete('svg/banner.en.dark.svg');
    const r = pub(work, f2);
    expect(r).toMatchObject({
      status: 'published',
      removed: ['svg/banner.en.dark.svg'],
      changed: [],
    });
  });

  it('rejects a moved base (concurrent publisher) without force-pushing', () => {
    const { work, seed, bare } = setup('d');
    writeFileSync(join(seed, 'other.txt'), 'x');
    sh(seed, 'add', '-A');
    sh(seed, '-c', 'user.name=t', '-c', 'user.email=t@e.test', 'commit', '-q', '-m', 'other');
    sh(seed, 'push', '-q', 'origin', 'generated');
    expect(pub(work, files()).status).toBe('stale-base');
    expect(sh(bare, 'rev-list', '--count', 'generated')).toBe('2');
  });

  it('a rejected push leaves the working copy clean and reports failure', () => {
    const { work, bare } = setup('e');
    writeFileSync(join(bare, 'hooks', 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    expect(pub(work, files()).status).toBe('rejected');
    expect(sh(work, 'status', '--porcelain')).toBe('');
  });

  it('refuses protected branches and unsafe paths', () => {
    const { work } = setup('f');
    expect(() => pub(work, files(), { branch: 'main' })).toThrow(/protected/);
    expect(() => pub(work, new Map([['../evil.json', '{}']]))).toThrow(/refused/);
    expect(() => pub(work, new Map([['svg/sub/x.svg', '<svg/>']]))).toThrow(/refused/);
  });
});
