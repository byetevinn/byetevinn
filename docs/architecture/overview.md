# Arquitetura

```
GitHub APIs ─► github-client ─► collection ─► storage (privado, JSON mensal) ─► metrics ─► privacy.publishDataset
                                                                                              │ ApprovedDataset
                                                                                              ├─► rendering (SVG) ─► branch generated
                                                                                              └─► JSON público ─► dashboard (Pages)
```

- Módulos e responsabilidades: `docs/decisions/0002-fronteiras-de-modulos.md`.
- Persistência, publicação, concorrência e recuperação: `docs/decisions/0003-persistencia-e-publicacao.md` e `docs/quality/benchmarks.md`.
- Tempo e schema público: ADR 0004. CI e execução privilegiada: ADR 0005. Frequências: ADR 0006.
- Privacidade: `docs/security/privacy.md`. Autenticação: `docs/security/auth.md`.

Implementado até aqui: contratos, gate de privacidade, cliente GitHub, coleta, storage, metrics, pipeline local, design system, i18n, renderizador SVG, dashboard estático e CI. A automação agendada e a publicação definitiva permanecem nas Waves 04–05.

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

Decisões: o cohort de taxa de integração fica no evento `pr.created` (`mergedAt`) para manter o recálculo local ao dia; a identidade de um evento determina sua partição mensal (UTC) e não muda; datas diárias não são publicadas por padrão (ver `docs/security/privacy.md`).

## Mapa de estrutura (issue #64)

```text
apps/
  collector/src/   cli/  pipeline/  collectors/{github,simulation}/  publication/  state/   (+ tests/{integration,helpers})
  dashboard/src/   app/  features/{overview,activity,code,history,languages,methodology,export}/  shared/   (+ tests/{integration,e2e,fixtures,helpers})
packages/
  collection/      events/  identity/  sources/  contributions/
  contracts/       metrics/  periods/  records/  dataset/  fixtures/
  github-client/   transport/  requests/  pagination/  diagnostics/
  metrics/         aggregation/  indicators/  periods/  records/  dataset/   (+ tests/helpers)
  privacy/         validation/  suppression/  escaping/
  storage/         filesystem/  transactions/  persistence/  maintenance/
  core/  i18n/  design/  svg-renderer/   (pequenos: src/ plano com src/tests/)
docs/              architecture/  data/  decisions/  design/  governance/  guides/  quality/  security/
scripts/           bench/  checks/  diagnostics/  lib/  tests/
```

Cada domínio guarda seus testes em `tests/` ao lado da implementação; ver `AGENTS.md` seção 17 e ADR 0002.
