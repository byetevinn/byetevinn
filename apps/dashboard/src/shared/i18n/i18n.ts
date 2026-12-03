import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import { formatNumber, metricLabel, t as sharedT, type Lang } from '@byetevinn/i18n';
import type { MetricId } from '@byetevinn/contracts';

const DASHBOARD_KEYS: Record<Lang, Record<string, string>> = {
  en: {
    'nav.overview': 'Overview',
    'nav.activity': 'Activity Explorer',
    'nav.history': 'History & Records',
    'nav.code': 'Code',
    'nav.languages': 'Languages',
    'nav.methodology': 'Methodology',
    'theme.light': 'Light',
    'theme.dark': 'Dark',
    'theme.system': 'System',
    'action.refresh': 'Refresh',
    'action.exportCsv': 'Export CSV',
    'action.exportJson': 'Export JSON',
    'action.tableView': 'Table view',
    'action.chartView': 'Chart view',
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
    'footer.note': 'Public aggregates only · UTC stored, America/Sao_Paulo displayed',
  },
  'pt-BR': {
    'nav.overview': 'Visão Geral',
    'nav.activity': 'Explorer de Atividade',
    'nav.history': 'Histórico e Recordes',
    'nav.code': 'Código',
    'nav.languages': 'Linguagens',
    'nav.methodology': 'Metodologia',
    'theme.light': 'Claro',
    'theme.dark': 'Escuro',
    'theme.system': 'Sistema',
    'action.refresh': 'Atualizar',
    'action.exportCsv': 'Exportar CSV',
    'action.exportJson': 'Exportar JSON',
    'action.tableView': 'Ver tabela',
    'action.chartView': 'Ver gráfico',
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
    'footer.note': 'Apenas agregados públicos · UTC armazenado, America/Sao_Paulo exibido',
  },
};

void i18n.use(initReactI18next).init({
  lng: 'en',
  fallbackLng: 'en',
  resources: {
    en: { translation: DASHBOARD_KEYS.en },
    'pt-BR': { translation: DASHBOARD_KEYS['pt-BR'] },
  },
  interpolation: { escapeValue: false },
});

export function tr(lang: Lang, key: string): string {
  return DASHBOARD_KEYS[lang]?.[key] ?? sharedT(lang, key);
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
