import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { syntheticFixtures } from '@byetevinn/contracts/fixtures';
import { loadSealedDataset } from '@byetevinn/privacy';
import { renderSelective } from '@byetevinn/svg-renderer';

export interface RenderCliOptions {
  preview: boolean;
  stateDir?: string;
  outDir: string;
}

export function parseRenderArgs(argv: readonly string[]): RenderCliOptions {
  let preview = false;
  let stateDir: string | undefined;
  let outDir: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--preview') preview = true;
    else if (a === '--state' && argv[i + 1]) stateDir = argv[++i];
    else if (a === '--out' && argv[i + 1]) outDir = argv[++i];
  }
  if (!preview && !stateDir) preview = true;
  if (preview && stateDir) throw new Error('Choose either --preview or --state, not both');
  return {
    preview,
    ...(stateDir !== undefined && { stateDir }),
    outDir: outDir ?? (preview ? 'generated/preview' : 'generated/approved'),
  };
}

async function readJson(path: string): Promise<unknown> {
  return JSON.parse(await readFile(path, 'utf8'));
}

export async function runRenderCli(opts: RenderCliOptions): Promise<{
  written: number;
  unchanged: number;
  outDir: string;
}> {
  const outRoot = resolve(opts.outDir);
  const manifestPath = join(outRoot, 'svg-hashes.json');
  let prevHashes: Record<string, string> = {};
  try {
    const raw = await readJson(manifestPath);
    if (raw && typeof raw === 'object' && !Array.isArray(raw))
      prevHashes = raw as Record<string, string>;
  } catch {
    /* first render */
  }

  let res: ReturnType<typeof renderSelective>;
  if (opts.preview) {
    const fx = syntheticFixtures()['full'];
    res = renderSelective(fx, { preview: true }, prevHashes);
  } else {
    const stateRoot = resolve(opts.stateDir!);
    const approved = await readJson(join(stateRoot, 'published/approved.json'));
    const seal = await readJson(join(stateRoot, 'published/seal.json'));
    // Provenance key lives only in the trusted publishing boundary (never in files or arguments).
    const key = process.env['BYETEVINN_SEAL_KEY'];
    if (!key) throw new Error('BYETEVINN_SEAL_KEY is required to render approved snapshots');
    const verified = loadSealedDataset(approved, seal, key);
    res = renderSelective(verified, { preview: false }, prevHashes);
  }

  for (const item of res.changed) {
    const rel = item.path.replace(/^generated\//, '');
    const dest = join(outRoot, rel);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, item.svg, 'utf8');
    prevHashes[item.path] = item.hash;
  }
  if (res.changed.length > 0) {
    await mkdir(outRoot, { recursive: true });
    await writeFile(manifestPath, JSON.stringify(prevHashes, null, 2) + '\n', 'utf8');
  }
  return { written: res.changed.length, unchanged: res.unchanged.length, outDir: outRoot };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const opts = parseRenderArgs(process.argv.slice(2));
  const summary = await runRenderCli(opts);
  process.stdout.write(
    `svg-render (${opts.preview ? 'preview' : 'approved'}): ${summary.written} written, ${summary.unchanged} unchanged -> ${summary.outDir}\n`,
  );
}
