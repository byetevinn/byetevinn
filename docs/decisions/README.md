# Decisões de arquitetura (ADRs)

- [0001 — Monorepo pnpm e ferramentas](0001-monorepo-e-ferramentas.md)
- [0002 — Fronteiras de módulos](0002-fronteiras-de-modulos.md)
- [0003 — Persistência e publicação](0003-persistencia-e-publicacao.md) (aceito: JSON mensal)
- [0004 — Tempo, eventos e schema público](0004-tempo-eventos-e-schema-publico.md)
- [0005 — CI x execução privilegiada](0005-ci-e-execucao-privilegiada.md)
- [0006 — Frequências e fallback](0006-frequencias-e-fallback.md)
- [0007 — Procedência, publicação consistente e retenção](0007-procedencia-publicacao-e-retencao.md)
- [0008 — SQLite transacional para estado privado local (F49)](0008-sqlite-transacional-estado-privado.md)
- [0009 — Agregados autorais públicos e privados (A19.2)](0009-agregados-autorais-publicos-e-privados.md)

Dependências aprovadas: ver ADR 0001 (ferramentas) e acrescentar aqui ao adotar novas (Zod, Octokit, React, Vite, Tailwind, Recharts, i18next, Playwright conforme as issues correspondentes).

## Dependências aprovadas

| Dependência | Uso | Justificativa |
|---|---|---|
| typescript (6.0), typescript-eslint | tipagem estrita, lint | Base obrigatória; 7.x ignorada até suporte do typescript-eslint |
| zod | contratos e validação de respostas | Schemas explícitos (stack obrigatória) |
| @xmldom/xmldom 0.9.12 | parser XML real no guard de SVG | Substitui verificação por regex; sem rede, DTD/entidades recusados antes do parse (ADR/F38) |
| @octokit/core | transporte REST/GraphQL | Cliente oficial (stack obrigatória) |
| vitest, tsx | testes e scripts | Stack obrigatória; scripts em TS sem nova linguagem |
| jscpd 5.4.3 (dev, raiz) | gate de duplicação ≤ 3% (`check:duplication`) | Detecção entre workspaces em uma execução; sem serviço externo, credenciais ou custo (`docs/quality/duplication.md`) |
| eslint, prettier, husky, @commitlint/* | qualidade e commits | Governança (#2, #6) |
| `node:fs`, `node:crypto` | persistência local (`packages/storage`) | Biblioteca padrão; sem dependência nova |
| `node:sqlite` | persistência local transacional (`packages/storage`, ADR 0008) e benchmark | Biblioteca padrão em Node 22/24; sem dependência externa |
| react, react-dom, vite | aplicação estática (`apps/dashboard`) | Stack obrigatória da Wave 03 (#24) |
| tailwindcss, lucide-react, recharts | UI, ícones e gráficos (`apps/dashboard`) | Stack obrigatória da Wave 03 (#24–#27) |
| i18next, react-i18next | internacionalização EN/PT-BR no frontend | Stack obrigatória da Wave 03 (#24) |
| @playwright/test, @testing-library/react, jsdom | smoke E2E e testes de componentes | Validação visual e de componentes (#24, #64) |
| @daypicker/react 10.0.2 (MIT) | seletor temporal unificado (`DateRangePicker`, `TZDate`) | Compatível com React 19 e TS 6; suporte nativo a `America/Sao_Paulo` e locales EN/PT-BR; carregado sob demanda (lazy popover) sem impactar o bundle inicial |
