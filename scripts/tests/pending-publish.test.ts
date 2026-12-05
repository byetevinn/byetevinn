import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { openStateFs } from '@byetevinn/storage';
import { hasPendingPublication } from '../ops/pending-publish.js';

describe('hasPendingPublication', () => {
  it('detects pending.json or undisclosed approved.json even when collection is a no-op', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'bv-pending-pub-'));
    try {
      const fs = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs.writeAtomic('published/approved.json', '{"a":1}');
      await fs.close?.();
      expect(await hasPendingPublication(dir)).toBe(true);

      const fs2 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs2.writeAtomic('published/disclosed.json', '{"a":1}');
      await fs2.close?.();
      expect(await hasPendingPublication(dir)).toBe(false);

      const fs3 = openStateFs(dir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
      await fs3.writeAtomic('published/pending.json', '{"tx":"1"}');
      await fs3.close?.();
      expect(await hasPendingPublication(dir)).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
