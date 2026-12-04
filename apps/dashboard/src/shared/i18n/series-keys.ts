import type { Lang } from '@byetevinn/i18n';

/** Keys for the series totals panel and the chart data table (merged into DASHBOARD_KEYS). */
export const SERIES_KEYS: Record<Lang, Record<string, string>> = {
  en: {
    'stats.title': 'Totals and highlights for the selected periods',
    'stats.total': 'Total',
    'stats.average': 'Average per period',
    'stats.highlight': 'Highlight',
    'stats.counted': 'Complete periods counted',
    'stats.excluded': 'not counted (partial, unavailable or suppressed)',
    'stats.notAdditive': 'Not additive',
    'table.period': 'Period',
    'table.value': 'Value',
    'table.status': 'Status',
  },
  'pt-BR': {
    'stats.title': 'Totais e destaques dos períodos selecionados',
    'stats.total': 'Total',
    'stats.average': 'Média por período',
    'stats.highlight': 'Destaque',
    'stats.counted': 'Períodos completos contados',
    'stats.excluded': 'não contados (parciais, indisponíveis ou suprimidos)',
    'stats.notAdditive': 'Não aditiva',
    'table.period': 'Período',
    'table.value': 'Valor',
    'table.status': 'Estado',
  },
};
