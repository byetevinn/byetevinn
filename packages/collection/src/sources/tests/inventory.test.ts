import { describe, expect, it } from 'vitest';
import { createGithubClient, type Transport } from '@byetevinn/github-client';
import {
  discoverInventory,
  diffInventory,
  disclosureFor,
  effectiveDisclosure,
  type Allowlist,
  type InventoryEntry,
} from '../../index.js';

const entry = (id: number, over: Partial<InventoryEntry> = {}): InventoryEntry => ({
  key: `repo:${id}`,
  fullName: `o/r${id}`,
  ownerLogin: 'o',
  ownerKind: 'personal',
  private: false,
  fork: false,
  archived: false,
  disabled: false,
  permission: 'read',
  ...over,
});
const allow = (collect: number[], disclose: number[]): Allowlist => ({
  collect: new Set(collect.map((i) => `repo:${i}`)),
  disclose: new Set(disclose.map((i) => `repo:${i}`)),
  includeForks: false,
});

describe('discoverInventory', () => {
  it('paginates, deduplicates and orders deterministically', async () => {
    const repo = (id: number) => ({
      id,
      full_name: `o/r${id}`,
      private: id % 2 === 0,
      fork: false,
      archived: false,
      owner: { type: 'User', login: 'o' },
    });
    const transport: Transport = async (req) => {
      const page = req.params?.['page'] as number;
      const all = Array.from({ length: 130 }, (_, i) => repo(i + 1));
      return {
        status: 200,
        headers: {},
        data: [...all, repo(5)].slice((page - 1) * 100, page * 100),
      };
    };
    const inv = await discoverInventory(createGithubClient({ transport }));
    expect(inv).toHaveLength(130);
    expect(inv.map((e) => e.key)).toEqual([...inv.map((e) => e.key)].sort());
    expect(inv.find((e) => e.key === 'repo:2')?.private).toBe(true);
  });
});

describe('inventory changes', () => {
  it('detects new, inaccessible, visibility, owner, rename and state changes', () => {
    const prev = [entry(1), entry(2), entry(3), entry(4), entry(5)];
    const next = [
      entry(1, { private: true }),
      entry(3, { ownerLogin: 'x' }),
      entry(4, { fullName: 'o/renamed' }),
      entry(5, { archived: true }),
      entry(6),
    ];
    expect(diffInventory(prev, next)).toEqual({
      added: ['repo:6'],
      inaccessible: ['repo:2'],
      visibilityChanged: [{ key: 'repo:1', from: 'public', to: 'private' }],
      ownerChanged: ['repo:3'],
      renamed: ['repo:4'],
      stateChanged: ['repo:5'],
    });
  });
});

describe('disclosure is independent of collection and tied to the authorized facts', () => {
  const base = new Map([['repo:1', { private: false, ownerLogin: 'o' }]]);
  it('requires an explicit disclosure allowlist entry and a baseline', () => {
    expect(disclosureFor('repo:1', entry(1), allow([1], []), base)).toEqual({
      disclose: false,
      reason: 'not-allowlisted',
    });
    expect(disclosureFor('repo:1', entry(1), allow([1], [1]), new Map())).toEqual({
      disclose: false,
      reason: 'no-baseline',
    });
    expect(disclosureFor('repo:1', entry(1), allow([1], [1]), base)).toEqual({ disclose: true });
  });
  it('suspends disclosure after visibility change, ownership change or lost access', () => {
    const a = allow([1], [1]);
    expect(disclosureFor('repo:1', entry(1, { private: true }), a, base)).toEqual({
      disclose: false,
      reason: 'visibility-changed',
    });
    expect(disclosureFor('repo:1', entry(1, { ownerLogin: 'other' }), a, base)).toEqual({
      disclose: false,
      reason: 'owner-changed',
    });
    expect(disclosureFor('repo:1', undefined, a, base)).toEqual({
      disclose: false,
      reason: 'inaccessible',
    });
  });
  it('a new accessible source is never authorized automatically', () => {
    const r = effectiveDisclosure(allow([1], [1]), [entry(1), entry(9)], base);
    expect([...r.disclose]).toEqual(['repo:1']);
    expect(r.suspended).toEqual([]);
  });
});

describe('#11: effective permissions', () => {
  it('maps the permission flags and gates collection (never the disclosure)', async () => {
    const { permissionOf, canCollect } = await import('../inventory.js');
    expect(permissionOf({ admin: true, push: true, pull: true })).toBe('admin');
    expect(permissionOf({ admin: false, push: true, pull: true })).toBe('write');
    expect(permissionOf({ pull: true })).toBe('read');
    expect(permissionOf({ admin: false, push: false, pull: false })).toBe('none');
    expect(permissionOf(undefined)).toBe('unknown');
    expect(canCollect(entry(1, { permission: 'none' }))).toBe(false);
    expect(canCollect(entry(1, { permission: 'unknown', private: true }))).toBe(false);
    expect(canCollect(entry(1, { permission: 'unknown', private: false }))).toBe(true);
    expect(canCollect(entry(1, { permission: 'read', private: true }))).toBe(true);
  });
});
