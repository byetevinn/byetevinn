# ADR 0004 — Tempo, eventos e schema público

- Timestamps armazenados em **UTC** (ISO 8601). Exibição em `America/Sao_Paulo`, sempre com o fuso identificado. Agregações diárias usam o dia civil de `America/Sao_Paulo`.
- Modelo de evento: `{ source, kind, occurredAt(UTC), actorRole(author|merger|reviewer|…), ... }`; autoria e ação são campos distintos.
- Schema público: versionado (`schemaVersion`, semver), allowlist estrita (campos desconhecidos rejeitados), valores numéricos com estado explícito: observado | zero observado | indisponível | incompleto | parcial | futuro.
- Cobertura: cada período informa a cobertura por fonte; períodos parciais e futuros nunca são apresentados como zero.
