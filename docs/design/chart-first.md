# Gráficos como visualização principal (chart-first-20261204)

Refs #26, #162, #131.

- **Padrão**: Atividade abre em **linhas** (`DEFAULTS.chart = 'line'`). `chart=bar` e `chart=line` explícitos na URL continuam válidos (recarregar, voltar/avançar); o serializador só escreve `chart=` quando difere do padrão.
- **Controle único**: o grupo Linhas/Barras (`data-testid="chart-type"`) fica ao lado de Agrupadas/Separadas, vale para seleção única/múltipla, agrupadas/separadas, A/B e sem A/B. Os gráficos não repetem o controle.
- **Um ponto**: o tipo escolhido nunca é trocado em silêncio; linha com um ponto (inclusive zero e A/B) mostra marcador.
- **Sem "Ver tabela/Ver gráfico"**: removidos de `TimeSeriesChart` e `ComparisonChart`. Tabelas nativas com finalidade própria (histórico, recordes, metodologia) e exportação CSV/JSON permanecem.
- **Alternativa tabular acessível**: `ChartDataAccess` — ação discreta, visível ao receber foco (teclado) e, em dispositivos só de toque (`pointer: coarse`), como controle pequeno com alvo ≥ 44 px (pessoa vidente em toque puro alcança a tabela sem leitor de tela; não é um toggle de visualização), com resumo (`N pontos, início – fim`) ligado por `aria-describedby`; a tabela (`PointsTable`/`ComparisonTable`) só entra no DOM quando aberta, sem tabelas ocultas em fixtures longas. A exportação não é a única alternativa.
- Gráficos não configuráveis da Visão geral não recebem tipo global.
