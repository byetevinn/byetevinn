import { describe, expect, it } from 'vitest';
import { createGithubClient, type Transport } from '@byetevinn/github-client';
import {
  decideSource,
  discoverSources,
  diffSources,
  type Allowlist,
  type Source,
} from '../../index.js';

const src = (id: number, over: Partial<Source> = {}): Source => ({
  key: `repo:${id}`,
  ownerKind: 'personal',
  fork: false,
  archived: false,
  disabled: false,
  ...over,
});
const allow = (collect: number[], disclose: number[] = [], includeForks = false): Allowlist => ({
  collect: new Set(collect.map((i) => `repo:${i}`)),
  disclose: new Set(disclose.map((i) => `repo:${i}`)),
  includeForks,
});

describe('decideSource', () => {
  it('requires the allowlist and separates collection from disclosure', () => {
    expect(decideSource(src(1), allow([]))).toMatchObject({
      collect: false,
      reason: 'not-allowlisted',
    });
    expect(decideSource(src(1), allow([1]))).toMatchObject({ collect: true, publish: false });
    expect(decideSource(src(1), allow([1], [1]))).toMatchObject({ collect: true, publish: true });
  });
  it('applies fork, disabled and archived policy', () => {
    expect(decideSource(src(1, { fork: true }), allow([1]))).toMatchObject({
      collect: false,
      reason: 'fork',
    });
    expect(decideSource(src(1, { fork: true }), allow([1], [], true))).toMatchObject({
      collect: true,
    });
    expect(decideSource(src(1, { disabled: true }), allow([1]))).toMatchObject({
      reason: 'disabled',
    });
    expect(decideSource(src(1, { archived: true }), allow([1]))).toMatchObject({
      reason: 'archived-frozen',
    });
  });
});

describe('diffSources', () => {
  it('flags new access for review and revoked access, without widening scope', () => {
    const report = diffSources([src(1), src(2)], allow([1, 3]));
    expect(report).toEqual({ pendingReview: ['repo:2'], revoked: ['repo:3'] });
  });
});

describe('discoverSources', () => {
  it('paginates and dedupes, classifying owner kind', async () => {
    const repo = (id: number, type: string) => ({
      id,
      fork: false,
      archived: false,
      owner: { type },
    });
    const pages = [
      Array.from({ length: 100 }, (_, i) => repo(i, 'User')),
      [repo(5, 'User'), repo(900, 'Organization')],
    ];
    const transport: Transport = async (req) => ({
      status: 200,
      headers: {},
      data: pages[(req.params?.['page'] as number) - 1] ?? [],
    });
    const found = await discoverSources(createGithubClient({ transport }));
    expect(found).toHaveLength(101);
    expect(found.find((s) => s.key === 'repo:900')?.ownerKind).toBe('organization');
  });
});
