# Desempenho com dataset grande (#26/#162)

Medição investigativa (sem SLA): fixture **sintética** determinística em escala equivalente a um histórico longo
(62 meses, 1833 dias, 6 anos, atividade esparsa com sequências de zeros e um mês suprimido). Nenhum valor real
é copiado: `apps/dashboard/src/dev/large-fixture.ts`, carregada só no preview (`VITE_PREVIEW_FIXTURE=true`,
`?scenario=large`) e fora do bundle de produção.

## Método

- Ambiente: Linux/WSL2, 16 CPUs, Chromium headless do Playwright, `vite preview` próprio (porta efêmera) sobre o build novo;
  máquina com carga concorrente (variância alta: use mediana e p95; 7–9 amostras, contexto de navegador novo por amostra).
- Cálculo puro (Node/Vitest, 15 amostras): seleção, motor A/B e export. I/O e JSON ficam fora (fixture em memória).
- Navegador: `PerformanceObserver('longtask')`, tempo até o primeiro `svg.recharts-surface`, `performance.memory`, e
  troca de filtro/gráfico medida **dentro da página** (clique + 2×rAF), sem latência do Playwright.
- Medido antes da correção no mesmo build/servidor; depois reconstruído e reiniciado o servidor.

## Resultados (mediana / p95)

| Medida                                            | Antes        | Depois                              |
| ------------------------------------------------- | ------------ | ----------------------------------- |
| Parse + invariantes do schema (1,5 MB)            | 81 / 128 ms  | sem mudança (custo único por carga) |
| Seleção diária histórico completo                 | 3,2 / 8,3 ms | sem mudança                         |
| Modelo A/B 365×365 dias                           | 4,6 / 5,7 ms | sem mudança                         |
| Export CSV / JSON diário completo                 | 6,5 / 6,3 ms | sem mudança                         |
| Long tasks até o gráfico (dia, histórico, barras) | 616–744 ms   | 345–411 ms                          |
| Heap JS (dia, histórico)                          | 59 MB        | 22–30 MB                            |
| Tempo até o gráfico (dia, histórico)              | 417–525 ms   | 461–529 ms (dentro do ruído)        |
| Troca granularidade dia→mês                       | 35 / 56 ms   | 27 / 38 ms                          |
| Alternar barras→linhas                            | 28 / 41 ms   | 27 / 29 ms                          |

Conclusões: I/O e cálculo não são gargalos; o custo é renderização de séries densas. Correção medida e mínima:
acima de 200 pontos o `TimeSeriesChart` desliga a animação de entrada e os marcadores por ponto (todos os pontos
continuam desenhados; tabela e export inalterados). Metas investigativas (<1 s abertura, <150 ms filtro,
<200 ms gráfico) foram atendidas na fixture. Pendente fora do escopo da UI: medir I/O/parse do snapshot real
(handoff A10) e avaliar manifesto/chunks versionados com integridade por chunk caso o snapshot cresça.

## Zero vs lacuna

`overview-zero.spec.ts` prova no navegador: mês com zero observado é ponto em y=0 (eixo inclui 0), tabela mostra
`0` + "Zero observed", e o mês suprimido não tem ponto (lacuna), com `connectNulls=false` preservado.

## Séries agrupadas (B13, #162)

Mesma fixture grande, 15 métricas, mediana de 5 amostras (Chromium headless, 1440×900, máquina com carga concorrente).
Nada é somado; o custo é só desenhar séries individuais.

| Cenário                                          | Primeiro gráfico | Alternar uma série na legenda |
| ------------------------------------------------ | ---------------- | ----------------------------- |
| Agrupadas, A/B 30 dias (30 séries em 5 gráficos) | 1,2 s            | 49 ms                         |
| Separadas, A/B 30 dias (15 gráficos)             | 0,8 s            | 15 ms                         |
| Agrupadas, histórico diário (1833 pontos × 15)   | 2,3 s            | 297 ms                        |
| Separadas, histórico diário (1833 pontos × 15)   | 1,9 s            | n/a (um gráfico por métrica)  |

Otimização sem perda de informação: acima de 90 pontos ou de 8 séries o gráfico desliga a animação e os marcadores por ponto
(todos os pontos continuam desenhados; tabela e export iguais) e a legenda reaproveita os dados achatados (`useMemo`). O caso
extremo (histórico diário completo das 15 métricas em Agrupadas) fica na ordem de 2 s; é uma medição investigativa, não um SLA.
