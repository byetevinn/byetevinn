# Changelog

Histórico de releases do BYETEVINN. Versões seguem a [política SemVer](docs/governance/versioning.md).

## Unreleased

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
