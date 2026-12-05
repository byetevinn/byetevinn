import { describe, expect, it } from 'vitest';
import { syntheticDataset } from '@byetevinn/contracts/fixtures';
import { PrivacyError, publishDataset } from '../../index.js';
import { findLeaks } from '../../../../../scripts/checks/check-privacy.js';

describe('public boundary & canary privacy enforcement (#7)', () => {
  it('blocks localOnly and synthetic datasets from public publication by default', () => {
    const ds = structuredClone(syntheticDataset()) as any;
    expect(() =>
      publishDataset(ds, { authorized: true }, { previous: 'first-publication' }),
    ).toThrow(PrivacyError);

    ds.synthetic = false;
    ds.localOnly = true;
    expect(() =>
      publishDataset(ds, { authorized: true }, { previous: 'first-publication' }),
    ).toThrow(PrivacyError);
  });

  it('rejects canary private identifiers and sqlite paths in dataset fields without leaking them', () => {
    const ds = structuredClone(syntheticDataset()) as any;
    ds.synthetic = false;
    ds.localOnly = false;
    ds.records = [{ id: 'acme/secret-repo', path: '/tmp/state.sqlite-wal', sha: 'd'.repeat(40) }];
    try {
      publishDataset(ds, { authorized: true }, { previous: 'first-publication' });
      throw new Error('expected PrivacyError');
    } catch (e) {
      expect(e).toBeInstanceOf(PrivacyError);
      const err = e as PrivacyError;
      expect(err.message).not.toContain('acme/secret-repo');
      expect(err.message).not.toContain('state.sqlite-wal');
    }
  });

  it('flags forbidden private state filenames in repository checks', () => {
    const hits = findLeaks([
      'state.sqlite',
      'nested/state.sqlite-wal',
      'nested/authorization.json',
      'nested/seal.key',
    ]);
    expect(hits).toHaveLength(4);
    expect(hits.every((h) => h.endsWith('forbidden-private-file'))).toBe(true);
  });
});
