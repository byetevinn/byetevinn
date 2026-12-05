# Séries agrupadas e separadas (visualização conjunta)

Correção funcional aprovada em 04/12/2026 (#162, marcador `grouped-visualization-20261204`). **Nada é somado.**

- **Separadas**: um gráfico por métrica, inclusive com A/B (A sólido, B tracejado).
- **Agrupadas**: as séries individuais de uma mesma família de escala no mesmo gráfico, com eixo X comum, barras lado a lado
  (nunca empilhadas) ou uma linha por série, e **um** eixo Y rotulado.
- Todas as 15 métricas são selecionáveis nos dois modos, em qualquer combinação; o modo nunca é desativado por unidade,
  sobreposição ou ausência de dados. Métrica sem valor publicado continua listada ("n/d") e desenhada vazia.

## Famílias de escala (`panelOf` / `layoutGroups`)

| Família                                           | Métricas                                                          |
| ------------------------------------------------- | ----------------------------------------------------------------- |
| Contagens de trabalho e atividade                 | contribuições oficiais, commits, reviews, PRs, issues             |
| Linhas de código                                  | adicionadas, removidas, modificadas, crescimento líquido, volumes |
| Qualquer outra unidade (dias, %, segundos, taxas) | um painel por unidade                                             |

Uma família com mais de 6 séries (`MAX_SERIES_PER_CHART`) é dividida em famílias menores (atividade, PRs, issues; mudanças e
volume) para não achatar escalas nem produzir um gráfico ilegível. Com todas as 15: 5 gráficos; com A/B, até 8 séries por gráfico.

## Legenda, cor e tooltip

- Legenda = botões com `aria-pressed` (clique/Enter/Espaço) que ocultam ou reexibem a série **temporariamente**; seleção,
  URL e export não mudam; nenhuma série começa oculta.
- Cor semântica da métrica; se duas séries do mesmo gráfico colidem, a segunda recebe outra cor do design system. A/B se
  distingue por sólido/tracejado e pelo rótulo `A`/`B`, não só por cor.
- Tooltip: nome da série, data real, valor, unidade e status (parcial/zero/n-d); eixo Y nomeado; sem escala log; lacunas preservadas.

## Compatibilidade

`cmode=grouped|separate` na URL é mantido (links antigos abrem; passam a significar o agrupamento visual). O export 2.5.0
documenta a remoção da série combinada `events`: [export-comparison-2.5.md](../data/export-comparison-2.5.md).
