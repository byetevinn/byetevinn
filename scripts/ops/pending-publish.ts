import { parseArgs } from 'node:util';
import { openStateFs, sha256 } from '../../packages/storage/src/index.js';

/**
 * Checks `state.sqlite` for an uncompleted publication (open `pending.json` or an approved
 * snapshot that differs from `disclosed.json`) so a no-op collection still recovers failed pushes.
 */
export async function hasPendingPublication(stateDir: string): Promise<boolean> {
  const fs = openStateFs(stateDir, { BYETEVINN_STATE_BACKEND: 'sqlite' });
  try {
    const pending = await fs.read('published/pending.json');
    if (pending !== null) return true;
    const approved = await fs.read('published/approved.json');
    if (approved === null) return false;
    const disclosed = await fs.read('published/disclosed.json');
    if (disclosed === null) return true;
    return sha256(approved) !== sha256(disclosed);
  } finally {
    await fs.close?.();
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values } = parseArgs({ options: { 'state-dir': { type: 'string' } } });
  if (!values['state-dir']) {
    console.error('pending-publish: --state-dir is required');
    process.exit(64);
  }
  const pending = await hasPendingPublication(values['state-dir']);
  console.log(JSON.stringify({ pending }));
}
