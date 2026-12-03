# Benchmark de persistência: JSON particionado x SQLite

Dados **100% sintéticos** e determinísticos (`scripts/bench/synthetic.ts`, semente fixa), 8 anos de eventos. Reproduzir: `pnpm exec tsx scripts/bench/run.ts 10000 100000 500000` (Node 24.18, WSL2 Ubuntu; valores indicativos, dependem da máquina).

- **A — JSON**: um arquivo por mês, escrita atômica (tmp + rename), upsert idempotente por `id`.
- **B — SQLite** (`node:sqlite`, sem dependência): WAL, PK em `id`, upsert condicionado a `updated_at`.

| Eventos | Escrita em lote JSON | SQLite | +1000 incremental JSON | SQLite | Tamanho JSON |  SQLite |
| ------: | -------------------: | -----: | ---------------------: | -----: | -----------: | ------: |
|  10 mil |                36 ms |  24 ms |                   7 ms |   4 ms |       1,7 MB |  1,6 MB |
| 100 mil |               394 ms | 461 ms |                  35 ms |  10 ms |      15,6 MB | 16,1 MB |
| 500 mil |                3,9 s |  2,8 s |                  93 ms |  12 ms |      77,7 MB | 79,9 MB |

Consulta de um mês: ≤ 5 ms (JSON, só a partição) e < 1 ms (SQLite, com índice). Idempotência (reaplicar o mesmo lote): confirmada nos dois. Corrupção induzida: detectada nos dois (JSON: erro de parse **apenas na partição afetada**; SQLite: erro ao abrir/`integrity_check`).

## Leitura dos resultados

O volume esperado (um perfil individual) fica na ordem de 10⁴–10⁵ eventos/ano; ambos aguentam com folga muito acima disso e a execução incremental de 5 min mexe em poucos eventos. Diferença de desempenho não decide; **manutenção e recuperação** decidem (ADR 0003).

## Limitações

Medição única por tamanho, sem isolamento de cache de disco; não mede memória nem concorrência de escritores; `total()` do JSON lê todas as partições (não usado no caminho incremental).

# Benchmark do motor completo (persistência + agregação + dataset + gate)

Reproduzir: `pnpm exec tsx scripts/bench/pipeline.ts 3 10000 100000 500000`. Dados **100% sintéticos** (gerador determinístico do coletor simulado), 8 anos de histórico, disco local em WSL2 (Node 24.18; o fsync por arquivo pesa), **3 amostras por tamanho, mediana**, ms salvo indicação. Mede apenas processamento **local**: nenhuma latência ou limite real da API.

| Eventos | Persistir (carga inicial) | Carregar tudo | Agregação integral | +100 eventos (persistir) | Agregação incremental | Gerar dataset |  Gate | Partições alteradas/total |   Disco | RSS (Δ) |
| ------: | ------------------------: | ------------: | -----------------: | -----------------------: | --------------------: | ------------: | ----: | ------------------------: | ------: | ------: |
|  10 mil |                   1007 ms |         76 ms |              16 ms |                    26 ms |                1,4 ms |        280 ms | 56 ms |                     1/132 |  1,8 MB |   75 MB |
| 100 mil |                   9820 ms |        639 ms |             113 ms |                    34 ms |                5,5 ms |        306 ms | 44 ms |                    1/1315 | 17,9 MB |   74 MB |
| 500 mil |                    48,1 s |        3,25 s |             649 ms |                    47 ms |                 59 ms |        946 ms | 52 ms |                    1/6572 | 89,8 MB |  147 MB |

## Leitura

- O caminho de **sincronização incremental** (persistir um lote pequeno, agregar só os dias afetados, gerar dataset, gate) custa < 2 s localmente mesmo com 500 mil eventos; só uma partição mensal é reescrita. A carga inicial cresce linearmente (um fsync por partição) e é feita uma vez (backfill).
- O custo dominante do dataset é a geração (recordes e 25 métricas por período), não o gate.
- Uma sincronização de 5 minutos precisa de ~3 requisições por fonte (commits, PRs/revisões, issues) mais 1 por commit novo; com 20 fontes, ~17 mil requisições/dia, abaixo do limite REST autenticado (120 mil/dia) **como projeção**. Latência real, limites secundários e custo GraphQL **não foram medidos**.

## Limitações

Não prova a frequência de 5 minutos em produção (sem API real, sem GitHub Actions, sem concorrência de escritores real); amostras em máquina única e cache de disco quente; a carga inicial de 500 mil eventos é um limite superior irreal para um perfil individual. O cache de dias (`indexes/day-state.json`) acompanha o número de dias, não de eventos.
