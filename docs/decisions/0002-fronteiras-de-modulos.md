# ADR 0002 — Fronteiras de módulos e contratos

- Status: aceito (revisado na consolidação da Wave 01)

## Módulos implementados

| Pacote                     | Responsabilidade                                                                           | Depende de    |
| -------------------------- | ------------------------------------------------------------------------------------------ | ------------- |
| `@byetevinn/contracts`     | Catálogo fechado de métricas e schema **público** versionado (Zod); fixtures sintéticas    | —             |
| `@byetevinn/privacy`       | Gate fail-closed (`publishDataset` → `ApprovedDataset`), supressão, varredura, `escapeXml` | contracts     |
| `@byetevinn/github-client` | Transporte injetável REST/GraphQL, retry, ETag, paginação, Search com cobertura explícita  | —             |
| `@byetevinn/collection`    | Eventos normalizados **privados**, identidade, política de fontes, contribuições oficiais  | github-client |
| `@byetevinn/core`          | Constantes compartilhadas mínimas (limites de linhas)                                      | —             |
| `apps/collector`           | Entrypoint (placeholder até #29)                                                           | core          |

Planejados (criados só com a issue correspondente): `storage` (#15), `metrics` (#16–#18), `rendering` (#22), `dashboard` (#24+).

## Fluxo e regras

`github-client` → `collection` → storage (privado) → metrics → `privacy` (gate) → rendering/dashboard.

- **Contratos privados** (eventos normalizados, allowlist de fontes, checkpoints) nunca são exportados para o frontend nem publicados. **Contrato público** é só o de `contracts`.
- Somente `privacy.publishDataset` produz `ApprovedDataset`; publicadores (JSON, CSV, SVG, Pages) aceitam apenas esse tipo.
- Adicionar métrica = alterar o catálogo (mudança de contrato revisada, bump de `schemaVersion`).
- Módulos não importam internals uns dos outros; consomem `exports`.
- Falha em qualquer etapa interrompe o pipeline e preserva o último snapshot válido.
