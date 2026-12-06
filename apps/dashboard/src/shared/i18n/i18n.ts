import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { formatNumber, metricLabel, t as sharedT, type Lang } from '@byetevinn/i18n';
import type { MetricId } from '@byetevinn/contracts';
import { DISCLOSURE_KEYS } from './disclosure-keys.js';
import { HELP_KEYS } from './help-keys.js';
import { SERIES_KEYS } from './series-keys.js';
import { PERIOD_KEYS } from './period-keys.js';
import { VISUAL_GROUP_KEYS } from './visual-group-keys.js';

export const DASHBOARD_KEYS: Record<Lang, Record<string, string>> = {
  en: {
    'nav.overview': 'Overview',
    'nav.activity': 'Activity',
    'nav.history': 'History',
    'nav.code': 'Code',
    'nav.languages': 'Languages',
    'nav.methodology': 'Methodology',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'theme.system': 'System',
    'action.refresh': 'Refresh',
    'action.exportCsv': 'Export CSV',
    'action.exportJson': 'Export JSON',
    'chart.bar': 'Bar',
    'chart.line': 'Line',
    'filter.range': 'Range',
    'filter.granularity': 'Granularity',
    'filter.metric': 'Metric',
    'filter.compare': 'Compare',
    'filter.year': 'Year',
    'filter.30d': 'Last 30 days',
    'filter.365d': 'Last 365 days',
    'filter.history': 'Collected history',
    'filter.day': 'Daily',
    'filter.month': 'Monthly',
    'filter.yearGran': 'Annual',
    'filter.none': 'No comparison',
    'filter.prevMonth': 'Current vs previous month',
    'filter.prevYear': 'Current vs previous year',
    'cmp.reason.missing': 'one of the periods has no published data',
    'cmp.reason.history': 'the whole history cannot be compared',
    'cmp.reason.incomplete': 'a period is incomplete',
    'cmp.reason.unavailable': 'the metric is unavailable or suppressed',
    'cmp.reason.duration': 'the periods have different lengths',
    'err.TIMEOUT': 'request timed out',
    'err.NETWORK_ERROR': 'network error',
    'err.SCHEMA_INVALID': 'dataset failed validation',
    'err.SYNTHETIC_REJECTED': 'preview data is not accepted here',
    'err.INVALIDATED': 'dataset invalidated',
    'err.DATASET_NOT_FOUND': 'dataset not found',
    'err.PREVIEW_INVALID': 'preview data is invalid',
    'err.MANIFEST_INVALID': 'snapshot manifest is invalid',
    'err.SNAPSHOT_MISMATCH': 'snapshot files do not match (publication in progress or stale cache)',
    'err.STATUS_MISMATCH': 'status and dataset describe different snapshots',
    'err.HTTP': 'server response',
    'err.unknown': 'unknown error',
    'hist.scope': 'Scope',
    'hist.scopeAll': 'All scopes',
    'hist.value': 'Value',
    'hist.when': 'When',
    'hist.state': 'State',
    'hist.coverage': 'Coverage',
    'ov.period': 'Effective period',
    'ov.coverage': 'Source coverage',
    'ov.noPeriod': 'No published rolling period',
    'hist.calendar': 'Calendar',
    'value.unavailable': 'n/a',
    'records.tiesTruncated': 'More tied periods exist than are listed (earliest shown).',
    'gran.day': 'Day',
    'gran.month': 'Month',
    'gran.year': 'Year',
    'gran.streak': 'Streak',
    'cal.legend': 'Legend',
    'cal.tableAlt': 'Show calendar as a table',
    'cal.basis.activeDays':
      'Active day, as defined by the dataset methodology (any observed activity).',
    'cal.basis.commits':
      'No active-day cells in this dataset: showing commits only, not all activity.',
    'cal.kind.active': 'Active day',
    'cal.kind.none-observed': 'No activity observed',
    'cal.kind.partial': 'Partial day',
    'cal.kind.no-coverage': 'No coverage',
    'cal.kind.unavailable': 'Unavailable',
    'cal.kind.suppressed': 'Suppressed (privacy)',
    'cal.kind.future': 'Future',
    'filter.monthSel': 'Month',
    'filter.custom': 'Custom range',
    'filter.from': 'Start date',
    'filter.to': 'End date',
    'sel.requested': 'Requested period',
    'sel.represented': 'Period represented',
    'sel.coverage': 'Coverage',
    'sel.coverage.exact': 'Complete for the requested period',
    'sel.coverage.partial':
      'Partial: some of the requested period is not covered by published cells',
    'sel.coverage.none': 'No published period fits inside the requested range',
    'sel.issue.invalid_date': 'Invalid date.',
    'sel.issue.inverted_range': 'The start date is after the end date.',
    'sel.issue.future_date': 'The requested period is in the future relative to the snapshot.',
    'sel.issue.missing_year': 'Choose a year.',
    'sel.issue.missing_month': 'Choose a month.',
    'sel.issue.granularity_unavailable':
      'The chosen granularity is not published; showing monthly.',
    'sel.issue.boundary_periods_excluded':
      'Periods only partly inside the range were left out (never pro-rated).',
    'sel.issue.no_covered_period': 'Try a coarser granularity or a wider range.',
    'sync.lastPartial': 'Last partial update (not a full sync)',
    'sync.lastAttempt': 'Last attempt',
    'state.blocked':
      'This dataset was invalidated or access was revoked; the previous snapshot is not shown.',
    'state.loading': 'Loading public engineering analytics…',
    'state.empty': 'No approved public dataset is available yet.',
    'state.error': 'Unable to load public dataset',
    'state.stale': 'Showing cached snapshot; latest refresh failed.',
    'state.preview': 'Synthetic preview mode — not real maintainer metrics.',
    'state.dailyUnavailable': 'Daily granularity is not authorized or unavailable for this scope.',
    'cal.active': 'Active',
    'cal.zero': 'Observed (0)',
    'cal.unavailable': 'No coverage',
    'cal.suppressed': 'Suppressed',
    'cal.future': 'Future',
    'footer.profile': 'GitHub profile README',
    'footer.analytics': 'Engineering analytics report',
    'footer.note': 'Public aggregates only · UTC stored, America/Sao_Paulo displayed',
  },
  'pt-BR': {
    'nav.overview': 'Visão geral',
    'nav.activity': 'Atividade',
    'nav.history': 'Histórico',
    'nav.code': 'Código',
    'nav.languages': 'Linguagens',
    'nav.methodology': 'Metodologia',
    'theme.light': 'Claro',
    'theme.dark': 'Escuro',
    'theme.system': 'Sistema',
    'action.refresh': 'Atualizar',
    'action.exportCsv': 'Exportar CSV',
    'action.exportJson': 'Exportar JSON',
    'chart.bar': 'Barras',
    'chart.line': 'Linhas',
    'filter.range': 'Período',
    'filter.granularity': 'Granularidade',
    'filter.metric': 'Métrica',
    'filter.compare': 'Comparar',
    'filter.year': 'Ano',
    'filter.30d': 'Últimos 30 dias',
    'filter.365d': 'Últimos 365 dias',
    'filter.history': 'Histórico coletado',
    'filter.day': 'Diária',
    'filter.month': 'Mensal',
    'filter.yearGran': 'Anual',
    'filter.none': 'Sem comparação',
    'filter.prevMonth': 'Mês atual vs anterior',
    'filter.prevYear': 'Ano atual vs anterior',
    'cmp.reason.missing': 'um dos períodos não tem dados publicados',
    'cmp.reason.history': 'o histórico inteiro não pode ser comparado',
    'cmp.reason.incomplete': 'um período está incompleto',
    'cmp.reason.unavailable': 'a métrica está indisponível ou suprimida',
    'cmp.reason.duration': 'os períodos têm durações diferentes',
    'err.TIMEOUT': 'tempo esgotado',
    'err.NETWORK_ERROR': 'erro de rede',
    'err.SCHEMA_INVALID': 'o dataset não passou na validação',
    'err.SYNTHETIC_REJECTED': 'dados de prévia não são aceitos aqui',
    'err.INVALIDATED': 'dataset invalidado',
    'err.DATASET_NOT_FOUND': 'dataset não encontrado',
    'err.PREVIEW_INVALID': 'dados de prévia inválidos',
    'err.MANIFEST_INVALID': 'o manifesto do snapshot é inválido',
    'err.SNAPSHOT_MISMATCH':
      'os arquivos do snapshot não coincidem (publicação em andamento ou cache antigo)',
    'err.STATUS_MISMATCH': 'status e dataset descrevem snapshots diferentes',
    'err.HTTP': 'resposta do servidor',
    'err.unknown': 'erro desconhecido',
    'hist.scope': 'Escopo',
    'hist.scopeAll': 'Todos os escopos',
    'hist.value': 'Valor',
    'hist.when': 'Quando',
    'hist.state': 'Estado',
    'hist.coverage': 'Cobertura',
    'ov.period': 'Período efetivo',
    'ov.coverage': 'Cobertura por fonte',
    'ov.noPeriod': 'Nenhum período móvel publicado',
    'hist.calendar': 'Calendário',
    'value.unavailable': 'n/d',
    'records.tiesTruncated':
      'Há mais períodos empatados do que os listados (exibidos os mais antigos).',
    'gran.day': 'Dia',
    'gran.month': 'Mês',
    'gran.year': 'Ano',
    'gran.streak': 'Sequência',
    'cal.legend': 'Legenda',
    'cal.tableAlt': 'Ver calendário como tabela',
    'cal.basis.activeDays':
      'Dia ativo, conforme a metodologia do dataset (qualquer atividade observada).',
    'cal.basis.commits':
      'Este dataset não tem células de dia ativo: exibindo apenas commits, não toda a atividade.',
    'cal.kind.active': 'Dia ativo',
    'cal.kind.none-observed': 'Sem atividade observada',
    'cal.kind.partial': 'Dia parcial',
    'cal.kind.no-coverage': 'Sem cobertura',
    'cal.kind.unavailable': 'Indisponível',
    'cal.kind.suppressed': 'Suprimido (privacidade)',
    'cal.kind.future': 'Futuro',
    'filter.monthSel': 'Mês',
    'filter.custom': 'Intervalo personalizado',
    'filter.from': 'Data inicial',
    'filter.to': 'Data final',
    'sel.requested': 'Período solicitado',
    'sel.represented': 'Período representado',
    'sel.coverage': 'Cobertura',
    'sel.coverage.exact': 'Completa para o período solicitado',
    'sel.coverage.partial': 'Parcial: parte do período solicitado não tem células publicadas',
    'sel.coverage.none': 'Nenhum período publicado cabe no intervalo solicitado',
    'sel.issue.invalid_date': 'Data inválida.',
    'sel.issue.inverted_range': 'A data inicial é posterior à data final.',
    'sel.issue.future_date': 'O período solicitado está no futuro em relação ao snapshot.',
    'sel.issue.missing_year': 'Escolha um ano.',
    'sel.issue.missing_month': 'Escolha um mês.',
    'sel.issue.granularity_unavailable':
      'A granularidade escolhida não é publicada; exibindo mensal.',
    'sel.issue.boundary_periods_excluded':
      'Períodos só parcialmente dentro do intervalo foram omitidos (sem rateio).',
    'sel.issue.no_covered_period': 'Tente uma granularidade mais ampla ou um intervalo maior.',
    'sync.lastPartial': 'Última atualização parcial (não é sincronização integral)',
    'sync.lastAttempt': 'Última tentativa',
    'state.blocked':
      'Este dataset foi invalidado ou o acesso foi revogado; o snapshot anterior não é exibido.',
    'state.loading': 'Carregando analytics públicos de engenharia…',
    'state.empty': 'Nenhum dataset público aprovado disponível ainda.',
    'state.error': 'Não foi possível carregar o dataset público',
    'state.stale': 'Exibindo snapshot em cache; a última atualização falhou.',
    'state.preview': 'Modo prévia sintética — não representa métricas reais do mantenedor.',
    'state.dailyUnavailable': 'Granularidade diária não autorizada ou indisponível neste escopo.',
    'cal.active': 'Ativo',
    'cal.zero': 'Observado (0)',
    'cal.unavailable': 'Sem cobertura',
    'cal.suppressed': 'Suprimido',
    'cal.future': 'Futuro',
    'footer.profile': 'README do perfil no GitHub',
    'footer.analytics': 'Relatório de analytics de engenharia',
    'footer.note': 'Apenas agregados públicos · UTC armazenado, America/Sao_Paulo exibido',
  },
};

void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: {
    en: { translation: { ...DASHBOARD_KEYS.en, ...SERIES_KEYS.en } },
    'pt-BR': { translation: { ...DASHBOARD_KEYS['pt-BR'], ...SERIES_KEYS['pt-BR'] } },
  },
  interpolation: { escapeValue: false },
});

export function tr(lang: Lang, key: string): string {
  return (
    DASHBOARD_KEYS[lang]?.[key] ??
    SERIES_KEYS[lang][key] ??
    HELP_KEYS[lang][key] ??
    DISCLOSURE_KEYS[lang][key] ??
    PERIOD_KEYS[lang][key] ??
    VISUAL_GROUP_KEYS[lang][key] ??
    sharedT(lang, key)
  );
}

const KNOWN_ERRORS = new Set([
  'TIMEOUT',
  'NETWORK_ERROR',
  'SCHEMA_INVALID',
  'SYNTHETIC_REJECTED',
  'INVALIDATED',
  'DATASET_NOT_FOUND',
  'PREVIEW_INVALID',
  'MANIFEST_INVALID',
  'SNAPSHOT_MISMATCH',
  'STATUS_MISMATCH',
]);

/** Human text for an internal error code (never the raw code as the whole message). */
export function errorText(lang: Lang, code: string): string {
  if (KNOWN_ERRORS.has(code)) return tr(lang, `err.${code}`);
  const http = /^HTTP_(\d{3})$/.exec(code);
  return http ? `${tr(lang, 'err.HTTP')} ${http[1]}` : tr(lang, 'err.unknown');
}

export function formatDate(lang: Lang, iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  return new Intl.DateTimeFormat(lang === 'pt-BR' ? 'pt-BR' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/Sao_Paulo',
  }).format(new Date(ms));
}

export { formatNumber, metricLabel, type Lang, type MetricId };
