# Changelog

Histórico de releases do BYETEVINN. Versões seguem a [política SemVer](docs/governance/versioning.md).

## Unreleased

## v0.9.0 - 2026-12-10

Pré-release de indicadores e operação (A20.04–A20.07 / #246–#249; escopo
ponderado da V1 preservado em 210/221 SP e 35/37 entregas).

- Estatísticas históricas de código com metodologia de classificação, exclusão
  de merges e fila durável de enriquecimento ([#299](https://github.com/byetevinn/byetevinn/pull/299)).
- Recálculo de indicadores, histórico de divulgações, proteção contra inferência
  e restauração consistente ([#300](https://github.com/byetevinn/byetevinn/pull/300)).
- Sincronização incremental, checkpoints por fonte/coletor, reconciliação
  recente e paridade com cálculo integral ([#301](https://github.com/byetevinn/byetevinn/pull/301)).
- Automação privada com escritor único, intenção persistida antes de publicação,
  proteção do SHA operacional e recuperação segura ([#302](https://github.com/byetevinn/byetevinn/pull/302)).
- Migração produtiva, backup restaurável, coleta autenticada, integridade do
  manifesto e atualização automática verificadas; nenhuma ampliação de autorização.
- Deploy do software exclusivamente por release publicada, com tag anotada,
  CI FULL e proveniência ([#298](https://github.com/byetevinn/byetevinn/pull/298)).
- Limitação operacional temporária aceita pelo mantenedor: Actions permanece
  como escritor único; verificação privada a cada cinco minutos via WSL e
  faturamento/franquia efetivos ainda pendentes de comprovação. Não há promessa
  de SLA ou custo zero; a pendência segue para a homologação final (#250/#32).

## v0.8.0 - 2026-12-09

Pré-release de consolidação e recuperação histórica (A20.01–A20.03 / #243–#245; escopo ponderado da V1 preservado em 210/221 SP e 35/37 entregas).

- Inventário consistente do estado histórico e diagnóstico das lacunas, da proveniência e da cobertura em ambiente privado isolado ([#293](https://github.com/byetevinn/byetevinn/pull/293), [#243](https://github.com/byetevinn/byetevinn/issues/243)).
- Consolidação de identidades canônicas e atributos, reconciliação de eventos legados, tratamento fail-closed de conflitos e persistência transacional com evidências cumulativas e idempotência ([#295](https://github.com/byetevinn/byetevinn/pull/295), [#244](https://github.com/byetevinn/byetevinn/issues/244)).
- Recuperação histórica efetivamente executada em base candidata privada, com fila durável de lacunas, paginação adaptativa, retry/backoff, retomada segura e cobertura documentada; preservação da atividade posterior ao corte e verificação de integridade e replay idempotente ([#296](https://github.com/byetevinn/byetevinn/pull/296), [#245](https://github.com/byetevinn/byetevinn/issues/245)).
- Limites do marco: estatísticas de código, recálculo de indicadores, sincronização incremental e integração da base candidata em produção permanecem no escopo da v0.9.0 (#246–#249). Nenhuma ampliação de autorização ou publicação de dados privados neste marco.

## v0.7.2 - 2026-12-08

Rodada corretiva final de garantias de integração (`R01–R04` / `#287–#290`; escopo V1 preservado em `210/221 SP` / `35/37` entregas).

- Controle de confiança e guard determinístico de merge (`R01` / `#287`): `pnpm ops:merge-guard --pr <N>` executável a partir da `main` confiável, bloqueio de auto-merge em superfície de confiança/PR externo (`REVIEW_REQUIRED`) e remoção do fallback silencioso para scripts candidatos na CI.
- Contrato de plano v2 e evidência por árvore (`R02` / `#288`): schema estrito em runtime, digest completo de todos os campos, validação de pais/árvore integrada, checagem individual por job/step na API e receipt versionado no `gate`.
- CD cumulativo (`R03` / `#289`): baseline pelo último deployment `success` em `github-pages`, diff cumulativo até a árvore alvo, build único de produção sem duplicação e manifesto SHA-256 dos artefatos.
- Checkpoints reais e desativação de reuso PR -> `main` (`R04` / `#290`): reuso cruzado `PR -> main` **desativado por segurança** nesta versão (a `main` executa validação proporcional real sobre o estado integrado, com diff cumulativo em caso de falha/cancelamento anterior); contador real de 5 merges `STANDARD` a partir do último `FULL` `success` comprovado por passos reais (`check:full` + `test:e2e`), e checkpoint manual/diário leve sem execução quando inalterado (`NO_CHANGE`).

## v0.7.1 - 2026-12-08

Rodada corretiva de hardening DEVOPS (`COR-01..COR-05` / `#270–#274`, findings `F01–F09`; escopo V1 preservado em `210/221 SP` / `35/37` entregas).

- Registro da milestone `v0.7.1` (#7), reconciliação de `#253–#260` e remoção de hardcode de issues no DAG ([#276](https://github.com/byetevinn/byetevinn/pull/276)).
- Fronteira confiável e gate fail-closed (`COR-01` / `#270`): `planDigest` SHA-256, validação de `baseSha`, `headSha`, ancestralidade git, bloqueio do caso sintético da auditoria e execução de classificador/gate a partir da `base.sha` protegida ([#277](https://github.com/byetevinn/byetevinn/pull/277)).
- Fingerprint seguro, plano único e classificação (`COR-02` / `#271`): desativação de cache em `full`/`release`, fingerprint com árvore/status/index git e verificação pós-execução, união local `local-union`, detecção de ciclos no grafo, mapeamento de scripts transversais e `pre-commit` fail-closed ([#278](https://github.com/byetevinn/byetevinn/pull/278)).
- CD protegido e eliminação de CI redundante na `main` (`COR-03` / `#272`): `deploy-pages.yml` vinculado a `workflow_run` (`ci` verde em `push` `main`), bloqueio de SHA atrás do topo da `main`, `isDashboardDeployEligible(null) === true` e checkpoint `FULL` determinístico a cada 5 merges `STANDARD` ([#279](https://github.com/byetevinn/byetevinn/pull/279)).
- Paralelismo DAG pnpm nativo, suíte `test:e2e:affected`, declaração de `@byetevinn/svg-renderer` em `devDependencies` do dashboard e provas reais `FAST` (39s) e `STANDARD` (2m39s) (`COR-04` / `#273`, [#280](https://github.com/byetevinn/byetevinn/pull/280), [#281](https://github.com/byetevinn/byetevinn/pull/281), [#283](https://github.com/byetevinn/byetevinn/pull/283), [#282](https://github.com/byetevinn/byetevinn/pull/282)).
- Homologação final, deploy real do GitHub Pages com smoke de produção e pré-release `v0.7.1` (`COR-05` / `#274`).

## v0.7.0 - 2026-12-08

Pré-lançamento de engenharia eficiente (DEVOPS `#253–#260`; escopo V1 preservado em 221 SP / 37 entregas).

- Formalização da política CI/CD, plano DEVOPS, versionamento SemVer e plano mestre A20 ([#252](https://github.com/byetevinn/byetevinn/pull/252)).
- Estabilização do ambiente E2E com imagem oficial Playwright 1.65.2 fixada por digest, eliminando APT repetitivo e executando 127/127 testes ([#254](https://github.com/byetevinn/byetevinn/pull/261)).
- Versionamento SemVer canônico no `package.json` raiz injetado no build real do dashboard (EN/PT-BR), distinto de schema, metodologia e dados, com validador `check:version` ([#253](https://github.com/byetevinn/byetevinn/pull/262)).
- Classificador central `FAST`/`STANDARD`/`FULL` com diff `range`/`staged`/`working`, renomeações (`-M`), exclusões, dependentes transitivos reversos e fallback `FULL` ([#255](https://github.com/byetevinn/byetevinn/pull/263)).
- Hooks `pre-commit` staged-only (preservando staged parcial e working tree), comandos proporcionais (`check:changed`, `check:affected`, `check`, `check:full`, `check:release`, `test:affected`, `test:smoke`) e cache determinístico de evidência local ([#256](https://github.com/byetevinn/byetevinn/pull/264)).
- Gate remoto fail-closed (`gate`), suporte a drafts sem jobs pesados, `ready_for_review`, cancelamento isolado por PR/ref e migração segura da branch protection ([#257](https://github.com/byetevinn/byetevinn/pull/265)).
- Execução proporcional no CI por perfil, Node 24 primário + Node 22 compatibilidade afetada, paralelismo limitado no Vitest e separação de suítes E2E ([#258](https://github.com/byetevinn/byetevinn/pull/266)).
- CD condicional do GitHub Pages às entradas reais de produção, verificação de artefato sem fixtures (`verify:build`) e `cancel-in-progress: false` ([#259](https://github.com/byetevinn/byetevinn/pull/267)).
- Homologação de eficiência, registro comparável de benchmarks e preparação do pré-lançamento `v0.7.0` ([#260](https://github.com/byetevinn/byetevinn/issues/260)).
