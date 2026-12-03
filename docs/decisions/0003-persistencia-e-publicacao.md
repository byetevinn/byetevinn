# ADR 0003 — Persistência privada e publicação

- Status: **proposto/provisório** — a escolha final JSON vs. SQLite depende de benchmark (#15).
- Hipótese de partida: JSON particionado por mês (diffável, recuperável, sem dependência binária). SQLite só se o benchmark mostrar ganho material de consulta/recuperação.
- Estado **privado** (checkpoints, IDs de eventos, deduplicação, cobertura): repositório privado dedicado do mantenedor ou equivalente aprovado — nunca cache/artefato como armazenamento permanente, nunca a branch pública `generated`. Requer autorização/credencial (#7).
- Estado **público**: branch `generated` apenas com agregados autorizados, SVGs, JSON público e metadados de sincronização. Publicação atômica (um commit por snapshot, só se o conteúdo mudou — hash de conteúdo). Histórico controlado: squash/orfanização periódica da `generated`; `main` não recebe commits da automação.
- Retenção: snapshots anteriores limitados e configuráveis; último válido sempre preservado.
