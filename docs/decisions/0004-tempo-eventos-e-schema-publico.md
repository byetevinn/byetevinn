# ADR 0004 — Tempo, eventos e schema público

- Timestamps armazenados em **UTC** (ISO 8601). Exibição em `America/Sao_Paulo`, sempre com o fuso identificado. Agregações diárias usam o dia civil de `America/Sao_Paulo`.
- Modelo de evento: `{ source, kind, occurredAt(UTC), actorRole(author|merger|reviewer|…), ... }`; autoria e ação são campos distintos.
- Schema público: versionado (`schemaVersion`, semver), allowlist estrita (campos desconhecidos rejeitados), valores numéricos com estado explícito: observado | zero observado | indisponível | incompleto | parcial | futuro.
- Cobertura: cada período informa a cobertura por fonte; períodos parciais e futuros nunca são apresentados como zero.

## Critérios de cobertura

- `complete`: a fonte foi consultada integralmente (paginação completa, sem lacunas de busca) no intervalo `[from, to]`.
- `partial`: houve lacunas explícitas (busca truncada, `incomplete_results`, falha parcial, orçamento esgotado, fonte revogada) — o período aparece como `incomplete`/`partial`, nunca como zero.
- `unavailable`: a fonte não pôde ser consultada (sem credencial, sem permissão). Valores ficam `unavailable`.
- Um período só é `complete` se **todas** as fontes das suas métricas estão `complete` nele; períodos com fim no futuro são `future`; o período corrente é `partial`.
- Lacunas da Search API (`CoverageGap`) alimentam esse cálculo (implementado em #15/#19).
