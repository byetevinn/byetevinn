/** Invariants of the `collect-publish` template that a generic safety check cannot see (#29/#30). */
export function checkCollectPublish(name: string, text: string): string[] {
  const problems: string[] = [];
  const bad = (m: string): number => problems.push(`${name}: ${m}`);
  if (!/- cron: '2-57\/5 \* \* \* \*'/.test(text)) bad('sync cron must be 2-57/5 * * * *');
  if (!/- cron: '17 3 \* \* \*'/.test(text)) bad('daily reconcile cron missing');
  if (/continue-on-error:\s*true/.test(text)) bad('continue-on-error would mask real failures');
  const timeout = /timeout-minutes:\s*(\d+)/.exec(text);
  // The storage lease (30 min) must outlive the job; the job must stay under it.
  if (!timeout || Number(timeout[1]) > 25)
    bad('timeout-minutes must be set and below the 30 min lease');
  if (!/code=\$\?/.test(text) || !/steps\.collect\.outputs\.code/.test(text))
    bad('collect exit code must be captured and propagated');
  const persist = text.indexOf('Persistir estado privado');
  if (persist === -1 || !/always\(\)/.test(text.slice(persist, persist + 160)))
    bad('private state (partial checkpoints) must be persisted with always()');
  if (!/--phase begin/.test(text) || !/--phase push/.test(text))
    bad('publication must register the intent before pushing (--phase begin / push)');
  if (text.indexOf('--phase begin') > text.indexOf('--phase push'))
    bad('intent must precede the push');
  if (!/Persistir divulga[cç][aã]o confirmada/.test(text))
    bad('disclosure must be persisted after the push');
  if (/git add -A(?! -- \. ':\(exclude\)lock')/.test(text))
    bad("state persistence must exclude the local lease (git add -A -- . ':(exclude)lock')");
  if (/pnpm install(?!.*--ignore-scripts)/.test(text)) bad('install must use --ignore-scripts');
  if (!/environment:\s*production/.test(text)) bad('must run in the production environment');
  if (!/cancel-in-progress:\s*false/.test(text)) bad('must never cancel an in-progress run');
  return problems;
}
