# Export de comparação multidimensional (schema 2.5.0)

Substitui 2.4.0 (arquivo anterior: `export-comparison-2.4.md`, histórico no git). CSV continua com 29 colunas; `comparison`
e as linhas `comparison` seguem para a métrica principal.

## O que mudou e por quê (#162, B13)

"Agrupadas" é **visualização conjunta**, nunca soma. Em 2.4.0 o modo agrupado somava eventos compatíveis numa série
sintética `events` (`unit: "events"`). Isso saiu: **não há mais série combinada**. Leitores que esperavam `id: "events"`
ou `unit: "events"` devem ler as séries individuais (uma por métrica), que já existiam e agora são sempre exportadas.

| Campo                        | 2.4.0                                      | 2.5.0                                                 |
| ---------------------------- | ------------------------------------------ | ----------------------------------------------------- |
| `comparisonSeries[].id`      | métrica ou `events`                        | sempre uma métrica                                    |
| `comparisonSeries[].unit`    | unidade ou `events`                        | sempre uma unidade da métrica                         |
| `comparisonSeries[].metrics` | componentes somados                        | lista de um elemento (a própria métrica)              |
| `comparisonSeries[].mode`    | `grouped` só se elegível, senão `separate` | o modo pedido (`grouped` = desenhadas juntas)         |
| `filters.compareGroupMode`   | modo efetivo                               | modo pedido; qualquer combinação das 15 métricas vale |

Links antigos `cmode=grouped` continuam abrindo: passam a significar o agrupamento visual. Nada na URL foi renomeado.

## Estrutura mantida

- `comparisonSeries[]`: `granularity`, lados A/B, `delta`, `ratioPercent`, `durationMismatch`, `daysA/daysB`,
  `dailyAverage` (só quando os dois lados são completos e aditivos) e `points[]` (posição relativa 1-based com data real,
  valor e status; lacuna = `null`). Totais, médias e deltas são sempre **por métrica**.
- CSV: linhas `comparison_series` e `comparison_point`; células sanitizadas contra injeção de fórmulas.
- Ocultar uma série na legenda é temporário e **não** altera a seleção, a URL nem o export.
- Escopo: `dataScope` é ecoado; nada torna dado local publicável. Quando o dataset declara `activityScope`
  (`repo-owned` | `account-activity`) e `localOnly`, o JSON traz `activityScope` e `localOnly: true` (campos opcionais,
  ausentes caso contrário) e a coluna CSV `data_scope` vira `<dataScope>:<activityScope>` (por exemplo
  `private-aggregates:account-activity`). Nenhum campo foi inventado: só ecoa o que o contrato do dataset já define (Ref #28).
