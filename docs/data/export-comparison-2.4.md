# Export de comparação multidimensional (schema 2.4.0)

Aditivo sobre 2.3.0 (CSV continua com 29 colunas; `comparison` e linhas `comparison` preservados para a métrica principal).

- `filters.metrics` (seleção múltipla, vazio = métrica única) e `filters.compareGroupMode` (`grouped` | `separate`; agrupado só vale
  quando elegível). `filters.compare` aceita também `today`, `last7`, `last30`.
- `comparisonSeries[]`: uma entrada por série realmente desenhada (mesmo modelo do gráfico/tabela/resumo) com `id`
  (métrica ou `events`), `unit` (`events` = soma de eventos compatíveis: commits observados + PRs criados + issues criadas +
  reviews enviados; nunca contribuições oficiais nem entregas únicas), `granularity`, lados A/B, `delta`, `ratioPercent`,
  `durationMismatch`, `daysA/daysB`, `dailyAverage` (só quando os dois lados são completos e aditivos) e `points[]`
  (posição relativa 1-based com data real, valor e status de cada lado; lacuna = `null`).
- CSV: linhas `comparison_series` (resumo) e `comparison_point` (A/B por posição: `side_a_label`/`side_a_total`, `side_b_label`/`side_b_total`,
  `status` = `statusA/statusB`) nas mesmas 29 colunas; células sanitizadas contra injeção de fórmulas.
- Escopo local-only: `dataScope` é ecoado e nada do export torna dado local publicável; sem identificadores privados.
- Contrato compartilhado com o dataset (granularidade diária local-only, #166) permanece do Antigravity; nenhum arquivo do backend foi alterado.
