# Baseline CI/CD — DEVOPS v0.7.0

Registro inicial; não é benchmark pós-implementação. Pesquisa relatou 49 runs, mediana 182s, P90 376s, P95 804s, máximo 933s; baseline histórica 92s com amostra/escopo diferentes. Confirmar amostra, filtro e comparabilidade antes de usar como ganho comprovado.

Evidência direta: PR #252, run 48098720995: E2E cancelado durante APT no Ubuntu 26.04. Run 48104780853, job 147613584637, Ubuntu 24.04: Playwright setup ~841s, build ~12s, 30/127 testes aprovados em ~26s antes de timeout; não é E2E aprovado. Node 22/24 verdes. APT foi gargalo, não regressão comprovada do dashboard.

Run 48139274604 (PR #252, HEAD `889b43f9f94e00a10cd077c687b80b41a4963f07`): `classify` 7s, `check (node 24)` 1m55s, `check (node 22)` 2m12s, `e2e (dashboard smoke)` 3m19s (127/127 testes em 2.1m com cache frio de APT/Chromium).

## Ambiente E2E (#254)

- Imagem oficial fixada: `mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5` (Playwright 1.65.2 em Ubuntu 24.04 Noble), eliminando APT repetitivo e download de browser no job E2E.
- Fallback documentado: caso a imagem oficial fique indisponível ou desalinhada, retornar para `runs-on: ubuntu-24.04` com `actions/cache` em `~/.cache/ms-playwright` e APT limitado (`Acquire::Retries "2"`, `Timeout "15"`, `Languages "none"`) + `playwright install --with-deps chromium`.

Coletar antes/depois por classe, cold/warm, SHA/run: fila, setup, cache, build, testes, E2E, wall-clock, minutos acumulados, falha/cancelamento/flakiness, CPU/RAM local. Metas 15–45s FAST, 45–120s STANDARD, 3–5min FULL e release 10–15min são hipóteses. Sem acesso a billing, não afirmar economia faturável. Comparar escopo equivalente; não inventar amostra ou redução. Resultados e limitações serão registrados na #260.
