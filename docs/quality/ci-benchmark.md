# Baseline CI/CD — DEVOPS v0.7.0

Registro inicial; não é benchmark pós-implementação. Pesquisa relatou 49 runs, mediana 182s, P90 376s, P95 804s, máximo 933s; baseline histórica 92s com amostra/escopo diferentes. Confirmar amostra, filtro e comparabilidade antes de usar como ganho comprovado.

Evidência direta: PR #252, run 48098720995: E2E cancelado durante APT no Ubuntu 26.04. Run 48104780853, job 147613584637, Ubuntu 24.04: Playwright setup ~841s, build ~12s, 30/127 testes aprovados em ~26s antes de timeout; não é E2E aprovado. Node 22/24 verdes. APT foi gargalo, não regressão comprovada do dashboard.

Coletar antes/depois por classe, cold/warm, SHA/run: fila, setup, cache, build, testes, E2E, wall-clock, minutos acumulados, falha/cancelamento/flakiness, CPU/RAM local. Metas 15–45s FAST, 45–120s STANDARD, 3–5min FULL e release 10–15min são hipóteses. Sem acesso a billing, não afirmar economia faturável. Comparar escopo equivalente; não inventar amostra ou redução. Resultados e limitações serão registrados na #260.
