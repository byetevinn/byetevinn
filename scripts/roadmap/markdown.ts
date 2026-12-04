import type { RoadmapConfig } from './schema.js';
import type { RoadmapSummary } from './validate.js';

const fmtPct = (n: number) => n.toFixed(2).replace('.', ',');

export function renderRoadmapMarkdown(config: RoadmapConfig, summary: RoadmapSummary): string {
  const latest = config.snapshots[config.snapshots.length - 1]!;
  const lines: string[] = [
    '# Roadmap — Engineering Analytics (v2)',
    '',
    'Fonte de verdade de execução: epic [#1](https://github.com/byetevinn/byetevinn/issues/1), milestone `v1.0.0`, Relationships nativos e configuração versionada [roadmap-config.json](governance/roadmap-config.json).',
    '',
    '## Progresso formal (Roadmap v2)',
    '',
    `- **Progresso ponderado atual**: **${fmtPct(summary.percent)}%** (**${summary.donePoints} / ${summary.totalPoints} SP** Fibonacci; **${summary.doneDeliveries}/${summary.totalDeliveries}** entregas formalmente aceitas; **${summary.remainingPoints} SP** restantes).`,
    `- **Baseline histórica v1 (preservada para referência)**: **${fmtPct(config.historicalV1Baseline.percent)}%** (${config.historicalV1Baseline.completed}/${config.historicalV1Baseline.total}). ${config.historicalV1Baseline.note}`,
    `- **Estrutura verificada**: **38** issues totais (#1 epic + 32 EPs #2–#33 + 4 incrementais #131–#134 + #64 histórico transversal fora do denominador), **${summary.subIssuesCount}** sub-issues diretas de #1 e **${summary.blockedByEdgesCount}** relações \`blocked_by\` acíclicas.`,
    `- **Status nativos**: ${Object.entries(summary.statusCounts)
      .map(([k, v]) => `${k}: **${v}**`)
      .join(' · ')}.`,
    '',
    '## Visão por onda',
    '',
    '| Onda | Entregas | Aceitas | Pontos (SP) | Concluídos (SP) |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...summary.byWave.map(
      (w) =>
        `| Wave ${String(w.wave).padStart(2, '0')} | ${w.deliveries} | ${w.doneDeliveries} | ${w.totalPoints} | ${w.donePoints} |`,
    ),
    '',
    '## Entregas ponderadas (36 itens no denominador)',
    '',
    '| Issue | Onda | Tipo | Prioridade | SP | Status nativo | PRs / Notas | Dependências (`blocked_by`) |',
    '| ---: | :---: | --- | :---: | ---: | --- | --- | --- |',
  ];

  for (const item of config.items) {
    if (!item.includedInDenominator) continue;
    const prs = item.prs.length > 0 ? item.prs.map((p) => `#${p}`).join(', ') : '—';
    const deps = item.blockedBy.length > 0 ? item.blockedBy.map((d) => `#${d}`).join(', ') : '—';
    const maint = item.needsMaintainer ? ' (`needs:maintainer`)' : '';
    lines.push(
      `| #${item.number} | W${String(item.wave).padStart(2, '0')} | ${item.type} | ${item.priority} | ${item.weight ?? 0} | ${item.nativeStatus}${maint} | ${prs} | ${deps} |`,
    );
  }

  lines.push(
    '',
    '### Itens fora do denominador',
    '',
    '- **#1** — Epic mestre do roadmap (`In progress`).',
    '- **#64** — Melhoria transversal histórica de estrutura/testes (`Done`, fechada como `completed`, sem alterar denominador).',
    '',
    '## Caminho crítico e dependências principais',
    '',
    '```mermaid',
    'flowchart LR',
    '  I7["#7 Credenciais/Autorização (needs:maintainer)"] --> I3["#3 Viabilidade API"]',
    '  I8["#8 Privacidade"] --> I134["#134 Local Real Preview"]',
    '  I15["#15 Persistência/Backfill"] --> I134',
    '  I16["#16 Motor de Métricas"] --> I132["#132 DateRangePicker"]',
    '  I24["#24 App React/Vite"] --> I131["#131 Design/Layout"]',
    '  I24 --> I132',
    '  I24 --> I133["#133 Identidade Semântica"]',
    '  I9["#9 Licença (needs:maintainer)"] --> I32["#32 Homologação Final"]',
    '  I20["#20 Conteúdo Profissional (needs:maintainer)"] --> I32',
    '  I131 --> I32',
    '  I132 --> I32',
    '  I133 --> I32',
    '  I134 --> I32',
    '  I32 --> I33["#33 Release v1.0.0"]',
    '```',
    '',
    '## Burnup / Burndown e alterações de escopo',
    '',
    `Baseline observada em **${latest.date}**: **${latest.totalPoints} SP** totais, **${latest.donePoints} SP** concluídos, **${latest.remainingPoints} SP** restantes. Com apenas ${config.snapshots.length} ponto observado, não há série histórica de tendência nem curva ideal/prazo aprovado.`,
    '',
    '- ![Roadmap Burnup](governance/roadmap-burnup.svg)',
    '- ![Roadmap Burndown](governance/roadmap-burndown.svg)',
    '',
    '| Data | Total SP | Concluído SP | Restante SP | Entregas | Observação |',
    '| --- | ---: | ---: | ---: | ---: | --- |',
    ...config.snapshots.map(
      (s) =>
        `| ${s.date} | ${s.totalPoints} | ${s.donePoints} | ${s.remainingPoints} | ${s.doneCount}/${s.totalDeliveries} | ${s.note} |`,
    ),
    '',
    '### Histórico de escopo',
    '',
    '| Data | Delta SP | Issues | Motivo |',
    '| --- | ---: | --- | --- |',
    ...config.scopeChanges.map(
      (c) =>
        `| ${c.date} | ${c.deltaPoints >= 0 ? `+${c.deltaPoints}` : c.deltaPoints} | ${c.issues.map((i) => `#${i}`).join(', ')} | ${c.reason} |`,
    ),
    '',
    '## Decisões pendentes do mantenedor (`needs:maintainer` e release gates)',
    '',
    '1. **#7** — Autorizar (ou não) coleta privada e configurar secrets documentados (`docs/security/auth.md`).',
    '2. **#9** — Escolher a licença do projeto.',
    '3. **#20** — Confirmar dados/conteúdo profissional público.',
    '4. **#32 e #33** — Homologação final, ativação de automação (Wave 04 desativada) e release `v1.0.0`.',
    '',
    '## Consolidação técnica recente (Rodada 04.2 — PRs #122–#136)',
    '',
    'Entregas A–K integradas e validadas em ambiente local/sintético (#122–#130, #135, #136); #131–#134 permanecem abertas em `In review` aguardando critérios finais e homologação em #32. Nenhuma ativação de produção; Wave 05 não iniciada.',
  );

  return lines.join('\n') + '\n';
}
