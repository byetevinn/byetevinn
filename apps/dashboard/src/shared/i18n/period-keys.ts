import type { Lang } from '@byetevinn/i18n';

/** Granularity names and the chart-scope caption of a local period filter. */
export const PERIOD_KEYS: Record<Lang, Record<string, string>> = {
  en: {
    'pg.day': 'Daily',
    'pg.week': 'Weekly (from daily data)',
    'pg.month': 'Monthly',
    'pg.year': 'Yearly',
    'pg.scope': 'Charts',
    'pg.fallback': 'daily data is not published, so whole months are shown',
    'pg.boundary':
      'Only whole published months/years inside the period are charted; edge periods are left out, never pro-rated, so chart totals can differ from the cards.',
    'pg.none': 'No published cell fully inside the period',
  },
  'pt-BR': {
    'pg.day': 'Diária',
    'pg.week': 'Semanal (a partir de dados diários)',
    'pg.month': 'Mensal',
    'pg.year': 'Anual',
    'pg.scope': 'Gráficos',
    'pg.fallback': 'não há dado diário publicado, por isso aparecem meses inteiros',
    'pg.boundary':
      'Só meses/anos publicados inteiros dentro do período entram no gráfico; os das bordas ficam de fora, sem rateio, então os totais dos gráficos podem diferir dos cartões.',
    'pg.none': 'Nenhuma célula publicada totalmente dentro do período',
  },
};
