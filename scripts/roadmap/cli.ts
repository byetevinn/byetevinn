import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { format, resolveConfig } from 'prettier';
import { renderBurndownSvg, renderBurnupSvg } from './charts.js';
import { renderRoadmapMarkdown } from './markdown.js';
import type { RoadmapConfig } from './schema.js';
import { applyIssueSync, fetchCompactIssues } from './sync.js';
import { validateRoadmapConfig } from './validate.js';

const ROOT = resolve(import.meta.dirname, '../..');
const CONFIG_PATH = resolve(ROOT, 'docs/governance/roadmap-config.json');
const ROADMAP_MD_PATH = resolve(ROOT, 'docs/roadmap.md');
const BURNUP_PATH = resolve(ROOT, 'docs/governance/roadmap-burnup.svg');
const BURNDOWN_PATH = resolve(ROOT, 'docs/governance/roadmap-burndown.svg');

function loadConfig(): unknown {
  return JSON.parse(readFileSync(CONFIG_PATH, 'utf8'));
}

function writeIfChanged(path: string, content: string): boolean {
  if (existsSync(path) && readFileSync(path, 'utf8') === content) return false;
  const tmp = join(dirname(path), `.tmp-${process.pid}-${Date.now()}`);
  writeFileSync(tmp, content, 'utf8');
  renameSync(tmp, path);
  return true;
}

async function expectedArtifacts(
  config: RoadmapConfig,
  summary: ReturnType<typeof validateRoadmapConfig>['summary'],
) {
  const prettierCfg = (await resolveConfig(ROADMAP_MD_PATH)) ?? {};
  const md = await format(renderRoadmapMarkdown(config, summary), {
    ...prettierCfg,
    filepath: ROADMAP_MD_PATH,
  });
  return [
    {
      name: 'docs/governance/roadmap-burnup.svg',
      path: BURNUP_PATH,
      content: renderBurnupSvg(config.snapshots),
    },
    {
      name: 'docs/governance/roadmap-burndown.svg',
      path: BURNDOWN_PATH,
      content: renderBurndownSvg(config.snapshots),
    },
    {
      name: 'docs/roadmap.md',
      path: ROADMAP_MD_PATH,
      content: md,
    },
  ];
}

async function runValidate(): Promise<void> {
  const { config, summary, errors } = validateRoadmapConfig(loadConfig());
  for (const art of await expectedArtifacts(config, summary)) {
    if (!existsSync(art.path) || readFileSync(art.path, 'utf8') !== art.content) {
      errors.push(`Drift detectado em ${art.name} (execute pnpm roadmap:sync)`);
    }
  }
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

async function runSync(): Promise<void> {
  const raw = JSON.parse(readFileSync(CONFIG_PATH, 'utf8')) as RoadmapConfig;
  const rows = fetchCompactIssues(raw.repository);
  const { config: synced } = applyIssueSync(raw, rows, new Date().toISOString());

  const { config, summary, errors } = validateRoadmapConfig(synced);
  if (errors.length > 0) {
    console.error('Erros após sync:', errors.join('; '));
    process.exit(1);
  }
  let writes = 0;
  if (writeIfChanged(CONFIG_PATH, JSON.stringify(config, null, 2) + '\n')) writes++;
  for (const art of await expectedArtifacts(config, summary)) {
    if (writeIfChanged(art.path, art.content)) writes++;
  }
  console.log(
    `roadmap:sync OK (${summary.donePoints}/${summary.totalPoints} SP = ${summary.percent.toFixed(2)}%, ${summary.doneDeliveries}/${summary.totalDeliveries} entregas, ${writes} arquivos atualizados)`,
  );
}

const cmd = process.argv[2] ?? 'status';
if (cmd === 'validate') await runValidate();
else if (cmd === 'status') runStatus();
else if (cmd === 'sync') await runSync();
else {
  console.error(`Comando desconhecido: ${cmd}. Use: status | validate | sync`);
  process.exit(1);
}
