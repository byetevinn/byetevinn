# Setup local

Requisitos: Node 22.16+ (`.nvmrc`), pnpm 10 (`corepack enable`).

```
pnpm install --frozen-lockfile
pnpm check        # formatação, lint, typecheck, testes, limites de linhas, build
pnpm test
pnpm format
```

Hooks: pre-commit (prettier + eslint) e commit-msg (commitlint). Variáveis: ver `.env.example` (sem secrets).

## Build e verificação

`pnpm check` executa, nesta ordem: formatação, lint, **build real** (`tsc` por pacote, saída em `dist/`), `verify:build` (artefatos existem, sem testes no `dist`, exports declarados importáveis pelo Node), typecheck (raiz e pacotes), testes, limites de linhas, contratos, privacidade (tokens/chaves em arquivos) e links relativos. Um pacote sem `build` ou sem `dist/` falha: o build não é um no-op silencioso.

Os testes usam as fontes (alias do Vitest); os pacotes publicam `dist/`. Para scripts como `pnpm run doctor`, rode `pnpm build` antes.

Links externos não são verificados (check offline e determinístico); alvos planejados no roadmap (READMEs, `docs/data/metrics.md`…) estão em `FUTURE_TARGETS` (`scripts/checks/check-links.ts`).

## CI remota

`.github/workflows/ci.yml` roda em PRs e na `main` com Node 22 e 24, `pnpm install --frozen-lockfile` e `pnpm check`, permissões `contents: read`, sem secrets e com Actions fixadas por SHA. A publicação/deploy (Pages) pertence à issue #31 e **não** está implementada.

## Ambiente recomendado (WSL)

Use um clone **dentro do WSL** (`~/dev/...`), não em `\wsl.localhost\...` acessado pelo Windows: o pnpm e os hooks do Husky falham ou ficam lentos em caminhos UNC. Instale Node 22.16+ (ou 24) e `corepack enable` dentro do WSL e faça commits pelo git do WSL (o hook chama `pnpm`).
