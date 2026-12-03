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

`pnpm publish:validate --state .private-state` (valida, não grava) → `pnpm publish:dry-run --state .private-state --repo <cópia da generated>` → `publish:run` exige `BYETEVINN_PUBLISH_ENABLED=1` e `BYETEVINN_SEAL_KEY`. Crie a branch `generated` (órfã, só `data/` e `svg/`) **[mantenedor]** antes do primeiro `publish:run`.

## 5. Ativar a sincronização [mantenedor]

1. Copie `ops/workflows/collect-publish.yml` para `.github/workflows/`; o `pnpm check:workflows` precisa continuar passando em um PR comum (os checks bloqueiam cron fora de `ops/` — ajuste a regra num PR dedicado e revisado ao ativar).
2. Crie o ambiente `production` com os secrets da seção 2 e revisores, se desejado.
3. Defina `BYETEVINN_AUTOMATION_ENABLED=true`. Primeiro rode manualmente com `dry_run=true`.

Frequências: sync `2-57/5 * * * *` (meta nominal de 5 min, **melhor esforço**), linguagens com cache de 6 h dentro do sync, reconciliação diária `17 3 * * *`, backfill só manual (janela e orçamento explícitos; retomável por checkpoints).

## 6. Pages [mantenedor]

Copie `ops/workflows/deploy-pages.yml`, habilite Pages (fonte: GitHub Actions) e defina `BYETEVINN_PAGES_ENABLED=true`. URL prevista: `https://byetevinn.github.io/byetevinn/`. O build usa `VITE_BASE_PATH=/byetevinn/` e `VITE_DATA_BASE_URL` apontando para a `generated`; sincronizar métricas não exige novo deploy.

## 7. Promoção dos READMEs [mantenedor]

Revise e confirme o conteúdo profissional (`docs/design/profile-content.md`); só então promova `docs/preview/README*.md` para `README.md`, `README.pt-BR.md` e `analytics/`. Não crie links definitivos para o Pages antes de ele estar publicado.

## 8. Validação real (pendências)

Só após a publicação autorizada: CORS (`raw.githubusercontent.com`), cache do GitHub para os SVGs no README, URLs do Pages, leitura pelo dashboard em produção, amostra histórica real (#3, #17, #19).

## 9. Monitoramento e falhas

`status.json` público: `ok|partial|stale|failed|blocked|unavailable|never`, sem motivo de falha. Códigos de saída do coletor: 0 completo, 2 parcial, 3 bloqueado. Ação por tipo: transitória/limite de API → aguardar a próxima execução; autorização → revisar `authorization.json`; integridade/privacidade → **não** publicar, investigar o estado privado; push recusado/base movida → reexecutar (a execução reconstrói a partir do remoto).

## 10. Revogação, rollback e desativação emergencial

- **Revogar fonte**: remova-a de `collect`/`disclose`; o próximo snapshot não a contém e o anterior é invalidado no uso local.
- **Invalidar o snapshot atual**: publique `status.json` com `invalidated: true`; o dashboard bloqueia o uso do anterior. Não apaga cópias já públicas.
- **Rollback**: pelo histórico da `generated`, **nunca** para um snapshot cuja autorização foi revogada.
- **Desativação emergencial**: defina `BYETEVINN_AUTOMATION_ENABLED=false` (efeito imediato nas próximas execuções) e/ou desative o workflow.

## 11. Backup, restore e recuperação

`createBackup` grava `backup-meta.json` por último (backup incompleto é rejeitado). `restoreBackup` é transacional e nunca rebaixa o estado publicado: a ordem usa a sequência monotônica, não timestamps. Perda do estado com âncora disponível bloqueia (`previous-state-lost`); sem âncora, é preciso um bootstrap explícito após conferir o que já foi divulgado.

## 12. Custos e limites

Veja `docs/quality/benchmarks.md` (seção de custo). Resumo: 8.640 execuções/mês exigem ≥ 1 minuto cobrado cada; em repositório **privado** com runner hospedado isso excede a cota gratuita e tem custo; em repositório **público** os runners padrão são gratuitos (o estado continua privado, e os logs são públicos: nunca registrar dados privados). A decisão é do mantenedor; a frequência-alvo não foi alterada.

## 13. Rotação de credenciais

Revogue e recrie o token afetado, atualize o secret do ambiente e execute um `dry_run`. Para `PUBLICATION_SEAL_KEY`: gere outra chave, rode um `publish:run` (o selo novo é gravado na próxima publicação).

## 14. Troubleshooting

| Sintoma                                 | Causa provável                                                    |
| --------------------------------------- | ----------------------------------------------------------------- |
| `bootstrap-required`                    | estado publicado vazio sem `--bootstrap`                          |
| `previous-state-lost` / `-rollback`     | arquivos perdidos ou estado antigo comparado à âncora             |
| `publication is disabled`               | falta `BYETEVINN_PUBLISH_ENABLED=1` (proposital)                  |
| `BYETEVINN_SEAL_KEY is required`        | chave ausente na fronteira confiável                              |
| dashboard "snapshot files do not match" | publicação em andamento ou cache antigo (nova leitura em minutos) |
| oficial indisponível                    | `officialAggregate` não reconhecido (padrão: retido)              |
