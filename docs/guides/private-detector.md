# Detector Privado Autenticado (Guia de Instalação)

Este guia descreve o detector barato de mudanças autenticadas para o **repositório privado de estado**, implementado em [detect-private.ts](../../scripts/ops/detect-private.ts) e no template [detect-private.template.yml](./detect-private.template.yml).

## Fronteira de Segurança e Privacidade

- **Ambiente exclusivo:** roda **apenas** no repositório privado de estado usando `secrets.SOURCE_READ_TOKEN`. Nunca referenciar `SOURCE_READ_TOKEN` em workflows públicos, caches públicos, artefatos ou browser.
- **Sinal opaco:** emite apenas `OpaqueSignal` (`origin: 'private-detector'`, `signalId`, `issuedAt`, `nonce`, `hmac`), sem nomes de repositórios, payloads ou credenciais.
- **Checkout imutável:** fixa `byetevinn/byetevinn` em `vars.BYETEVINN_CODE_SHA` (40 hex), nunca em branch móvel (`main`).
- **Distinção operacional:** este template usa GitHub Actions no repositório privado de estado (sem scheduler externo/WSL e sem relação com agendamento recusado no ChatGPT).

## Limites, Custo ($0) e Resiliência

- **Orçamento GitHub Free (2.000 min/mês em repo privado):** um `cron` de 15 minutos (`*/15 * * * *`) gera ~2.880 execuções/mês e excede a franquia gratuita. Por isso, o cron fica **desabilitado por padrão** no template; a operação sem custo ($0) combina `detect-public.yml` (grátis em repo público) com o fallback de 6 h (`23 */6 * * *`) e a reconciliação diária (`17 3 * * *`) já embutidos em `collect-publish.yml`.
- **ETag condicional:** envia `If-None-Match` para `/users/<login>/events?per_page=5`; `304 Not Modified` não dispara coleta e ignora auto-pushes em `refs/heads/generated`.
- **Retry seguro:** até 3 tentativas em `429`/`5xx` ou erro transitório de rede; em falha persistente retorna `probe-error` sem corromper o `etag` nem perder `pendingDispatch`.
- **Limite global combinado no receptor:** `verify-signal.ts` (`consumeOpaqueSignal(..., { enforceQuota: true })`) persiste `signals/quota.json` em `state.sqlite` sob `withStateLock` e impõe **cooldown de 15 minutos** e **teto combinado de 12 dispatches/dia (UTC)** somando `public-detector` e `private-detector`. Execuções de fallback (`schedule` 6 h e reconciliação diária) não consomem o teto de dispatch.
- **Single-writer e anti-replay:** `concurrency.group: byetevinn-private-detect` (`cancel-in-progress: false`) no detector e `verify-signal.ts` + `SEEN_SIGNALS_PATH` + `withStateLock` no receptor `collect-publish.yml`.

## Instalação no Repositório Privado

1. Copie [detect-private.template.yml](./detect-private.template.yml) para `.github/workflows/detect-private.yml` no repositório privado de estado.
2. Garanta os secrets `SOURCE_READ_TOKEN`, `PUBLIC_SIGNAL_SECRET` e `STATE_DISPATCH_TOKEN` (PAT com escopo mínimo para `repository_dispatch` como ator `byetevinn`, nunca `SOURCE_READ_TOKEN` nem `GITHUB_TOKEN`), além de `vars.BYETEVINN_CODE_SHA` e `vars.BYETEVINN_PRIVATE_DETECT_ENABLED=true`.
3. O receptor `.github/workflows/collect-publish.yml` aceita `repository_dispatch` dos tipos `metrics-public-signal` e `metrics-private-signal`, valida `github.actor == 'byetevinn'` e executa `verify-signal.ts --state-dir ../.private-state --require-hmac`.
