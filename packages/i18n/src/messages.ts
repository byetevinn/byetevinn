import type { MetricId } from '@byetevinn/contracts';

export const LANGS = ['en', 'pt-BR'] as const;
export type Lang = (typeof LANGS)[number];

export const METRIC_LABELS: Record<MetricId, { en: string; 'pt-BR': string }> = {
  officialContributions: { en: 'Contributions', 'pt-BR': 'Contribuições' },
  commitsObserved: { en: 'Commits', 'pt-BR': 'Commits' },
  prsCreated: { en: 'PRs created', 'pt-BR': 'PRs criados' },
  prsMergedAuthored: { en: 'Authored PRs merged', 'pt-BR': 'PRs autorais integrados' },
  prsMergedByMe: { en: 'PRs merged by me', 'pt-BR': 'PRs integrados por mim' },
  prsClosedUnmerged: { en: 'PRs closed unmerged', 'pt-BR': 'PRs fechados sem merge' },
  issuesCreated: { en: 'Issues created', 'pt-BR': 'Issues criadas' },
  issuesClosedAuthored: { en: 'Authored issues closed', 'pt-BR': 'Issues autorais fechadas' },
  issuesClosedByMe: { en: 'Issues closed by me', 'pt-BR': 'Issues fechadas por mim' },
  reviewsSubmitted: { en: 'Reviews', 'pt-BR': 'Revisões' },
  linesAdded: { en: 'Lines added', 'pt-BR': 'Linhas adicionadas' },
  linesRemoved: { en: 'Lines removed', 'pt-BR': 'Linhas removidas' },
  linesModified: { en: 'Lines modified', 'pt-BR': 'Linhas modificadas' },
  netGrowth: { en: 'Net growth', 'pt-BR': 'Crescimento líquido' },
  rawVolume: { en: 'Raw volume', 'pt-BR': 'Volume bruto' },
  adjustedVolume: { en: 'Adjusted volume', 'pt-BR': 'Volume ajustado' },
  excludedVolume: { en: 'Excluded volume', 'pt-BR': 'Volume excluído' },
  activeDays: { en: 'Active days', 'pt-BR': 'Dias ativos' },
  currentStreak: { en: 'Current streak', 'pt-BR': 'Sequência atual' },
  longestStreak: { en: 'Longest streak', 'pt-BR': 'Maior sequência' },
  avgContributionsPerDay: { en: 'Contributions per day', 'pt-BR': 'Contribuições por dia' },
  avgCommitsPerActiveDay: { en: 'Commits per active day', 'pt-BR': 'Commits por dia ativo' },
  avgPrsPerWeek: { en: 'PRs per week', 'pt-BR': 'PRs por semana' },
  mergeRate: { en: 'Merge rate (cohort)', 'pt-BR': 'Taxa de integração (coorte)' },
  medianPrCycleSeconds: { en: 'Median time to merge', 'pt-BR': 'Tempo mediano até o merge' },
  medianIssueResolutionSeconds: {
    en: 'Median issue resolution',
    'pt-BR': 'Resolução mediana de issues',
  },
};

type Dict = Record<string, string>;

const en: Dict = {
  'app.title': 'Engineering Analytics',
  'app.preview': 'PREVIEW · synthetic data, not real metrics',
  'nav.overview': 'Overview',
  'nav.explorer': 'Activity explorer',
  'nav.code': 'Code analytics',
  'nav.records': 'Records & history',
  'nav.languages': 'Languages',
  'nav.methodology': 'Methodology',
  'status.observed': 'Observed',
  'status.zero': 'Zero observed',
  'status.partial': 'Partial (period in progress)',
  'status.incomplete': 'Incomplete (lower bound)',
  'status.unavailable': 'Unavailable',
  'status.suppressed': 'Suppressed (privacy)',
  'status.future': 'Future',
  'sync.ok': 'Up to date',
  'sync.partial': 'Partially updated',
  'sync.failed': 'Last attempt failed',
  'sync.never': 'Never synchronized',
  'sync.stale': 'Outdated',
  'sync.lastFull': 'Last fully successful query',
  'sync.lastChange': 'Last data change',
  'sync.target': 'Target check interval: 5 minutes (best effort, not a guarantee).',
  'period.last30': 'Last 30 days',
  'period.last365': 'Last 365 days',
  'period.history': 'Collected history',
  'period.month': 'Month',
  'period.year': 'Year',
  'period.day': 'Day',
  'coverage.title': 'Coverage and limits',
  'coverage.complete': 'Complete',
  'coverage.partial': 'Partial',
  'coverage.unavailable': 'Unavailable',
  'limit.default-branch-only': 'Default branch only',
  'limit.official-scope-unverified': 'Official calendar scope not verified',
  'granularity.day': 'Daily granularity',
  'granularity.unavailable': 'Daily data is not published for this dataset.',
  'granularity.not-authorized': 'Daily data is not authorized for this dataset.',
  'granularity.suppressed': 'Daily data is suppressed by the privacy policy.',
  'chart.bar': 'Bars',
  'chart.line': 'Line',
  'chart.table': 'Table',
  'chart.noData': 'No data for this selection.',
  'compare.title': 'Comparison',
  'compare.incomparable': 'Not comparable',
  'compare.reason.partial-period': 'a period is still in progress',
  'compare.reason.different-duration': 'the periods have different lengths',
  'compare.reason.not-observed': 'a value is unavailable, incomplete or suppressed',
  'compare.reason.missing-period': 'a period is not published',
  'compare.reason.future-period': 'a period is in the future',
  'records.title': 'Personal records',
  'records.collectedHistory': 'Collected history (not a career record)',
  'records.ties': 'tied periods',
  'records.incomplete': 'Lower bound: coverage is incomplete',
  'languages.repository': 'Languages present in repositories (bytes)',
  'languages.changes': 'Languages of authored changes (modified lines)',
  'languages.note': 'Different units: shares are not comparable and do not measure proficiency.',
  'export.csv': 'Export CSV',
  'export.json': 'Export JSON',
  'theme.light': 'Light',
  'theme.dark': 'Dark',
  'lang.switch': 'Language',
  'state.loading': 'Loading data…',
  'state.error': 'Could not load a valid dataset.',
  'state.empty': 'No data yet.',
  'state.stale': 'This data may be out of date.',
  'method.body':
    'Counts follow the documented methodology: observed zero, unavailable, incomplete, partial and suppressed values are always distinct. Code metrics are not a measure of quality, productivity or effort.',
  'svg.overview': 'Last 30 days',
  'svg.monthlyPrs': 'Pull requests per month',
  'svg.created': 'Created',
  'svg.merged': 'Merged',
  'svg.partialMonth': 'month in progress',
  'svg.unavailable': 'n/a',
  'svg.alt.overview': 'Engineering activity indicators for the last 30 days',
  'svg.alt.monthly': 'Bar chart of pull requests created and merged per month',
  'svg.alt.status': 'Synchronization status',
  'svg.banner.alt': 'Build. Ship. Repeat. Connected systems banner',
  'banner.tagline': 'Software Engineer & Tech Entrepreneur',
  'banner.slogan': 'Build. Ship. Repeat.',
  'svg.analytics': 'Engineering analytics',
  'svg.section.activity': 'Activity',
  'svg.section.delivery': 'Delivery',
  'svg.section.code': 'Code (adjusted by methodology filters)',
  'svg.section.records': 'Personal records (collected history)',
  'svg.section.yearly': 'Annual history',
  'svg.section.languages': 'Languages',
  'svg.alt.analytics':
    'Detailed engineering analytics: activity, delivery, code, records, languages and synchronization status',
};

const pt: Dict = {
  'app.title': 'Engineering Analytics',
  'app.preview': 'PRÉVIA · dados sintéticos, não são métricas reais',
  'nav.overview': 'Visão geral',
  'nav.explorer': 'Explorar atividade',
  'nav.code': 'Métricas de código',
  'nav.records': 'Recordes e histórico',
  'nav.languages': 'Linguagens',
  'nav.methodology': 'Metodologia',
  'status.observed': 'Observado',
  'status.zero': 'Zero observado',
  'status.partial': 'Parcial (período em andamento)',
  'status.incomplete': 'Incompleto (limite inferior)',
  'status.unavailable': 'Indisponível',
  'status.suppressed': 'Suprimido (privacidade)',
  'status.future': 'Futuro',
  'sync.ok': 'Atualizado',
  'sync.partial': 'Atualização parcial',
  'sync.failed': 'Última tentativa falhou',
  'sync.never': 'Nunca sincronizado',
  'sync.stale': 'Desatualizado',
  'sync.lastFull': 'Última consulta totalmente bem-sucedida',
  'sync.lastChange': 'Última alteração dos dados',
  'sync.target': 'Meta de verificação: 5 minutos (melhor esforço, sem garantia).',
  'period.last30': 'Últimos 30 dias',
  'period.last365': 'Últimos 365 dias',
  'period.history': 'Histórico coletado',
  'period.month': 'Mês',
  'period.year': 'Ano',
  'period.day': 'Dia',
  'coverage.title': 'Cobertura e limites',
  'coverage.complete': 'Completa',
  'coverage.partial': 'Parcial',
  'coverage.unavailable': 'Indisponível',
  'limit.default-branch-only': 'Somente a branch padrão',
  'limit.official-scope-unverified': 'Escopo do calendário oficial não verificado',
  'granularity.day': 'Granularidade diária',
  'granularity.unavailable': 'Dados diários não são publicados neste dataset.',
  'granularity.not-authorized': 'Dados diários não estão autorizados neste dataset.',
  'granularity.suppressed': 'Dados diários suprimidos pela política de privacidade.',
  'chart.bar': 'Barras',
  'chart.line': 'Linha',
  'chart.table': 'Tabela',
  'chart.noData': 'Sem dados para esta seleção.',
  'compare.title': 'Comparação',
  'compare.incomparable': 'Não comparável',
  'compare.reason.partial-period': 'um período ainda está em andamento',
  'compare.reason.different-duration': 'os períodos têm durações diferentes',
  'compare.reason.not-observed': 'um valor está indisponível, incompleto ou suprimido',
  'compare.reason.missing-period': 'um período não está publicado',
  'compare.reason.future-period': 'um período está no futuro',
  'records.title': 'Recordes pessoais',
  'records.collectedHistory': 'Histórico coletado (não é recorde de carreira)',
  'records.ties': 'períodos empatados',
  'records.incomplete': 'Limite inferior: cobertura incompleta',
  'languages.repository': 'Linguagens presentes nos repositórios (bytes)',
  'languages.changes': 'Linguagens das alterações autorais (linhas modificadas)',
  'languages.note':
    'Unidades diferentes: as participações não são comparáveis e não medem proficiência.',
  'export.csv': 'Exportar CSV',
  'export.json': 'Exportar JSON',
  'theme.light': 'Claro',
  'theme.dark': 'Escuro',
  'lang.switch': 'Idioma',
  'state.loading': 'Carregando dados…',
  'state.error': 'Não foi possível carregar um dataset válido.',
  'state.empty': 'Ainda não há dados.',
  'state.stale': 'Estes dados podem estar desatualizados.',
  'method.body':
    'As contagens seguem a metodologia documentada: zero observado, indisponível, incompleto, parcial e suprimido são sempre distintos. Métricas de código não medem qualidade, produtividade nem esforço.',
  'svg.overview': 'Últimos 30 dias',
  'svg.monthlyPrs': 'Pull requests por mês',
  'svg.created': 'Criados',
  'svg.merged': 'Integrados',
  'svg.partialMonth': 'mês em andamento',
  'svg.unavailable': 'n/d',
  'svg.alt.overview': 'Indicadores de atividade de engenharia dos últimos 30 dias',
  'svg.alt.monthly': 'Gráfico de barras de pull requests criados e integrados por mês',
  'svg.alt.status': 'Estado da sincronização',
  'svg.banner.alt': 'Banner Build. Ship. Repeat. com sistemas conectados',
  'banner.tagline': 'Software Engineer & Tech Entrepreneur',
  'banner.slogan': 'Build. Ship. Repeat.',
  'svg.analytics': 'Analytics de engenharia',
  'svg.section.activity': 'Atividade',
  'svg.section.delivery': 'Entrega',
  'svg.section.code': 'Código (ajustado pelos filtros da metodologia)',
  'svg.section.records': 'Recordes pessoais (histórico coletado)',
  'svg.section.yearly': 'Histórico anual',
  'svg.section.languages': 'Linguagens',
  'svg.alt.analytics':
    'Analytics detalhado de engenharia: atividade, entrega, código, recordes, linguagens e estado da sincronização',
};

export const MESSAGES: Record<Lang, Dict> = { en, 'pt-BR': pt };

export function t(lang: Lang, key: string): string {
  return MESSAGES[lang][key] ?? MESSAGES.en[key] ?? key;
}

export const metricLabel = (lang: Lang, id: MetricId): string => METRIC_LABELS[id][lang];

/** Localized number: grouping and decimals follow the language; never rounds integers. */
export function formatNumber(lang: Lang, value: number, digits = 0): string {
  return new Intl.NumberFormat(lang, {
    maximumFractionDigits: digits,
    minimumFractionDigits: 0,
  }).format(value);
}

/** Duration in seconds as a short localized text (e.g. `2d 3h`). */
export function formatDuration(lang: Lang, seconds: number): string {
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const unit = lang === 'en' ? { d: 'd', h: 'h', m: 'min' } : { d: 'd', h: 'h', m: 'min' };
  if (d > 0) return `${d}${unit.d} ${h}${unit.h}`;
  if (h > 0) return `${h}${unit.h} ${m}${unit.m}`;
  return `${m}${unit.m}`;
}

/** UTC timestamp shown in America/Sao_Paulo with the zone identified. */
export function formatTimestamp(lang: Lang, iso: string): string {
  const f = new Intl.DateTimeFormat(lang, {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'medium',
    timeStyle: 'short',
  });
  return `${f.format(new Date(iso))} (BRT)`;
}
