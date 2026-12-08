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
const CLASSIFIER_VERSION = '1.0.0';
const NON_CACHEABLE_COMMANDS = new Set(['full', 'release']);
const BASE_CONFIG_FILES = [
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'package.json',
  'tsconfig.json',
  'tsconfig.base.json',
  'vitest.config.ts',
];

function gitCapture(args: string[], root: string): string | null {
  try {
    return execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null;
  }
}

/**
 * Computes a fail-closed SHA-256 fingerprint covering runtime, HEAD, git index/status,
 * global configs, and relevant file contents. Returns `null` if git/file inspection fails.
 */
export function computeInputFingerprint(
  root: string,
  command: string,
  relevantPaths: readonly string[],
): string | null {
  if (NON_CACHEABLE_COMMANDS.has(command)) return null;

  const head = gitCapture(['rev-parse', 'HEAD'], root);
  const baseMain = gitCapture(['rev-parse', '--verify', 'origin/main'], root) ?? '';
  const status = gitCapture(['status', '--porcelain=v1', '-z'], root);
  const lsTree = gitCapture(['ls-files', '-s', '-z'], root);
  if (head === null || status === null || lsTree === null) return null;

  const hash = createHash('sha256');
  hash.update(
    `${command}\0${CLASSIFIER_VERSION}\0${process.version}\0${process.platform}\0${process.arch}\0`,
  );
  hash.update(`${head.trim()}\0${baseMain.trim()}\0${status}\0${lsTree}\0`);

  const files = [...new Set([...BASE_CONFIG_FILES, ...relevantPaths])].sort();
  for (const rel of files) {
    hash.update(`FILE:${rel}\0`);
    const abs = join(root, rel);
    if (existsSync(abs)) {
      try {
        hash.update(readFileSync(abs));
      } catch {
        return null;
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
  fingerprint: string | null,
): EvidenceReceipt | null {
  if (
    !fingerprint ||
    NON_CACHEABLE_COMMANDS.has(command) ||
    process.env['CI'] === 'true' ||
    process.env['BYETEVINN_NO_CACHE'] === '1'
  ) {
    return null;
  }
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
  fingerprint: string | null,
  durationMs: number,
): void {
  if (!fingerprint || NON_CACHEABLE_COMMANDS.has(command) || process.env['CI'] === 'true') return;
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
