# Runbook de ativação e operação (Wave 04)

Nada aqui está ativo. Cada passo marcado **[mantenedor]** exige uma decisão ou credencial que só o mantenedor pode fornecer. Não coloque tokens em issues, PRs, commits, logs ou arquivos versionados.

## 0. Estado atual

| Item                                           | Estado                                                          |
| ---------------------------------------------- | --------------------------------------------------------------- |
| Coleta, estado, gate, publicador, status, SVGs | implementado e testado localmente (dados sintéticos)            |
| Workflows de produção (`ops/workflows/*.yml`)  | **templates inativos**; nada em `.github/workflows/` além da CI |
| Estado privado remoto, `generated`, Pages      | **não criados / não ativados**                                  |
| CORS, cache do GitHub, URLs reais do Pages     | **não validados** (dependem de publicação autorizada)           |

## 1. Pré-requisitos e autorizações [mantenedor]

1. Autorização de coleta e de divulgação por fonte (`authorization.json`, estado privado).
2. Reconhecer a limitação do calendário oficial (`officialAggregate: "acknowledged"`) ou mantê-lo retido.
3. Criar o **repositório privado de estado** (não é criado pela ferramenta).
4. Decidir o local de execução (seção 12) e aprovar eventuais custos.

## 2. Credenciais com permissões mínimas [mantenedor]

Use tokens _fine-grained_ separados (ou mecanismo equivalente). `GITHUB_TOKEN` não acessa outros repositórios.

| Secret (ambiente `production`) | Permissão mínima                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| `SOURCE_READ_TOKEN`            | leitura das fontes autorizadas                                                             |
| `STATE_REPO_TOKEN`             | Contents: read/write **somente** no repositório privado de estado                          |
| `PUBLISH_TOKEN`                | Contents: write no repositório público; a regra da branch `generated` deve permitir o push |
| `PUBLICATION_SEAL_KEY`         | chave aleatória com ≥ 32 caracteres (selo de procedência)                                  |

Variáveis: `BYETEVINN_STATE_REPO` (`owner/nome`), `BYETEVINN_AUTOMATION_ENABLED`, `BYETEVINN_PAGES_ENABLED`.

## 3. Bootstrap do estado e da publicação

1. Clone o repositório privado de estado em `.private-state/` e crie `authorization.json` (veja `docs/security/auth.md`).
2. `pnpm metrics:sync --dry-run --state-dir .private-state` (simula, não grava).
3. Primeira publicação, **explícita**: `pnpm metrics:sync --state-dir .private-state --bootstrap --anchor-file <caminho fora do estado>`. Sem `--bootstrap`, um estado publicado vazio bloqueia.
4. Guarde o arquivo de âncora **fora do diretório de estado**, idealmente em um local privado separado (outro repositório privado ou armazenamento do mantenedor). O template usa `.private-state/anchor/`, que protege contra perda parcial de `published/` mas **não** contra a perda do repositório de estado inteiro (finding N4 em `docs/quality/audit-2026-12.md`).

## 4. Publicação

Sequência operacional (o template do workflow faz exatamente isto):

1. `pnpm metrics:sync …` com `BYETEVINN_SEAL_KEY` (≥ 32 caracteres): sem ela uma execução real que persiste **bloqueia** (`seal-key-missing`, saída 3); chave curta → `seal-key-invalid`. O valor nunca é impresso.
2. Persistir o estado privado (**sempre**, inclusive após saída 2: os checkpoints parciais não podem se perder). O lease local (`lock/`) **não** é persistido (`git add -A -- . ':(exclude)lock'`): a exclusão entre execuções vem do `concurrency` do workflow, e um lease vivo commitado bloquearia a execução seguinte.
3. `pnpm publish:run --state .private-state --repo <cópia da generated> --phase begin` grava a **intenção** (`published/pending.json`) antes de qualquer push; persistir o estado de novo.
4. `… --phase push` envia, **verifica o que o remoto contém** (cada arquivo, byte a byte) e só então registra a divulgação (`published/disclosed.json`); persistir o estado de novo. `--phase all` (padrão) executa 3 e 4 em sequência.

Estados de um snapshot: candidato → aprovado (`approved.json`, interno) → pendente (`pending.json`) → divulgado (`disclosed.json`) → invalidado (`invalidation.json`). O gate de privacidade usa o histórico **divulgado** (ou pendente, de forma conservadora), nunca um aprovado que não foi publicado.

`pnpm publish:validate` e `pnpm publish:dry-run` não gravam nada. `publish:run` e `publish:invalidate` exigem `BYETEVINN_PUBLISH_ENABLED=1` e `BYETEVINN_PUBLIC_REPO=owner/nome` (o `origin` da cópia precisa ser esse repositório; só a branch `generated` é aceita; edições locais não commitadas recusam a execução). `publish:run` também exige `BYETEVINN_SEAL_KEY`; **a retirada não depende dela** (`publish:invalidate` funciona sem chave). Crie a branch `generated` (órfã, só `data/` e `svg/`) **[mantenedor]** antes do primeiro `publish:run`.

Códigos de saída do publicador: **0** publicado, inalterado (no-op legítimo), dry-run, recuperado, invalidado ou intenção registrada · **1** erro (selo inválido, estado adulterado, fronteira Git violada) · **3** desativado · **4** rejeitado (`conflict`: o remoto recusou como não fast-forward; `refused`: recusa não recuperável, p.ex. permissão) · **5** base obsoleta após as tentativas · **64** uso. Conflitos recuperáveis re-sincronizam, reconstroem e revalidam até 3 vezes; nunca há force push.

Recuperação (a próxima execução decide pelo conteúdo remoto, sem intervenção): push falhou → a intenção permanece e o envio se repete; push ok mas o registro privado se perdeu → o publicador vê que o remoto já contém exatamente o pacote e registra (`recovered`). Fronteira Git: só a branch autorizada (nunca `main`/`master`), nada pré-staged, symlinks recusados, só `data/` e `svg/`.

## 5. Ativar a sincronização [mantenedor]

1. No repositório privado auxiliar (compatível com GitHub Free via **Repository Actions Secrets**, sem `environment` pago), instale `ops/workflows/private-collect-publish.yml` em `.github/workflows/collect-publish.yml` e configure os Repository Secrets (`SOURCE_READ_TOKEN`, `PUBLISH_TOKEN`, `PUBLICATION_SEAL_KEY`, `PUBLIC_SIGNAL_SECRET`, `BYETEVINN_AUTHORIZATION_JSON`) e a variable `BYETEVINN_CODE_SHA` com um SHA imutável de 40 hex da `main` de `byetevinn/byetevinn`.
2. **Antes de habilitar** qualquer flag: execute manualmente `workflow_dispatch` com `dry_run=true` na `main` (o gate permite ensaio manual seguro com `BYETEVINN_MANUAL_PUBLISH_ENABLED=false` e `BYETEVINN_AUTOMATION_ENABLED=false`).
3. Inicialize a branch órfã `generated` uma única vez com `pnpm exec tsx scripts/ops/bootstrap-generated.ts --remote <url> --authorize-bootstrap` (idempotente; cria apenas `data/status.json` com `invalidated: true` e `data/manifest.json` vazio).
4. **Primeira publicação manual controlada** (sem ligar cron): defina `BYETEVINN_MANUAL_PUBLISH_ENABLED=true` no privado e rode `workflow_dispatch` com `dry_run=false`.
5. **Somente após validar** publicação, `generated` e Pages: defina `BYETEVINN_AUTOMATION_ENABLED=true` no privado e, no repositório público (`environment: public-detector` com `BYETEVINN_STATE_REPO` como Secret, `STATE_DISPATCH_TOKEN`, `PUBLIC_SIGNAL_SECRET`), habilite `BYETEVINN_DETECT_ENABLED=true`.

Frequências: detector público `2-57/5 * * * *` (5 min, **melhor esforço** em `ubuntu-slim`), verificação privada complementar `23 */6 * * *` (6 h, considerando arredondamento de 2 min/job na franquia Free), reconciliação diária `17 3 * * *`, backfill só manual (janela e orçamento explícitos; retomável por checkpoints). Atualizações de código no privado exigem atualizar `BYETEVINN_CODE_SHA` para o novo SHA validado na `main`.

## 6. Pages [mantenedor]

Habilite Pages (fonte: GitHub Actions) e defina `BYETEVINN_PAGES_ENABLED=true`. O ambiente `github-pages` (`custom_branch_policies=true`) deve permitir apenas a branch `main` e o padrão de tag `v*` (sem abrir branches arbitrárias). O workflow ativo `.github/workflows/deploy-pages.yml` publica o dashboard estático exclusivamente a partir de uma GitHub Release publicada (`release: published`, inclusive pré-releases/RC) ou via `workflow_dispatch` na ref da própria tag (`gh workflow run deploy-pages.yml --ref vX.Y.Z -f tag=vX.Y.Z`, nunca na `main`), ou `gh run rerun <run-id>` sobre o run da release elegível. A criação de release via `gh release create` com credencial autorizada dispara o evento `release: published` normalmente (não usar `GITHUB_TOKEN` para criar release esperando disparo de workflow). A primeira release com o novo fluxo é a `v0.9.0`; `#249` só declara CD operacional após deploy real verificado. URL prevista: `https://byetevinn.github.io/byetevinn/`. O build usa `VITE_BASE_PATH=/byetevinn/` e `VITE_DATA_BASE_URL` apontando para a `generated`; sincronizar métricas não exige novo deploy.

## 7. Promoção dos READMEs [mantenedor]

Revise e confirme o conteúdo profissional (`docs/design/profile-content.md`); a promoção dos quatro READMEs à raiz já foi feita (ver `docs/preview/README-mapping.md`); mantenha os links do Pages e os SVGs da `generated` consistentes por idioma.

## 8. Validação real (pendências)

Só após a publicação autorizada: CORS (`raw.githubusercontent.com`), cache do GitHub para os SVGs no README, URLs do Pages, leitura pelo dashboard em produção, amostra histórica real (#3, #17, #19).

## 9. Monitoramento e falhas

`status.json` público: `ok|partial|stale|failed|blocked|unavailable|never`, sem motivo de falha. Códigos do coletor: **0** completo, **2** parcial (não tratar como completo; o job registra um aviso e o estado é persistido), **3** bloqueado, **1** erro, **64** uso; o job do workflow nunca engole o código (sem `continue-on-error`) e propaga o resultado real. Ação por tipo: transitória/limite de API → aguardar a próxima execução (a retomada usa os checkpoints; orçamento esgotado = parcial); autorização → revisar `authorization.json`; integridade/privacidade → **não** publicar, investigar o estado privado; push recusado/base movida → ver seção 4.

## 10. Revogação, invalidação, rollback e desativação emergencial

- **Revogar a autorização** (`authorized: false`): a coleta bloqueia (saída 3) e, se algo já foi divulgado (ou está pendente), registra `published/invalidation.json`; o próximo `publish:run` **retira** os dados.
- **Retirada com artefato não confiável**: selo ausente/errado, chave rotacionada, snapshot ilegível ou registros privados corrompidos **não impedem** a retirada (registro de invalidação ilegível é lido como "retirar"); eles nunca permitem publicar dados novos. A revogação registra a invalidação sempre que houver estado publicado (a existência de dados no remoto também basta para retirar, mesmo sem registro de divulgação). Falha transitória de API/rede não é revogação.
- **Invalidar manualmente**: `pnpm publish:invalidate --state … --repo …` (mesma chave/chave de liberação). O pacote de retirada remove `data/approved.json` e todos os SVGs da cabeça da `generated`, deixa o manifesto vazio e um `status.json` com `invalidated: true`, `status: unavailable`, sem motivo nem fonte. Repetir é um no-op.
- **Efeito no dashboard** (política fail-closed): `invalidated`, status ausente/corrompido e HTTP 401/403/410 bloqueiam e descartam o snapshot anterior; só falha **transitória** (rede, 429, 5xx, timeout) mantém um snapshot já validado, marcado como obsoleto. Há uma segunda leitura do status após ler os dados (corrida).
- **Fim da invalidação**: um snapshot **novo**, gerado depois dela e re-aprovado pelo gate (com histórico `invalidated`), é publicado normalmente e encerra a invalidação.
- **Limite**: a retirada **não apaga** cópias públicas anteriores (histórico Git, forks, caches de CDN/navegador, capturas de tela, SVGs já embutidos em README). Não prometa apagamento.
- **Rollback**: pelo histórico da `generated`, **nunca** para um snapshot cuja autorização foi revogada.
- **Desativação emergencial**: `BYETEVINN_AUTOMATION_ENABLED=false` e/ou desativar o workflow.

## 11. Backup, restore e recuperação

O estado tem **escritor único** com lease renovável: um registro de gerações (`lock/<n>.json`, escritas uma única vez por criação exclusiva atômica: `link` no disco, put condicional no remoto). Aquisição, renovação, retomada e liberação criam a geração N+1 e só um concorrente vence; não existe leitura-modificação-escrita, nem como remover ou sobrescrever o lease de outro (a liberação é condicional por construção). Toda escrita é protegida em duas checagens: antes de preparar e **imediatamente antes do passo visível** (rename/link/put) no adaptador; quem perdeu o lease recebe `LOCK_LOST` e nada fica visível. O relógio do lease é tempo real (independente do timestamp de negócio da execução).

- **Garantia de storage e limite explícito (F49)**: em filesystem POSIX (`rename`) e `ObjectStore` por chave única (`put` com `ifVersion`), não existe transação multi-chave nativa que torne a mutação de um arquivo de dados condicionalmente atômica à ausência de `lock/<n+1>.json` (`atomicCrossKeyFencing: false`). Portanto, um escritor só escaparia da checagem se ficasse suspenso por mais de 2/3 do TTL (20 min dos 30) entre o `precommit` e uma única syscall (quando o novo dono não alterou aquela mesma chave no `ObjectStore`). Fora dessa premissa (relógios dos escritores concordando dentro da margem), não se alega 100% de atomicidade de storage sem banco transacional. O adaptador local falha fechado se o disco não suportar hard links.
- **Gate fail-closed e mitigação operacional (separada da garantia de storage)**: execuções reais com persistência no CLI (`!dryRun && !fixtures`) bloqueiam por padrão (`fencing-requires-serialized-runner`, saída 3) quando o adaptador tem `atomicCrossKeyFencing: false`, exigindo declaração explícita de runner serializado (`BYETEVINN_STATE_SERIALIZED=1`). Nos templates de workflow (`ops/workflows/collect-publish.yml`), `concurrency: { group: byetevinn-state, cancel-in-progress: false }` e `timeout-minutes: 20` reduzem a janela de sobreposição no runner, mas não substituem a garantia de storage. Uma eventual necessidade de atomicidade plena de storage exige backend transacional multi-chave (decisão do mantenedor).

Backup, restore e retenção exigem o lease (`withStateLock`). `createBackup` grava `backup-meta.json` por último (backup incompleto é rejeitado). `restoreBackup` é transacional e nunca rebaixa o estado publicado: a ordem usa a sequência monotônica, não timestamps. Perda do estado com âncora disponível bloqueia (`previous-state-lost`); sem âncora, é preciso um bootstrap explícito após conferir o que já foi divulgado.

## 12. Custos e limites

Veja `docs/quality/benchmarks.md` (seção de custo). Resumo: 8.640 execuções/mês exigem ≥ 1 minuto cobrado cada; em repositório **privado** com runner hospedado isso excede a cota gratuita e tem custo; em repositório **público** os runners padrão são gratuitos (o estado continua privado, e os logs são públicos: nunca registrar dados privados). A decisão é do mantenedor; a frequência-alvo não foi alterada.

## 13. Rotação de credenciais

Revogue e recrie o token afetado, atualize o secret do ambiente e execute um `dry_run`. Para `PUBLICATION_SEAL_KEY`: gere outra chave e rode `metrics:sync`: o selo do snapshot armazenado é **regenerado** para a nova chave mesmo sem mudança de conteúdo (o selo da chave antiga deixa de verificar); depois um `publish:run`.

## 14. Troubleshooting

| Sintoma                                 | Causa provável                                                    |
| --------------------------------------- | ----------------------------------------------------------------- |
| `bootstrap-required`                    | estado publicado vazio sem `--bootstrap`                          |
| `previous-state-lost` / `-rollback`     | arquivos perdidos ou estado antigo comparado à âncora             |
| `publication is disabled`               | falta `BYETEVINN_PUBLISH_ENABLED=1` (proposital)                  |
| `BYETEVINN_SEAL_KEY is required`        | chave ausente na fronteira confiável                              |
| dashboard "snapshot files do not match" | publicação em andamento ou cache antigo (nova leitura em minutos) |
| oficial indisponível                    | `officialAggregate` não reconhecido (padrão: retido)              |

## 15. Atualizar a autorização remota (fontes pessoais privadas e calendário oficial) [mantenedor]

O secret `BYETEVINN_AUTHORIZATION_JSON` é write-only e a atualização **substitui** o valor inteiro: guarde antes o arquivo que originou o valor atual (rollback) e compare as contagens.

1. Derive sem tocar na rede: `pnpm exec tsx scripts/ops/derive-remote-authorization.ts --in <authorization.json local> --out <arquivo novo, 0600> [--ack-official]`. Ele imprime só contagens (fontes em `collect`/`disclose`, privadas, descartadas), recusa sobrescrever e nunca inclui `account:*`, caminhos locais, diário ou `local-only`. Use `--ack-official` **somente** se aceitar a limitação do calendário oficial (métrica independente, escopo não verificável).
2. Revise o arquivo localmente (não cole o conteúdo em issue, PR, chat ou log).
3. Atualize pelo stdin, sem credencial em argumento: `gh secret set BYETEVINN_AUTHORIZATION_JSON -R "$BYETEVINN_STATE_REPO" < <arquivo>`; remova o arquivo depois (`shred -u`).
4. Valide com `workflow_dispatch` `dry_run=true` (seção 5, passo 2) e confira: `dataScope` misto, mês/ano apenas, nenhuma fonte identificável em JSON/SVG. A mudança de autorização invalida o snapshot anterior e o ciclo seguinte recoleta só as fontes novas, com o orçamento atual.
