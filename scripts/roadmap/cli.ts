import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderBurndownSvg, renderBurnupSvg } from './charts.js';
import { renderRoadmapMarkdown } from './markdown.js';
import type { RoadmapConfig } from './schema.js';
import { validateRoadmapConfig } from './validate.js';

const ROOT = resolve(import.meta.dirname, '../..');
const CONFIG_PATH = resolve(ROOT, 'docs/governance/roadmap-config.json');
const ROADMAP_MD_PATH = resolve(ROOT, 'docs/roadmap.md');
const BURNUP_PATH = resolve(ROOT, 'docs/governance/roadmap-burnup.svg');
const BURNDOWN_PATH = resolve(ROOT, 'docs/governance/roadmap-burndown.svg');

function loadConfig(): unknown {
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
}

function runValidate(): void {
  const { summary, errors } = validateRoadmapConfig(loadConfig());
  if (errors.length > 0) {
    console.error('Erros de validação do roadmap:');
    for (const e of errors) console.error(`- ${e}`);
    process.exit(1);
  }
  console.log(
    `roadmap:validate OK (${summary.donePoints}/${summary.totalPoints} SP = ${summary.percent.toFixed(2)}%, ${summary.doneDeliveries}/${summary.totalDeliveries} entregas, ${summary.subIssuesCount} sub-issues, ${summary.blockedByEdgesCount} blocked_by)`,
  );
}

function runStatus(): void {
  const { config, summary, errors } = validateRoadmapConfig(loadConfig());
  if (errors.length > 0) {
    console.error('Configuração com divergências:', errors.join('; '));
    process.exit(1);
  }
  console.log(`Roadmap v2 — ${config.repository} (${config.milestone})`);
  console.log(
    `Progresso formal: ${summary.percent.toFixed(2)}% (${summary.donePoints}/${summary.totalPoints} SP, ${summary.doneDeliveries}/${summary.totalDeliveries} entregas, ${summary.remainingPoints} SP restantes)`,
  );
  console.log(
    `Baseline histórica v1: ${config.historicalV1Baseline.percent.toFixed(2)}% (${config.historicalV1Baseline.completed}/${config.historicalV1Baseline.total})`,
  );
  console.log('Por onda:');
  for (const w of summary.byWave) {
    console.log(
      `  Wave ${String(w.wave).padStart(2, '0')}: ${w.donePoints}/${w.totalPoints} SP (${w.doneDeliveries}/${w.deliveries} entregas)`,
    );
  }
}

interface GhIssueRow {
  number: number;
  state: 'open' | 'closed';
  stateReason?: 'completed' | 'not_planned' | 'duplicate' | 'reopened' | null;
  state_reason?: 'completed' | 'not_planned' | 'duplicate' | 'reopened' | null;
  labels?: Array<{ name: string }>;
  pull_request?: unknown;
}

function runSync(): void {
  const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as RoadmapConfig;
  const out = execFileSync(
    'gh',
    [
      'api',
      '--paginate',
      '-H',
      'X-GitHub-Api-Version: 2026-03-10',
      `/repos/${raw.repository}/issues?state=all&per_page=100`,
    ],
    { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 },
  );
  // gh --paginate may emit concatenated JSON arrays; parse via jq-free bracket split or JSON lines
  const pages = JSON.parse(`[${out.replace(/\]\s*\[/g, ',')}]`).flat() as GhIssueRow[];
  const byNum = new Map(pages.filter((p) => !p.pull_request).map((p) => [p.number, p]));

  for (const item of raw.items) {
    const live = byNum.get(item.number);
    if (!live) continue;
    item.state = live.state;
    item.stateReason = live.state_reason ?? null;
    item.needsMaintainer = (live.labels ?? []).some((l) => l.name === 'needs:maintainer');
    if (live.state === 'closed') {
      item.nativeStatus =
        live.state_reason === 'not_planned'
          ? 'Not planned'
          : live.state_reason === 'duplicate'
            ? 'Duplicate'
            : 'Done';
    }
  }

  const { config, summary, errors } = validateRoadmapConfig(raw);
  if (errors.length > 0) {
    console.error('Erros após sync:', errors.join('; '));
    process.exit(1);
  }
  writeFileSync(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n');
  writeFileSync(BURNUP_PATH, renderBurnupSvg(config.snapshots));
  writeFileSync(BURNDOWN_PATH, renderBurndownSvg(config.snapshots));
  writeFileSync(ROADMAP_MD_PATH, renderRoadmapMarkdown(config, summary));
  console.log('roadmap:sync concluído (arquivos locais atualizados sem mutação remota).');
}

const cmd = process.argv[2] ?? 'status';
if (cmd === 'validate') runValidate();
else if (cmd === 'status') runStatus();
else if (cmd === 'sync') runSync();
else {
  console.error(`Comando desconhecido: ${cmd}. Use: status | validate | sync`);
  process.exit(1);
}
