import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface EvidenceReceipt {
  command: string;
  fingerprint: string;
  passedAt: string;
  durationMs: number;
}

const CACHE_DIR = '.cache/byetevinn-checks';
const BASE_CONFIG_FILES = ['pnpm-lock.yaml', 'package.json', 'tsconfig.json', 'tsconfig.base.json'];

function safeHead(root: string): string {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return 'no-head';
  }
}

export function computeInputFingerprint(
  root: string,
  command: string,
  relevantPaths: readonly string[],
): string {
  const hash = createHash('sha256');
  hash.update(`${command}\0${process.version}\0${process.platform}\0${process.arch}\0`);
  hash.update(`${safeHead(root)}\0`);

  const files = [...new Set([...BASE_CONFIG_FILES, ...relevantPaths])].sort();
  for (const rel of files) {
    hash.update(`FILE:${rel}\0`);
    const abs = join(root, rel);
    if (existsSync(abs)) {
      try {
        hash.update(readFileSync(abs));
      } catch {
        hash.update('UNREADABLE');
      }
    } else {
      hash.update('MISSING');
    }
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function readValidEvidence(
  root: string,
  command: string,
  fingerprint: string,
): EvidenceReceipt | null {
  if (process.env['CI'] === 'true' || process.env['BYETEVINN_NO_CACHE'] === '1') return null;
  const file = join(root, CACHE_DIR, `${command.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
  if (!existsSync(file)) return null;
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as EvidenceReceipt;
    if (parsed.command === command && parsed.fingerprint === fingerprint) return parsed;
    return null;
  } catch {
    return null;
  }
}

export function writeEvidence(
  root: string,
  command: string,
  fingerprint: string,
  durationMs: number,
): void {
  if (process.env['CI'] === 'true') return;
  const dir = join(root, CACHE_DIR);
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${command.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
  const receipt: EvidenceReceipt = {
    command,
    fingerprint,
    passedAt: new Date().toISOString(),
    durationMs,
  };
  writeFileSync(file, `${JSON.stringify(receipt, null, 2)}\n`, 'utf8');
}
