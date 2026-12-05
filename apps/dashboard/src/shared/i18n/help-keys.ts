import type { Lang } from '@byetevinn/i18n';

/** Topics with contextual help; each has a title (t), a short tooltip (s) and a long popover text (l). */
export const HELP_TOPICS = [
  'metrics',
  'granularity',
  'range',
  'compare',
  'mode',
  'status',
  'scope',
  'streak',
  'volume',
  'languages',
  'export',
] as const;

export type HelpTopic = (typeof HELP_TOPICS)[number];

/** Same definitions as docs/data/metrics.md; plain language, no private identifiers. */
export const HELP_KEYS: Record<Lang, Record<string, string>> = {
  en: {
    'help.open': 'Help',
    'help.close': 'Close help',
    'help.metrics.t': 'Metrics: official vs observed',
    'help.metrics.s':
      'Official contributions come from the GitHub calendar; commits, PRs, issues and reviews are observed events.',
    'help.metrics.l':
      'Official contributions and observed events overlap, so they are never added together. PR created, merged and closed describe different states of the same PRs: they are not unique deliveries.',
    'help.granularity.t': 'Granularity',
    'help.granularity.s':
      'Day, month or year cells. Daily cells exist only when the dataset publishes them.',
    'help.granularity.l':
      'A month is never split into days or pro-rated. If daily data is unavailable, the interface says so instead of showing zeros.',
    'help.range.t': 'Range and coverage',
    'help.range.s': 'Only periods fully inside the range are shown; partial overlaps are left out.',
    'help.range.l':
      'The summary tells what you asked for, what is represented and how well it is covered. Periods that cross the boundary are excluded, never estimated.',
    'help.compare.t': 'Comparing A and B',
    'help.compare.s': 'A is compared with B by relative position; Δ = A − B.',
    'help.compare.l':
      'Totals are real. The percentage needs a positive reference total (B): with zero or negative B it is not shown. When the periods last a different number of days, compare the daily averages. An open period (today) is shown as observed, never compared as complete.',
    'help.mode.t': 'Grouped and separate series',
    'help.mode.s':
      'Grouped draws the series together by scale; separate draws one chart per metric.',
    'help.mode.l':
      'Any metrics can be shown in either mode. Nothing is added up: each metric keeps its own series, totals and export. Grouped puts series of the same scale in one chart (for example PRs created and merged, or lines added and removed); metrics with very different scales get their own chart with a labelled axis. Click a legend entry to hide or show a series for now; the selection and the export do not change.',
    'help.status.t': 'Zero, partial, n/a and suppressed',
    'help.status.s': 'Zero is observed. n/a means not available. Partial is an open period.',
    'help.status.l':
      'Zero observed is a real zero and appears on the axis. n/a (unavailable or incomplete) is a gap, never a zero. Partial values belong to a period still open. Suppressed values are hidden by the privacy policy.',
    'help.scope.t': 'Sources and scope',
    'help.scope.s':
      'Each source has its own coverage; the data scope says what the snapshot includes.',
    'help.scope.l':
      'Official contributions and detailed events can cover different sets of sources. A subtotal from one scope is not presented as the total of the account.',
    'help.streak.t': 'Streaks and records',
    'help.streak.s':
      'Current streak counts consecutive active days; the record is the longest ever.',
    'help.streak.l':
      'An active day has any observed activity. An open day without activity does not break the current streak. Ties list every period.',
    'help.volume.t': 'Raw, adjusted and excluded volume',
    'help.volume.s':
      'Adjusted lines exclude generated files; raw includes them; excluded = raw − adjusted.',
    'help.volume.l':
      'Lines modified are additions plus removals after filters (lockfiles, builds, vendor, generated files). A partial diff is a lower bound, not an exact value.',
    'help.languages.t': 'Languages',
    'help.languages.s': 'Share of repository bytes by language; it is not personal proficiency.',
    'help.languages.l':
      'Different bases (repository bytes vs observed changes) use different units and are never added or compared.',
    'help.export.t': 'Export',
    'help.export.s': 'CSV and JSON contain exactly the current selection, with units and coverage.',
    'help.export.l':
      'The export carries the version, the scope and the status of each value. Local-only data never becomes publishable by exporting.',
  },
  'pt-BR': {
    'help.open': 'Ajuda',
    'help.close': 'Fechar ajuda',
    'help.metrics.t': 'Métricas: oficiais e observadas',
    'help.metrics.s':
      'Contribuições oficiais vêm do calendário do GitHub; commits, PRs, issues e reviews são eventos observados.',
    'help.metrics.l':
      'Contribuições oficiais e eventos observados se sobrepõem, por isso nunca são somados. PR criado, integrado e fechado descrevem estados dos mesmos PRs: não são entregas únicas.',
    'help.granularity.t': 'Granularidade',
    'help.granularity.s':
      'Células por dia, mês ou ano. As diárias só existem quando o dataset as publica.',
    'help.granularity.l':
      'Um mês nunca é dividido em dias nem rateado. Se não há dado diário, a interface avisa em vez de mostrar zeros.',
    'help.range.t': 'Intervalo e cobertura',
    'help.range.s':
      'Só aparecem períodos totalmente dentro do intervalo; sobreposições parciais ficam de fora.',
    'help.range.l':
      'O resumo informa o que foi pedido, o que está representado e a cobertura. Períodos que cruzam a fronteira são excluídos, nunca estimados.',
    'help.compare.t': 'Comparando A e B',
    'help.compare.s': 'A é comparado com B pela posição relativa; Δ = A − B.',
    'help.compare.l':
      'Os totais são reais. O percentual exige total de referência (B) positivo: com B zero ou negativo ele não aparece. Se os períodos têm durações diferentes, compare as médias diárias. Período aberto (hoje) aparece como observado, nunca comparado como completo.',
    'help.mode.t': 'Séries agrupadas e separadas',
    'help.mode.s':
      'Agrupadas desenham as séries juntas por escala; separadas desenham um gráfico por métrica.',
    'help.mode.l':
      'Qualquer métrica pode ser vista nos dois modos. Nada é somado: cada métrica mantém sua série, seus totais e sua exportação. Agrupadas põe séries da mesma escala no mesmo gráfico (por exemplo PRs criados e integrados, ou linhas adicionadas e removidas); métricas de escalas muito diferentes ganham gráfico próprio com eixo rotulado. Clique numa entrada da legenda para ocultar ou mostrar a série por ora; a seleção e a exportação não mudam.',
    'help.status.t': 'Zero, parcial, n/d e suprimido',
    'help.status.s': 'Zero é observado. n/d significa indisponível. Parcial é período aberto.',
    'help.status.l':
      'Zero observado é um zero real e aparece no eixo. n/d (indisponível ou incompleto) é lacuna, nunca zero. Valores parciais são de um período ainda aberto. Valores suprimidos são ocultados pela política de privacidade.',
    'help.scope.t': 'Fontes e escopo',
    'help.scope.s': 'Cada fonte tem sua cobertura; o escopo diz o que o snapshot inclui.',
    'help.scope.l':
      'Contribuições oficiais e eventos detalhados podem cobrir conjuntos diferentes de fontes. O subtotal de um escopo não é apresentado como total da conta.',
    'help.streak.t': 'Sequências e recordes',
    'help.streak.s': 'A sequência atual conta dias ativos seguidos; o recorde é a maior de todas.',
    'help.streak.l':
      'Dia ativo é qualquer atividade observada. Um dia aberto sem atividade não quebra a sequência atual. Empates listam todos os períodos.',
    'help.volume.t': 'Volume bruto, ajustado e excluído',
    'help.volume.s':
      'Linhas ajustadas excluem arquivos gerados; bruto os inclui; excluído = bruto − ajustado.',
    'help.volume.l':
      'Linhas modificadas são adições mais remoções após os filtros (lockfiles, builds, vendor, arquivos gerados). Um diff parcial é um limite inferior, não um valor exato.',
    'help.languages.t': 'Linguagens',
    'help.languages.s':
      'Participação em bytes dos repositórios por linguagem; não é proficiência pessoal.',
    'help.languages.l':
      'Bases diferentes (bytes dos repositórios e alterações observadas) têm unidades distintas e nunca são somadas nem comparadas.',
    'help.export.t': 'Exportação',
    'help.export.s': 'CSV e JSON trazem exatamente a seleção atual, com unidades e cobertura.',
    'help.export.l':
      'A exportação leva a versão, o escopo e o estado de cada valor. Dados somente locais nunca se tornam publicáveis ao exportar.',
  },
};
