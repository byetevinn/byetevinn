# Setup local

Requisitos: Node 22.16+ (`.nvmrc`), pnpm 10 (`corepack enable`).

```
pnpm install --frozen-lockfile
pnpm check        # formatação, lint, typecheck, testes, limites de linhas, build
pnpm test
pnpm format
```

Hooks: pre-commit (prettier + eslint) e commit-msg (commitlint). Variáveis: ver `.env.example` (sem secrets).
