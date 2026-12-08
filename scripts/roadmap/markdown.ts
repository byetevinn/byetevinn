import type { RoadmapConfig } from './schema.js';
import type { RoadmapSummary } from './validate.js';

const fmtPct = (n: number) => n.toFixed(2).replace('.', ',');

export function renderRoadmapMarkdown(config: RoadmapConfig, summary: RoadmapSummary): string {
  const latest = config.snapshots[config.snapshots.length - 1]!;
  const lines: string[] = [
    '# Roadmap — Engineering Analytics (v2)',
    '',
    'Fonte de verdade de execução: epic [#1](https://github.com/byetevinn/byetevinn/issues/1), escopo cumulativo `v1.0.0`, milestones por versão, Relationships nativos e configuração versionada [roadmap-config.json](governance/roadmap-config.json).',
    '',
    '## Progresso formal (Roadmap v2)',
    '',
    `- **Progresso ponderado atual**: **${fmtPct(summary.percent)}%** (**${summary.donePoints} / ${summary.totalPoints} SP** Fibonacci; **${summary.doneDeliveries}/${summary.totalDeliveries}** entregas formalmente aceitas; **${summary.remainingPoints} SP** restantes).`,
    `- **Baseline histórica v1 (preservada para referência)**: **${fmtPct(config.historicalV1Baseline.percent)}%** (${config.historicalV1Baseline.completed}/${config.historicalV1Baseline.total}). ${config.historicalV1Baseline.note}`,
    `- **Estrutura verificada**: **${config.items.length}** issues totais (incluindo epic #1 e histórico transversal fora do denominador), **${summary.subIssuesCount}** sub-issues diretas de #1 e **${summary.blockedByEdgesCount}** relações \`blocked_by\` acíclicas.`,
    `- **Status reconciliados (estado GitHub e fallback versionado para campos nativos indisponíveis)**: ${Object.entries(
      summary.statusCounts,
    )
      .map(([k, v]) => `${k}: **${v}**`)
      .join(' · ')}.`,
    '',
    ...(config.releases?.length
      ? [
          '## Progresso por versão',
          '',
          'Escopo de cada versão, não comprovação de release. DEVOPS tem esforço separado do denominador V1. [Política de versionamento](governance/versioning.md).',
          '',
          '| Versão | Entrega | Issues aceitas | Esforço DEVOPS |',
          '| --- | --- | ---: | ---: |',
          ...config.releases.map((r) => {
            const done = config.items.filter(
              (i) =>
                r.issues.includes(i.number) &&
                i.state === 'closed' &&
                i.stateReason === 'completed',
            ).length;
            return `| [${r.version}](https://github.com/byetevinn/byetevinn/milestone/${r.milestone}) | ${r.title} | ${done}/${r.issues.length} | ${r.estimatedPoints ?? '—'} |`;
          }),
          '',
        ]
      : []),
    '## Visão por onda',
    '',
    '| Onda | Entregas | Aceitas | Pontos (SP) | Concluídos (SP) |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...summary.byWave.map(
      (w) =>
        `| Wave ${String(w.wave).padStart(2, '0')} | ${w.deliveries} | ${w.doneDeliveries} | ${w.totalPoints} | ${w.donePoints} |`,
    ),
    '',
    `## Entregas ponderadas (${summary.totalDeliveries} itens no denominador)`,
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
    ...config.items
      .filter((i) => !i.includedInDenominator)
      .map((i) => {
        const deps =
          i.blockedBy.length > 0 ? `; deps: ${i.blockedBy.map((d) => `#${d}`).join(', ')}` : '';
        return `- **#${i.number}** — ${i.title} (\`${i.nativeStatus}\`${deps}).`;
      }),
    '',
    '## Caminho crítico e dependências principais',
    '',
    ...(config.items.some((i) => i.number === 243)
      ? [
          'A20 — [plano mestre de conclusão](product/a20-execution-plan.md), [regras aprovadas](product/v1-business-rules.md) e [aceite](product/v1-acceptance.md). Nove subtarefas de #32, sem SP adicionais; #175 permanece evolução futura.',
        ]
      : []),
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
    '  I26["#26 Atividade"] --> I162["#162 Comparação multidimensional"]',
    '  I28["#28 Exportação e navegação"] --> I162',
    '  I134 --> I162',
    '  I162 --> I32',
    ...config.items
      .filter((i) => i.parent === 32)
      .flatMap((i) => [
        `  I${i.number}["#${i.number} ${i.number >= 253 ? `DEVOPS-${String(i.number - 252).padStart(2, '0')}` : `A20.${String(i.number - 242).padStart(2, '0')}`}"]`,
        ...i.blockedBy.map((d) => `  I${d} --> I${i.number}`),
      ]),
    ...(config.items.some((i) => i.number === 251) ? ['  I251 --> I32'] : []),
    '  I32 --> I33["#33 Release v1.0.0"]',
    '```',
    '',
    '## Burnup / Burndown e alterações de escopo',
    '',
    `Última observação em **${latest.date}**: **${latest.totalPoints} SP** totais, **${latest.donePoints} SP** concluídos, **${latest.remainingPoints} SP** restantes. Com apenas ${config.snapshots.length} ponto observado, não há série histórica de tendência nem curva ideal/prazo aprovado.`,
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
    '1. **#7** — Definir autorização por fonte/finalidade e credenciais de produção (`docs/security/auth.md`); coleta local própria não autoriza publicação ou terceiros.',
    '2. **#9** — Escolher a licença do projeto.',
    '3. **#20** — Confirmar dados/conteúdo profissional público.',
    '4. **#32 e #33** — Homologação final, comprovação operacional da automação e release `v1.0.0`.',
    '',
    '## Consolidação técnica e ampliação do escopo',
    '',
    'Consultar estados, PRs e dependências da tabela acima. Comparação existente permanece na #26/#28; dados locais na #134; evolução multidimensional na #162. A homologação global #32 sucede o aceite individual. A20 exige validação da produção existente, sem declarar aceite antes das evidências.',
  );

  return lines.join('\n') + '\n';
}
