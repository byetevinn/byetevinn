# Operação local do motor de métricas

> A20: [recuperação histórica](../product/historical-recovery.md) e [sincronização incremental](../product/incremental-sync.md) definem a operação-alvo aprovada. Este guia contém também descrições históricas; a operação account-first remota já existe, mas a recuperação integral e a cadência de 5 min ainda exigem homologação. Não presumir disponibilidade por configuração do cron.

Tudo abaixo roda **localmente**, sem GitHub Actions. A automação agendada de produção continua reservada à Wave 04. O modo ao vivo (`sync` sem `--fixtures`) exige o `authorization.json` privado do mantenedor e um token (ver `docs/security/auth.md`) e **ainda não foi validado contra a API real** (#7); a simulação usa dados sintéticos determinísticos.

## Comandos

| Comando                                              | O que faz                                                                                          |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm check`                                         | formatação, lint, build real, artefatos, typecheck, testes, limites, contratos, privacidade, links |
| `pnpm metrics:sync [--dry-run] [--fixtures]`         | sincronização incremental (retoma janelas interrompidas)                                           |
| `pnpm metrics:backfill --from YYYY-MM-DD [--to ...]` | histórico por janela mensal, retomável                                                             |
| `pnpm metrics:reconcile [--days N]`                  | relê uma janela e corrige atrasados, alterados e removidos                                         |
| `pnpm run doctor [--online]` / `pnpm metrics:doctor` | diagnóstico (`pnpm doctor` colide com o comando nativo do pnpm; use `run`)                         |

Opções: `--state-dir`, `--out FILE`, `--budget N`, `--json`, `--help`. Códigos de saída: `0` completo, `1` erro, `2` parcial/cobertura incompleta, `3` bloqueado, `64` uso.

Exemplo reproduzível (sintético): `pnpm metrics:sync --fixtures --state-dir .private-state --out out/dataset.json`, depois `pnpm metrics:reconcile --fixtures --days 7`. O dataset gerado tem `synthetic: true` e o gate recusa publicá-lo como real (`SYNTHETIC_MISMATCH`).

## Fluxo

fontes elegíveis (autorizadas para **coleta**) → coletores paginados com orçamento compartilhado → normalização/validação → upsert idempotente + checkpoint **no mesmo commit** → dias afetados → agregados incrementais (somente fontes autorizadas para **divulgação**) → indicadores e recordes → dataset candidato → contrato → gate de privacidade → dataset aprovado → hash de conteúdo (nada é reescrito se o conteúdo efetivo não mudou).

## Estado privado (`.private-state/`, nunca versionado)

`manifest.json`, `events/YYYY/MM.json`, `checkpoints/`, `coverage/`, `indexes/day-state.json` (cache), `published/` (último aprovado e hashes), `journal/` e `staging/` (transitórios). Commit multi-arquivo: staging → marcador de journal (ponto de commit) → roll-forward; uma execução interrompida é recuperada ao abrir o estado. Escritor único por lease em gerações (`lock/<n>.json`, TTL 30 min, renovação em 1/3); lease vencido é assumido por criação exclusiva da próxima geração (ver runbook, seção 11).

## Dry-run

Copia o estado para memória e executa tudo (coleta, agregação, gate). **Não** grava estado, checkpoints, saída nem branches, e não cria commits.

## Recuperação e rollback

- Estado corrompido (manifesto inválido, partição adulterada, checkpoint inválido): a abertura falha com código; nada é "consertado" em silêncio. Restaurar com `restoreBackup` (backup verificado por hash) e reexecutar `reconcile`.
- Fonte revogada: sai dos agregados públicos na execução seguinte (a lista de divulgação define os agregados); eventos antigos permanecem apenas no estado privado até purga explícita. Dados já publicados no histórico Git público não podem ser retirados por esta ferramenta.
- Mudança de autorização ou de metodologia invalida o resultado público anterior e reconstrói o cache.

## Limites

Sem adaptador de repositório privado (apenas o contrato `StateFs`); Actions Cache/artefatos não são fonte permanente. Frequência de 5 minutos não está comprovada em produção (ver `docs/quality/benchmarks.md`).

## Observações operacionais

- Um PR ou uma issue reaberta pode deixar um evento antigo (ex.: fechado sem merge) no estado até a reconciliação; `pnpm metrics:reconcile` o remove quando a enumeração da janela é completa.
- Orçamento esgotado, falha de coletor ou lacuna resultam em saída 2 e checkpoint retomável; nenhum backfill com lacunas é dado como completo.
- Backup e retenção: `createBackup`/`restoreBackup` (verificados por hash) e `applyRetention` (remove partições mensais antigas e registra `retainedFrom`) são operações do pacote `storage`, executadas sob demanda; não há retenção automática. Backups ficam em `backups/` dentro do estado privado.

## Eficiência de API, caches e cotas

- **Telemetria por recurso (`--json`)**: `RunReport.telemetry` separa `core` (REST), `search` (Search API) e `graphql` (pontos e chamadas), além de `retries`, `notModified` (`304`) e `bytes` — apenas contagens agregadas, sem identificadores privados.
- **Rate limit e `403`**: secondary rate limit (`403` com indicador ou `Retry-After`) aplica backoff com fallback mínimo de `60s`; `403` de permissão falha sem retry.
- **Caches segregados e revogáveis**:
  - **Inventário (`/user/repos`)**: revalidado a cada execução via ETag condicional (`304 Not Modified` sem consumo de cota primária REST), com `affiliation=owner` quando não há repositórios não próprios em `collect`, garantindo detecção imediata de `pushedAt`, visibilidade, transferências e revogações.
  - `cache/etags.json` (`schemaVersion: 2`): armazenamento limitado (até `500` entradas, `2 MiB` totais, `256 KiB` por entrada, TTL `24h`) restrito a metadados minimizados (`/user/repos` e `/repos/.../languages`, nunca `/commits` ou `/search/`), segregado por `authorization.json`, `purpose` e `methodologyVersion`, e gravado sob o lock F49. Respostas `304 Not Modified` não consomem cota primária REST.
  - Linguagens: cache próprio com TTL de `6h` (`languages-cache.ts`).
- **Poda segura de commits ociosos**: em `sync`, `github-commits` ignora repositórios cujo `pushedAt` é estritamente anterior a `window.from - 5m` (que já inclui o overlap de `24h`), preservando `backfill` e `reconcile` completos.
- **Cadências de 5/10/15 min**: devem ser dimensionadas pelas projeções por recurso (`core/h <= 5.000`, `graphql/h <= 5.000` pontos, `search/min <= 30`), mantendo reserva operacional para outros agentes/usuários.

## Armazenamento remoto (repositório privado auxiliar)

O estado privado (`state.sqlite` transacional F49 via `node:sqlite`, `checkpoints/`, `events/`, `inventory/`, `cache/etags.json`, `signals/seen.json`) é persistido em repositório Git **estritamente privado** sob conta do mantenedor, referenciado apenas por `${{ secrets.BYETEVINN_STATE_REPO }}` (Secret — nunca `vars` nem divulgado em código/logs públicos). `authorization.json` e `BYETEVINN_SEAL_KEY` nunca são gravados no Git: são injetados em memória via GitHub Secrets (`BYETEVINN_AUTHORIZATION_JSON`, `PUBLICATION_SEAL_KEY`) no ambiente protegido `production`.

## Automação e publicação (preparadas, desativadas)

Workflows de produção ficam como **templates inativos** em `ops/workflows/`:

- `detect-public.yml` (repo público, `ubuntu-slim`, `2-57/5 * * * *`): consulta exclusivamente `events/public` via ETag condicional, ignora commits próprios em `refs/heads/generated`, persiste pendência até confirmação `2xx` e envia sinal opaco assinado por HMAC-SHA256 via `repository_dispatch`.
- `private-collect-publish.yml` (repo privado auxiliar, `ubuntu-latest`, `repository_dispatch` + `17 * * * *` complementar para atividade privada + `17 3 * * *` reconciliação diária): valida HMAC obrigatório + anti-replay durável (`verify-signal.ts`) em `state.sqlite`, faz checkout do código público por SHA/ref confiável e publica apenas agregados aprovados na branch `generated`.
- `deploy-pages.yml` (repo público): build estático e deploy condicional no GitHub Pages.
- `collect-publish.yml`: template de simulação legado mantido apenas para a suíte `workflow-cycles.test.ts` (não copiar para `.github/workflows/` do repo público).

A publicação usa `pnpm publish:validate|prepare|dry-run|run` e é desativada por padrão (`BYETEVINN_AUTOMATION_ENABLED`, `BYETEVINN_DETECT_ENABLED`, `BYETEVINN_PAGES_ENABLED`). Procedimento completo de ativação, credenciais, revogação, backup e custos: [Runbook](runbook.md). Decisões: [ADR 0007](../decisions/0007-procedencia-publicacao-e-retencao.md), [ADR 0008](../decisions/0008-sqlite-transacional-estado-privado.md).
