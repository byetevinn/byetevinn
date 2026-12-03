# ADR 0006 — Frequências e fallback

| Tarefa                     | Frequência                                    |
| -------------------------- | --------------------------------------------- |
| Sincronização incremental  | 5 min (melhor esforço), cron `2-57/5 * * * *` |
| Distribuição de linguagens | 6 h                                           |
| Reconciliação              | 24 h                                          |
| Backfill                   | manual e retomável                            |
| Auditoria da stack         | manual                                        |

A cadência de 5 min é meta, não garantia. Se o benchmark (#29) mostrar insustentabilidade (limite de API, minutos de Actions), a frequência é configurável e o fallback seguro é 15 min, documentado com os números medidos. Nunca reprocessar o histórico completo por execução; não reconstruir o frontend a cada atualização de métricas.
