# Coerência temporal e transições (period-consistency-20261204)

Refs #25, #26, #27 (e #131 onde pertinente).

## Período local único

- Visão geral e Código: o filtro local governa cartões **e** gráficos. Os gráficos passam por `periodSeries` (`shared/data/period-series.ts`), que reutiliza `selectSeries` do explorer (células publicadas inteiras dentro do intervalo, sem rateio).
- Granularidade automática (`idealGranularity`): 7d, 30d, mês específico = diária; 90d = semanal (buckets a partir de dias publicados, segunda a domingo, recortados nas bordas do período); 365d, ano = mensal; histórico = mensal (≤ 1100 dias) ou anual; personalizado = adaptativo (≤ 45 dias diário, ≤ 180 semanal, ≤ 1100 mensal, senão anual).
- Sem dado diário publicado: fallback explícito para meses inteiros (`pg.fallback`). Semana com dia ausente/incompleto é `partial`; sem nenhum dia numérico mantém n/d ou suprimido, nunca zero.
- `PeriodChartScope` diz uma vez granularidade e intervalo representado; meses/anos das bordas ficam de fora e a diferença para os cartões é explicada.
- Histórico: calendário e tabela anual seguem o filtro (só anos inteiros dentro do período); recordes continuam com escopo explícito ("histórico coletado"). Linguagens e Metodologia permanecem independentes.

## Transições

- `useAnimatedNumber` (`shared/ui`): contagem de ~350 ms (easeOutCubic, sem overshoot), do valor visual atual até o valor real, para cima ou para baixo, incluindo zero e negativos; interrompível; valor igual não anima; n/d, suprimido e futuro atualizam na hora; `prefers-reduced-motion` atualiza na hora; frames cancelados ao desmontar; só o cartão re-renderiza. Valor final exato em `data-final`; ARIA/tooltip/exportação usam o valor final.
- Gráficos: mantêm a animação do Recharts (desligada em movimento reduzido e em séries densas > 200 pontos); lacunas não são conectadas.
