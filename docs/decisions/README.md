# Decisões de arquitetura (ADRs)

- [0001 — Monorepo pnpm e ferramentas](0001-monorepo-e-ferramentas.md)
- [0002 — Fronteiras de módulos](0002-fronteiras-de-modulos.md)
- [0003 — Persistência e publicação](0003-persistencia-e-publicacao.md) (aceito: JSON mensal)
- [0004 — Tempo, eventos e schema público](0004-tempo-eventos-e-schema-publico.md)
- [0005 — CI x execução privilegiada](0005-ci-e-execucao-privilegiada.md)
- [0006 — Frequências e fallback](0006-frequencias-e-fallback.md)

Dependências aprovadas: ver ADR 0001 (ferramentas) e acrescentar aqui ao adotar novas (Zod, Octokit, React, Vite, Tailwind, Recharts, i18next, Playwright conforme as issues correspondentes).

## Dependências aprovadas

| Dependência | Uso | Justificativa |
|---|---|---|
| typescript (6.0), typescript-eslint | tipagem estrita, lint | Base obrigatória; 7.x ignorada até suporte do typescript-eslint |
| zod | contratos e validação de respostas | Schemas explícitos (stack obrigatória) |
| @octokit/core | transporte REST/GraphQL | Cliente oficial (stack obrigatória) |
| vitest, tsx | testes e scripts | Stack obrigatória; scripts em TS sem nova linguagem |
| eslint, prettier, husky, @commitlint/* | qualidade e commits | Governança (#2, #6) |
| `node:fs`, `node:crypto` | persistência local (`packages/storage`) | Biblioteca padrão; sem dependência nova |
| `node:sqlite` | **apenas** benchmark (`scripts/bench`) | Sem dependência; SQLite não adotado (ADR 0003) |

Pendentes de aprovação ao serem adotadas: React, Vite, Tailwind, Recharts, i18next, Playwright (Wave 03).
