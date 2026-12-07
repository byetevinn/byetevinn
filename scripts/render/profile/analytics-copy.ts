import type { Lang } from './svg-kit.js';

interface AnalyticsCopy {
  title: string;
  back: string;
  contextH: string;
  context: string;
  recentH: string;
  monthlyH: string;
  detailH: string;
  detailIntro: string;
  detail: string[];
  methodH: string;
  method: string[];
  altMonthly: string;
  altDetail: string;
  scopeH: string;
  scopeRows: [string, string][];
}

export const ANALYTICS: Record<Lang, AnalyticsCopy> = {
  en: {
    title: 'Engineering Analytics',
    back: 'Profile',
    contextH: '00 · Context',
    context:
      'Engineering activity, delivery, code volume, personal records over the **collected history** (never presented as full-career records), language distributions, methodology, coverage and synchronization status. Every metric passes through a fail-closed privacy gate before publication.',
    recentH: '01 · Last 30 days',
    monthlyH: '02 · Monthly evolution',
    detailH: '03 · Detailed view',
    detailIntro: 'The detailed SVG consolidates:',
    detail: [
      '**Activity & consistency:** official contributions, observed commits, active days, streaks, averages per active day and per week.',
      '**Delivery:** PRs created and merged, issues, reviews, cohort merge rate, median PR cycle time and issue resolution time.',
      '**Annual history:** year-by-year totals with partial-year markers.',
      '**Code (methodology-filtered):** lines added, removed and modified, net growth, raw, adjusted and excluded volume.',
      '**Personal records (collected history):** deterministic day, month and year records, with dates, ties and lower-bound (`≥`) markers when coverage is incomplete.',
      '**Languages:** repository languages by bytes and authored-change languages by modified lines, kept separate (never presented as proficiency).',
    ],
    methodH: '04 · Method, coverage & synchronization',
    method: [
      '**Methodology:** [docs/data/metrics.md](https://github.com/byetevinn/byetevinn/blob/main/docs/data/metrics.md) · **Privacy:** [docs/security/privacy.md](https://github.com/byetevinn/byetevinn/blob/main/docs/security/privacy.md)',
      '**Timestamps:** stored in UTC, displayed in `America/Sao_Paulo`.',
      '**Unavailable / suppressed vs zero:** missing coverage or suppressed cells are never rendered as `0`.',
    ],
    altMonthly: 'Bar chart of pull requests created and merged per month',
    altDetail: 'Detailed engineering analytics over collected history',
    scopeH: 'Published scope',
    scopeRows: [
      [
        'Sources',
        'Authorized public and own private sources of the author combined; private projects are never identified',
      ],
      [
        'Granularity',
        'Monthly and yearly published; daily unavailable (shown as unavailable, never zero)',
      ],
      [
        'Official contributions',
        'Independent anonymized official GitHub calendar metric (never summed into commits, PRs, or issues)',
      ],
      ['Local-only data', 'Never published'],
    ],
  },
  'pt-BR': {
    title: 'Analytics de Engenharia',
    back: 'Perfil',
    contextH: '00 · Contexto',
    context:
      'Atividade, entrega, volume de código, recordes pessoais do **histórico coletado** (nunca apresentados como recordes de toda a carreira), distribuições de linguagens, metodologia, cobertura e estado de sincronização. Toda métrica passa por um gate de privacidade *fail-closed* antes da publicação.',
    recentH: '01 · Últimos 30 dias',
    monthlyH: '02 · Evolução mensal',
    detailH: '03 · Visão detalhada',
    detailIntro: 'O SVG detalhado reúne:',
    detail: [
      '**Atividade e consistência:** contribuições oficiais, commits observados, dias ativos, sequências, médias por dia ativo e por semana.',
      '**Entrega:** PRs criados e integrados, issues, revisões, taxa de integração por coorte, mediana de tempo de PR e de resolução de issues.',
      '**Histórico anual:** totais por ano com indicação de anos parciais.',
      '**Código (filtrado pela metodologia):** linhas adicionadas, removidas e modificadas, crescimento líquido, volumes bruto, ajustado e excluído.',
      '**Recordes pessoais (histórico coletado):** recordes determinísticos por dia, mês e ano, com datas, empates e marcação de limite inferior (`≥`) quando a cobertura é incompleta.',
      '**Linguagens:** linguagens dos repositórios (bytes) e das alterações autorais (linhas modificadas), mantidas separadas (nunca apresentadas como proficiência).',
    ],
    methodH: '04 · Método, cobertura e sincronização',
    method: [
      '**Metodologia:** [docs/data/metrics.md](https://github.com/byetevinn/byetevinn/blob/main/docs/data/metrics.md) · **Privacidade:** [docs/security/privacy.md](https://github.com/byetevinn/byetevinn/blob/main/docs/security/privacy.md)',
      '**Fuso horário:** armazenado em UTC, exibido em `America/Sao_Paulo`.',
      '**Indisponível / suprimido vs zero:** ausência de cobertura ou supressão nunca são exibidas como `0`.',
    ],
    altMonthly: 'Gráfico de barras de pull requests criados e integrados por mês',
    altDetail: 'Analytics detalhado de engenharia sobre o histórico coletado',
    scopeH: 'Escopo publicado',
    scopeRows: [
      [
        'Fontes',
        'Fontes públicas e privadas próprias autorizadas do autor combinadas; projetos privados nunca são identificados',
      ],
      [
        'Granularidade',
        'Mensal e anual publicadas; diária indisponível (exibida como indisponível, nunca zero)',
      ],
      [
        'Contribuições oficiais',
        'Métrica independente e anonimizada do calendário oficial do GitHub (nunca somada a commits, PRs ou issues)',
      ],
      ['Dados somente locais', 'Nunca publicados'],
    ],
  },
};
