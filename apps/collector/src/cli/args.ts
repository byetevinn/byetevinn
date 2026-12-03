import { parseArgs } from 'node:util';

export type Command = 'sync' | 'backfill' | 'reconcile';

export interface CliArgs {
  command: Command;
  dryRun: boolean;
  fixtures: boolean;
  json: boolean;
  stateDir: string;
  out: string | null;
  from: string | null;
  to: string | null;
  days: number | null;
  budget: number;
  bootstrap: boolean;
  anchorFile: string | null;
  help: boolean;
}

export const USAGE = `Usage: pnpm metrics:<sync|backfill|reconcile> [options]

  --dry-run         run the whole flow on a copy: no state, checkpoint, output or branch changes
  --fixtures        simulate with deterministic synthetic data (never real metrics)
  --state-dir DIR   private state directory (default .private-state, git-ignored)
  --out FILE        write the approved public dataset (JSON) here
  --from YYYY-MM-DD / --to YYYY-MM-DD   range (backfill)
  --days N          window in days (reconcile, default 14)
  --budget N        API request budget for the run (default 500)
  --bootstrap       authorize the FIRST publication (an empty published state otherwise blocks)
  --anchor-file F   durable publication anchor kept outside the state dir (detects loss/rollback)
  --json            machine-readable report
  --help            show this help

Exit codes: 0 complete, 1 error, 2 partial/incomplete coverage, 3 blocked, 64 usage.`;

export class UsageError extends Error {}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export function parseCli(argv: string[]): CliArgs {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      allowPositionals: true,
      options: {
        'dry-run': { type: 'boolean', default: false },
        fixtures: { type: 'boolean', default: false },
        json: { type: 'boolean', default: false },
        'state-dir': { type: 'string', default: '.private-state' },
        out: { type: 'string' },
        from: { type: 'string' },
        to: { type: 'string' },
        days: { type: 'string' },
        budget: { type: 'string', default: '500' },
        bootstrap: { type: 'boolean', default: false },
        'anchor-file': { type: 'string' },
        help: { type: 'boolean', short: 'h', default: false },
      },
    });
  } catch {
    throw new UsageError('invalid option');
  }
  const { values, positionals } = parsed;
  const command = positionals[0];
  if (values.help)
    return {
      command: 'sync',
      dryRun: false,
      fixtures: false,
      json: false,
      stateDir: '',
      out: null,
      from: null,
      to: null,
      days: null,
      budget: 0,
      bootstrap: false,
      anchorFile: null,
      help: true,
    };
  if (command !== 'sync' && command !== 'backfill' && command !== 'reconcile')
    throw new UsageError('unknown command');
  if (positionals.length > 1) throw new UsageError('unexpected argument');
  for (const d of [values.from, values.to])
    if (d !== undefined && (!DATE.test(d) || Number.isNaN(Date.parse(`${d}T00:00:00Z`))))
      throw new UsageError('invalid date');
  if (values.from && values.to && values.from > values.to) throw new UsageError('inverted range');
  const budget = Number(values.budget);
  const days = values.days === undefined ? null : Number(values.days);
  if (!Number.isInteger(budget) || budget < 1 || budget > 100_000)
    throw new UsageError('invalid budget');
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > 3650))
    throw new UsageError('invalid days');
  if (command === 'backfill' && !values.from) throw new UsageError('backfill requires --from');
  return {
    command,
    dryRun: values['dry-run'],
    fixtures: values.fixtures,
    json: values.json,
    stateDir: values['state-dir'],
    out: values.out ?? null,
    from: values.from ?? null,
    to: values.to ?? null,
    days,
    budget,
    bootstrap: values.bootstrap,
    anchorFile: values['anchor-file'] ?? null,
    help: false,
  };
}
