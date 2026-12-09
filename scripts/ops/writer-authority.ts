import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';
import { inspectPublicationState } from './pending-publish.js';

export const WRITER_AUTHORITY_REL = 'ops/writer-authority.json';

export const WriterAuthoritySchema = z
  .object({
    version: z.literal(1),
    activeWriter: z.enum(['actions', 'wsl']),
    state: z.enum(['active', 'draining']).default('active'),
    generation: z.number().int().min(0),
    updatedAt: z.iso.datetime(),
    updatedBy: z.string().min(1).max(64),
  })
  .strict();

export type WriterAuthority = z.infer<typeof WriterAuthoritySchema>;

export async function readWriterAuthority(stateDir: string): Promise<{
  authority: WriterAuthority;
  exists: boolean;
  corrupted: boolean;
  hasInFlightPublication: boolean;
}> {
  const root = resolve(stateDir);
  const full = join(root, WRITER_AUTHORITY_REL);
  let hasInFlightPublication = false;
  let stateCorrupted = false;
  try {
    const pub = await inspectPublicationState(root);
    hasInFlightPublication = pub.pending || pub.invalidationPending;
  } catch {
    hasInFlightPublication = true;
    stateCorrupted = true;
  }

  if (!existsSync(full)) {
    return {
      authority: {
        version: 1,
        activeWriter: 'actions',
        state: 'active',
        generation: 0,
        updatedAt: '1970-01-01T00:00:00.000Z',
        updatedBy: 'default',
      },
      exists: false,
      corrupted: stateCorrupted,
      hasInFlightPublication,
    };
  }
  try {
    const parsed = WriterAuthoritySchema.parse(JSON.parse(readFileSync(full, 'utf8')));
    return { authority: parsed, exists: true, corrupted: stateCorrupted, hasInFlightPublication };
  } catch {
    return {
      authority: {
        version: 1,
        activeWriter: 'actions',
        state: 'draining',
        generation: 0,
        updatedAt: '1970-01-01T00:00:00.000Z',
        updatedBy: 'corrupted',
      },
      exists: true,
      corrupted: true,
      hasInFlightPublication,
    };
  }
}

export async function writeWriterAuthority(
  stateDir: string,
  target: 'actions' | 'wsl',
  updatedBy: string,
  nowIso: string = new Date().toISOString(),
  opts?: { state?: 'active' | 'draining'; allowInFlight?: boolean },
): Promise<WriterAuthority> {
  const cur = await readWriterAuthority(stateDir);
  if (cur.corrupted) {
    throw new Error('writer-authority-corrupted');
  }
  if (cur.hasInFlightPublication && !opts?.allowInFlight) {
    throw new Error('transfer-blocked:publication-in-flight');
  }
  const nextState = opts?.state ?? 'active';
  const next: WriterAuthority = {
    version: 1,
    activeWriter: nextState === 'draining' ? cur.authority.activeWriter : target,
    state: nextState,
    generation: cur.authority.generation + 1,
    updatedAt: nowIso,
    updatedBy,
  };
  const full = join(resolve(stateDir), WRITER_AUTHORITY_REL);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, `${JSON.stringify(next, null, 2)}\n`, 'utf8');
  return next;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { values, positionals } = parseArgs({
    args: process.argv.slice(2),
    allowPositionals: true,
    options: {
      'state-dir': { type: 'string' },
      expect: { type: 'string' },
      target: { type: 'string' },
      state: { type: 'string', default: 'active' },
      by: { type: 'string', default: 'maintainer' },
      'dry-run': { type: 'boolean', default: false },
    },
  });
  const cmd = positionals[0];
  const stateDir = values['state-dir'];
  if (!stateDir || (cmd !== 'check' && cmd !== 'set')) {
    console.error(
      'Usage: writer-authority.ts <check|set> --state-dir DIR [--expect actions|wsl] [--target actions|wsl]',
    );
    process.exit(64);
  }
  if (cmd === 'check') {
    const res = await readWriterAuthority(stateDir);
    if (res.corrupted) {
      console.error('BLOCKED: writer-authority-invalid');
      process.exit(3);
    }
    const expectWriter = values.expect;
    if (expectWriter !== 'actions' && expectWriter !== 'wsl') process.exit(64);
    if (!values['dry-run']) {
      if (res.authority.state !== 'active') {
        console.error(
          `BLOCKED: writer-authority-state=${res.authority.state} (gen=${res.authority.generation})`,
        );
        process.exit(3);
      }
      if (res.authority.activeWriter !== expectWriter) {
        console.error(
          `BLOCKED: writer-authority=${res.authority.activeWriter} (expected=${expectWriter}, gen=${res.authority.generation})`,
        );
        process.exit(3);
      }
    }
    console.log(JSON.stringify(res.authority));
  } else {
    const target = values.target;
    const state = values.state;
    if (
      (target !== 'actions' && target !== 'wsl') ||
      (state !== 'active' && state !== 'draining')
    ) {
      process.exit(64);
    }
    try {
      const next = await writeWriterAuthority(stateDir, target, values.by, undefined, { state });
      console.log(JSON.stringify(next));
    } catch (e: unknown) {
      console.error(`BLOCKED: ${e instanceof Error ? e.message : 'transfer-failed'}`);
      process.exit(3);
    }
  }
}
