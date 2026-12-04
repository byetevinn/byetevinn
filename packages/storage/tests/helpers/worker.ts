// Child-process worker for REAL concurrency/crash validation (never imported by production code).
import { acquireLock } from '../../src/transactions/lock.js';
import { commitFiles, recover } from '../../src/transactions/txn.js';
import { createNodeFs } from '../../src/filesystem/fs.js';

const [mode, dir, a, b] = process.argv.slice(2) as [string, string, string?, string?];
const fs = createNodeFs(dir);

if (mode === 'lock') {
  try {
    await acquireLock(fs, `w${process.pid}`, () => Number(a));
    console.log('WON');
  } catch {
    console.log('LOCKED');
  }
} else if (mode === 'commit') {
  // keeps committing generations of 12 files until killed; every generation writes the same number in all
  for (let g = Number(a); ; g++) {
    await commitFiles(
      fs,
      Array.from({ length: 12 }, (_, i): [string, string] => [`state/f${i}.json`, `${g}`]),
    );
    if (b === 'once') break;
  }
} else if (mode === 'recover') {
  console.log(await recover(fs));
}
