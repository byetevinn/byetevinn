# Contribuindo

Leia `AGENTS.md` antes de qualquer alteração: ele define idiomas, commits, branches, limites de linhas, privacidade e Definition of Done.

## Setup

Node 22.16+ (`.nvmrc`), pnpm 10. Detalhes em `docs/setup.md`.

```
pnpm install --frozen-lockfile
pnpm check
```

## Fluxo

1. Escolha ou abra uma issue (template em `.github/ISSUE_TEMPLATE/`).
2. Crie uma branch em inglês (`feat/…`, `fix/…`, `docs/…`).
3. Commits no formato `tipo(escopo): descrição em português` (Commitlint valida).
4. Rode `pnpm check`. Abra o PR com o template preenchido; marque apenas o que foi comprovado.
5. Integração por squash após checks aprovados.

## Regras

- Código ≤ 300 linhas por arquivo (testes ≤ 400), TypeScript strict, sem `any` injustificado.
- Nunca inclua tokens, dados privados, nomes de repositórios privados ou respostas brutas de APIs em código, issues, PRs, logs ou fixtures.
- Dependências novas só com justificativa (ADR).

## Métricas e limitações

As métricas são indicadores de atividade agregados e não medem qualidade ou esforço humano. Detalhes de metodologia em `docs/metrics.md` (em construção).
