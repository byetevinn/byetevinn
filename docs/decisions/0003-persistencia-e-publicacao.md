# ADR 0003 — Persistência privada e publicação

- Status: **aceito** (benchmark inicial em `docs/quality/benchmarks.md`, dados sintéticos). A persistência de produção é implementada na issue #15.

## Decisão: JSON particionado por mês

Estado privado em arquivos JSON, um por mês de `occurredAt`, com escrita atômica (arquivo temporário + rename) e upsert idempotente por `id` (mantém o `updatedAt` mais recente).

| Critério                       | JSON particionado                                                                  | SQLite                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Desempenho (10⁴–5·10⁵ eventos) | suficiente (incremental de 1000 eventos: 7–93 ms)                                  | melhor, mas sem relevância no volume esperado                   |
| Armazenamento durável          | repositório Git privado: diffs pequenos por partição, histórico e auditoria grátis | binário em Git: histórico incha, sem diff, merge impossível     |
| Recuperação                    | corrupção isolada em uma partição; restaura do Git                                 | arquivo único: corrupção afeta tudo (restaura snapshot inteiro) |
| Idempotência                   | por `id` + `updatedAt`                                                             | por PK + `updatedAt`                                            |
| Manutenção/dependências        | nenhuma                                                                            | `node:sqlite` é experimental no Node 22 (aviso em runtime)      |
| Inspeção/depuração             | legível                                                                            | requer ferramenta                                               |

SQLite é reavaliado se o volume passar de ~2·10⁶ eventos ou se consultas ad hoc se tornarem necessárias.

## Estado privado x público

- **Privado** (checkpoints, IDs, deduplicação, cobertura por fonte): repositório privado dedicado do mantenedor ou equivalente aprovado; nunca cache/artefato como armazenamento permanente, nunca a branch `generated`. Exige credencial e autorização (#7) — **não ativado**.
- **Público**: branch `generated` apenas com `ApprovedDataset` serializado, SVGs e metadados de sync.

## Concorrência e recuperação

- Um único escritor por vez: o workflow de sync usa `concurrency` com grupo fixo e sem cancelamento; o estado inclui `lastSuccessfulSyncAt` e versão do schema.
- Escrita atômica por partição; falha no meio preserva o estado anterior. Checkpoint só avança após a partição ser gravada.
- Recuperação: partição ilegível ⇒ restaurar a versão anterior do Git e reprocessar a janela de sobreposição (idempotente).

## Versionamento de schemas

- Público: `schemaVersion` semver (`@byetevinn/contracts`); maior = quebra; consumidores rejeitam outro maior.
- Privado: cada partição inclui `schemaVersion`; migrações são funções puras, idempotentes e testadas.

## Publicação consistente e retenção

- Um commit por snapshot, somente se o hash de conteúdo mudou; publicação por `ApprovedDataset` (gate fail-closed). Falha preserva o último snapshot válido.
- `generated` com histórico controlado: orfanização/squash periódica configurável; `main` não recebe commits da automação.
