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
