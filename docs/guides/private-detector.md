# Detector Privado Autenticado (Guia de Instalação)

Este guia descreve o detector barato de mudanças autenticadas para o **repositório privado de estado**, implementado em [detect-private.ts](../../scripts/ops/detect-private.ts) e no template [detect-private.template.yml](./detect-private.template.yml).

## Fronteira de Segurança e Privacidade

- **Ambiente exclusivo:** roda **apenas** no repositório privado de estado usando `secrets.SOURCE_READ_TOKEN`. Nunca referenciar `SOURCE_READ_TOKEN` em workflows públicos, caches públicos, artefatos ou browser.
- **Sinal opaco:** emite apenas `OpaqueSignal` (`origin: 'private-detector'`, `signalId`, `issuedAt`, `nonce`, `hmac`), sem nomes de repositórios, payloads ou credenciais.
- **Distinção operacional:** este template usa GitHub Actions no repositório privado de estado (sem scheduler externo/WSL e sem relação com agendamento recusado no ChatGPT).

## Limites e Resiliência

- **ETag condicional:** envia `If-None-Match` para `/users/<login>/events?per_page=5`; `304 Not Modified` não dispara coleta e ignora auto-pushes em `refs/heads/generated`.
- **Retry seguro:** até 3 tentativas em `429`/`5xx` ou erro transitório de rede; em falha persistente retorna `probe-error` sem corromper o `etag` nem perder `pendingDispatch`.
- **Cooldown e teto diário:** respeita intervalo mínimo de **15 minutos** entre dispatches e teto de **12 dispatches/dia** (UTC), preservando `pendingDispatch` em cache via `actions/cache/save` com `if: always()`.
- **Single-writer e anti-replay:** `concurrency.group: byetevinn-private-detect` (`cancel-in-progress: false`) no workflow e verificação via `verifyOpaqueSignal` + `SEEN_SIGNALS_PATH` + `withStateLock` no receptor privado.

## Instalação no Repositório Privado

1. Copie [detect-private.template.yml](./detect-private.template.yml) para `.github/workflows/detect-private.yml` no repositório privado de estado.
2. Configure os secrets `SOURCE_READ_TOKEN` e `BYETEVINN_SIGNAL_SECRET` e a variável `BYETEVINN_PRIVATE_DETECT_ENABLED=true` no repositório privado.
3. No workflow receptor (`collect-and-publish.yml`), valide o payload recebido com `verifyOpaqueSignal(..., { requireHmac: true })` sob lock de estado (`withStateLock`).
