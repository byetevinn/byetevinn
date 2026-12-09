# Baseline CI/CD — DEVOPS v0.7.0

Registro inicial e medições observadas durante a entrega DEVOPS `v0.7.0`. Pesquisa inicial relatou 49 runs, mediana 182s, P90 376s, P95 804s, máximo 933s; baseline histórica 92s com amostra/escopo diferentes.

## Baseline direta (#252)

- Run `48098720995` (Ubuntu 26.04): E2E cancelado durante APT.
- Run `48104780853`, job `147613584637` (Ubuntu 24.04): Playwright setup ~841s, build ~12s, 30/127 testes aprovados em ~26s antes de timeout. Node 22/24 verdes.
- Run `48139274604` (HEAD `889b43f`): `classify` 7s, `check (node 24)` 1m55s, `check (node 22)` 2m12s, `e2e (dashboard smoke)` 3m19s (127/127 testes em 2.1m com APT).

## Ambiente E2E (#254)

- Imagem oficial fixada: `mcr.microsoft.com/playwright:v1.65.2-noble@sha256:d25b33f3d4d72b7cdc149823ebe8ced8df5d9cd2ceb543cfc92e1bfac071d2e5` (Playwright 1.65.2 em Ubuntu 24.04 Noble), eliminando APT repetitivo e download de browser no job E2E.
- Fallback documentado: caso a imagem oficial fique indisponível ou desalinhada, retornar para `runs-on: ubuntu-24.04` com `actions/cache` em `~/.cache/ms-playwright` e APT limitado (`Acquire::Retries "2"`, `Timeout "15"`, `Languages "none"`) + `playwright install --with-deps chromium`.

## Medições pós-mudança observadas (classe FULL)

Todas as entregas `#254–#259` alteraram workflows, classificadores, hooks ou configurações globais e foram executadas na classe `FULL`:

| PR / Issue         | Run           | `classify` | `check (node 24)` | `check (node 22)` | `e2e` | `gate` |
| ------------------ | ------------- | ---------: | ----------------: | ----------------: | ----: | -----: |
| #261 (#254)        | `48140784039` |         8s |             2m25s |             2m00s | 2m41s |      — |
| #262 (#253)        | `48142536993` |         8s |             2m01s |             2m17s | 2m25s |      — |
| #263 (#255)        | `48144074193` |         8s |             1m50s |             2m08s | 3m13s |      — |
| #264 (#256)        | `48146718813` |         9s |             1m56s |             2m16s | 3m05s |      — |
| #265 (#257)        | `48148062828` |         8s |             2m10s |             1m45s | 3m06s |     8s |
| #266 (#258)        | `48149601598` |         7s |             2m39s |             2m05s | 2m25s |     8s |
| #267 (#259)        | `48150932803` |        16s |             2m03s |             2m55s | 2m22s |     6s |
| #268 (#260)        | `48152301273` |         8s |             2m05s |             2m28s | 2m30s |     8s |
| #269 (#260)        | `48154149978` |         5s |             2m02s |             2m56s | 2m37s |     6s |
| #276 (v0.7.1 reg)  | `48160344262` |         8s |             2m04s |             1m52s | 2m50s |     7s |
| #277 (#270 COR-01) | `48162198763` |         9s |             1m50s |             2m45s | 2m34s |     7s |
| #278 (#271 COR-02) | `48163637554` |         8s |             2m42s |             2m10s | 2m30s |     8s |
| #279 (#272 COR-03) | `48165030612` |        20s |             2m02s |             3m02s | 2m43s |     6s |
| #280 (#273 COR-04) | `48166419382` |        11s |             2m43s |             2m51s | 2m39s |     9s |

Medições locais observadas:

- `pnpm build`: ~11.8s (DAG nativo do pnpm).
- `pnpm check:full`: 1m23s–1m34s (125 arquivos de teste, 1028–1040 testes, duplicação 1.14–1.16%).
- `pnpm check:changed` (`FAST` docs-only, PR `#281`): `2.26s`.
- `pnpm check:affected` (`STANDARD` UI, PR `#282`): `21.17s` (DAG 4 pacotes, 29 arquivos / 187 testes em `5.53s`).

## Medições remotas observadas por classe (`FAST` e `STANDARD`)

| Classe     | PR     | Run           | `classify` |      `check (node 24)` |     `check (node 22)` |                       `e2e` | `gate` | Wall-clock total |
| ---------- | ------ | ------------- | ---------: | ---------------------: | --------------------: | --------------------------: | -----: | ---------------: |
| `FAST`     | `#281` | `48167350381` |         7s |  17s (`check:changed`) |           — (omitido) |                     skipped |    11s |          **39s** |
| `STANDARD` | `#282` | `48169386263` |         6s | 45s (`check:affected`) | 39s (`test:affected`) | 2m21s (`test:e2e:affected`) |     7s |        **2m39s** |

## Branch protection (antes e depois)

- Antes: `strict: true`, `enforce_admins: true`, `required_linear_history: true`, `contexts: ["check (node 22)", "check (node 24)", "classify", "e2e (dashboard smoke)"]`.
- Depois: `strict: true`, `enforce_admins: true`, `required_linear_history: true`, `contexts: ["gate"]`.

## Limitações documentadas

- Amostras remotas de `FAST` (`n=1`, 39s) e `STANDARD` (`n=1`, 2m39s) comprovam o funcionamento proporcional ponta a ponta, mas são insuficientes para P50/P95 estatísticos; percentis por classe serão calculados após >= 5 execuções naturais.
- Em conta pessoal do GitHub sem _required workflows_ organizacionais, alterações em `.github/workflows/**` exigem `FULL` e revisão explícita do mantenedor/orquestração.
- Sem acesso a billing, não há afirmação de economia faturável; comparações distinguem wall-clock do job mais longo versus soma de minutos de runners.
- Na `v0.7.2`, o reuso cruzado `PR -> main` e o cache local seletivo de resultado foram desativados por segurança (preservando o cache de dependências `pnpm` e a execução proporcional `FAST`/`STANDARD`/`FULL` na `main`); economia local (`2.26s` / `21.17s`) permanece comprovada e amostras pós-merge serão acumuladas naturalmente durante a A20.
