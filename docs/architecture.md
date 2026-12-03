# Arquitetura

```
GitHub APIs ─► github-client ─► collection ─► storage (privado, JSON mensal) ─► metrics ─► privacy.publishDataset
                                                                                              │ ApprovedDataset
                                                                                              ├─► rendering (SVG) ─► branch generated
                                                                                              └─► JSON público ─► dashboard (Pages)
```

- Módulos e responsabilidades: `docs/decisions/0002-fronteiras-de-modulos.md`.
- Persistência, publicação, concorrência e recuperação: `docs/decisions/0003-persistencia-e-publicacao.md` e `docs/benchmarks.md`.
- Tempo e schema público: ADR 0004. CI e execução privilegiada: ADR 0005. Frequências: ADR 0006.
- Privacidade: `docs/privacy.md`. Autenticação: `docs/auth.md`.

Implementado até aqui: contratos, gate de privacidade, cliente GitHub, coleta, storage, metrics, pipeline local e CI. Rendering, dashboard e a automação agendada estão nas Waves 03–04.

## Arquitetura implementada (Wave 02)

| Módulo                   | Responsabilidade                                                                                       |
| ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `packages/contracts`     | Catálogo fechado, schema público 2.1, relações aritméticas, recordes, invariantes, fixtures sintéticas |
| `packages/privacy`       | Gate fail-closed: varredura, contrato, supressão (relações, derivados, janelas, recordes, snapshots)   |
| `packages/github-client` | REST/GraphQL, paginação, Search particionada com cobertura/orçamento, ETag, retry, limites             |
| `packages/collection`    | Identidade, normalização de eventos, inventário e divulgação por fonte                                 |
| `packages/storage`       | Estado privado JSON mensal, commit multi-arquivo, checkpoints, lock, integridade, backup, retenção     |
| `packages/metrics`       | Agregações incrementais, indicadores, recordes, dataset candidato, hash de conteúdo                    |
| `apps/collector`         | Coletores GitHub, runner (sync/backfill/reconcile), pipeline, CLI (`metrics:*`)                        |

Fluxo: fontes autorizadas para coleta → coletores → eventos validados → `storage` (eventos + checkpoint no mesmo commit) → dias afetados → `metrics` (somente fontes divulgáveis) → dataset candidato → contrato → `privacy` → dataset aprovado (+ hash). Nada de rede entra em `metrics`, `storage` ou `privacy`.

Decisões: o cohort de taxa de integração fica no evento `pr.created` (`mergedAt`) para manter o recálculo local ao dia; a identidade de um evento determina sua partição mensal (UTC) e não muda; datas diárias não são publicadas por padrão (ver `docs/privacy.md`).
