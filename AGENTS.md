# AGENTS.md — Regras operacionais do projeto

Consulta **obrigatória** antes de qualquer tarefa, por humanos e agentes.
Fonte de verdade do escopo: issues do repositório e roadmap mestre (#1). Não recriar planejamento nem duplicar issues.

## 1. Autonomia

O mantenedor autoriza: criar branches/worktrees, implementar, commitar, fazer push, abrir/atualizar/revisar PRs, corrigir findings, integrar na `main`, atualizar/fechar issues, atualizar o roadmap e executar validações — **sem aprovação humana rotineira**.

Condição: homologação técnica aprovada (checks obrigatórios verdes, sem conflitos, regressões, findings críticos ou critérios de aceite bloqueantes pendentes).

Proibido: contornar proteções de branch, desabilitar checks, reescrever histórico compartilhado da `main`, manipular autoria de commits.

Escalar ao mantenedor apenas bloqueios reais: credenciais/permissões ausentes, autorização de divulgação, confirmação de dados profissionais, escolha de licença, decisões irreversíveis ou fora de escopo, serviços pagos, homologação/publicação final (#32, #33). Bloqueio isolado: registrar na issue (label `blocked`) e seguir com issues independentes.

## 2. Idiomas

| Item                                                      | Idioma                  |
| --------------------------------------------------------- | ----------------------- |
| Código, identificadores, branches, tipos/scopes de commit | Inglês                  |
| Descrição de commits, issues, PRs, documentação técnica   | Português               |
| `README.md` / `README.pt-BR.md`                           | Inglês / Português (BR) |
| Analytics e dashboard                                     | Inglês e português      |

Arquivos de documentação em lowercase, exceto convenções: `README.md`, `AGENTS.md`, `CONTRIBUTING.md`, `SECURITY.md`, `LICENSE`.

## 3. Commits (Conventional Commits)

`tipo(escopo): descrição objetiva em português`

Tipos: `feat fix refactor test docs style perf ci build chore revert`.
Commits atômicos, sem mensagens genéricas, sem credenciais ou dados privados. Respeitar a identidade Git configurada; automações de métricas usam identidade separada. Commitlint + Husky aplicam a regra localmente.

## 4. Branches

`feat/…`, `fix/…`, `refactor/…`, `docs/…`, `ci/…`, `chore/…`, `test/…` (inglês, kebab-case). `main` contém somente código validado. A branch `generated` contém exclusivamente resultados públicos autorizados da automação — nunca checkpoints, tokens ou identificadores privados (branches de repositório público são públicas).

## 5. Pull Requests

Pequenos, objetivos, rastreáveis; mais de uma issue só se o escopo for diretamente relacionado. Usar `.github/pull_request_template.md`.

- `Closes #N` somente se o PR atende integralmente a issue; entregas parciais usam `Refs #N`.
- Checklists refletem os critérios específicos das issues. Marcar **apenas** o que foi comprovado; justificar itens não aplicáveis; manter pendências visíveis.
- Informar comandos executados e resultados; evidências sanitizadas.
- Pendências bloqueantes impedem o merge. Atualizar PR, issue e roadmap após a integração.
- Merge por squash com título em Conventional Commits.

## 6. Qualidade e engenharia

- TypeScript `strict`; evitar `any` injustificado; contratos e schemas explícitos (Zod); erros tratados de forma consistente.
- Arquitetura modular, responsabilidades separadas, funções pequenas, sem duplicação, sem abstrações desnecessárias.
- Código ≤ **300** linhas por arquivo; testes ≤ **400**. Exceções documentadas: arquivos gerados, lockfiles e formatos não modulares.
- EditorConfig, Prettier e ESLint obrigatórios; testes automatizados para regras críticas.
- **CI local obrigatória** (`pnpm check`) antes de abrir ou integrar PR. `pnpm check` cobre formatação, lint, build real, verificação de artefatos, typecheck, testes, limites de linhas, contratos, privacidade e links.
- Dependências somente quando justificadas; versões fixadas; decisões relevantes em ADRs (`docs/decisions/`). Sem novas linguagens, servidores dedicados, bancos externos ou infraestrutura paga.
- Versionamento SemVer; alvo `v1.0.0`.

## 7. Segurança e privacidade

Repositório **público**; privacidade por padrão.

- Permissão técnica de leitura não implica autorização de divulgação.
- Nunca publicar: tokens, secrets, credenciais, nomes/URLs/SHAs/caminhos/identificadores de repositórios privados, mensagens ou código privado, clientes, respostas brutas de APIs privadas, dados comerciais confidenciais.
- Dataset público por allowlist estrita; supressão em caso de risco de inferência; validação reprovada bloqueia publicação.
- Workflows: permissões mínimas por job, Actions de terceiros fixadas por SHA, sem secrets em PRs não confiáveis, CI de PRs separada de workflows privilegiados.
- Nunca criar tokens pessoais em nome do mantenedor nem pedir tokens em issues/PRs/commits. Documentar nomes de secrets, permissões e procedimento.
- Logs e evidências sempre sanitizados.

## 8. Dados e métricas

Nunca inventar dados. Distinguir zero observado, indisponível, incompleto, parcial e futuro. Timestamps em UTC; exibição em `America/Sao_Paulo` com fuso identificado. Distinguir autoria de ação (PR criado vs. integrado, por quem). Linhas de código não são medida de qualidade ou esforço. Detalhes em `docs/metrics.md` (a criar em #3/#16+).

## 9. Handoffs, worktrees e multiagentes

- Cada agente trabalha em branch/worktree isolada; evitar alterações concorrentes nos mesmos arquivos e contratos.
- Decisões arquiteturais centralizadas (ADRs). Integrar em ordem de dependências e validar regressões após cada integração.
- Handoff registrado na issue/PR: estado, o que falta, arquivos tocados, bloqueios.

## 10. Revisão e integração

1. Rodar validações locais. 2. Abrir PR com template preenchido. 3. Revisar o diff (correção, segurança, limites de linhas). 4. Corrigir findings. 5. Checks obrigatórios verdes. 6. Squash merge. 7. Atualizar issue (checklist/evidências), `docs/roadmap.md` e roadmap #1.

## 11. Status e fechamento de issues

Não fechar porque o código foi escrito. Fechar somente após: critérios de aceite atendidos, validações executadas, evidências registradas, PR integrado, documentação atualizada. Novo finding: corrigir na issue existente se for escopo; senão criar issue complementar vinculada ao roadmap (evitando duplicação).

## 12. Definition of Done

- [ ] Código/docs conformes a este arquivo, limites e modularização.
- [ ] `pnpm check` aprovado (ou validações de bootstrap registradas).
- [ ] Testes e evidências sanitizadas no PR.
- [ ] Commits convencionais, PR vinculado, checklists reais.
- [ ] Issue, roadmap e `docs/roadmap.md` atualizados.
- [ ] Nenhum dado privado em saídas públicas.

## 13. Progresso ponderado

Pesos por **frente** (fonte: roadmap mestre #1), cada frente dividido igualmente entre as suas issues de execução (#N = EP-(N−1); #2 = EP-05):

| Frente                          | Peso | Issues         |
| ------------------------------- | ---: | -------------- |
| A — Viabilidade e fundação      |  10% | #3, #4, #5, #6 |
| B — Governança e segurança      |  10% | #2, #7, #8, #9 |
| C — Coleta e persistência       |  25% | #10–#15        |
| D — Motor de métricas           |  15% | #16–#19        |
| E — Identidade visual e READMEs |  12% | #20–#23        |
| F — Dashboard interativo        |  15% | #24–#28        |
| G — Automação e publicação      |   8% | #29–#31        |
| H — Homologação e release       |   5% | #32–#33        |

A epic #1 não conta. Só contam issues integradas, validadas e fechadas. Não arredondar valores intermediários; arredondar apenas o percentual final exibido. Ver `docs/roadmap.md`.

## 14. Execução contínua (sem interrupções desnecessárias)

- Não parar após cada finding, commit, PR ou merge; encadear as atividades pela ordem das dependências.
- Não perguntar qual tarefa executar primeiro quando as dependências já determinam a ordem.
- Não pedir aprovação rotineira de merge ou fechamento (seção 1).
- Bloqueio isolado: registrar na issue (label `blocked`, o que já foi feito, o que depende do mantenedor, como resolver) e seguir com atividades independentes.
- Resolver findings dentro do escopo da issue; criar issue complementar só quando fora do escopo.
- Interromper apenas ao final do escopo da rodada solicitada (relatório consolidado) ou diante de bloqueio real que impeça **todas** as demais atividades.

## 15. Política de dependências

- Só adicionar dependência com justificativa; registrar em `docs/decisions/README.md` (tabela de dependências aprovadas). Versões estáveis e compatíveis com o runtime suportado (Node 22 e 24).
- Dependabot semanal (npm e Actions). PRs de dependência **não** são integrados automaticamente: exigem `pnpm check` e CI verdes e compatibilidade verificada (ex.: TypeScript x typescript-eslint). Majors incompatíveis ficam ignorados em `.github/dependabot.yml`.
- Actions de terceiros fixadas por SHA de commit.
- SemVer: `v1.0.0` é o alvo; mudanças quebrantes do schema público incrementam o major de `schemaVersion`.

## 16. CI remota e proteção da `main`

- `.github/workflows/ci.yml` roda `pnpm check` em PRs e na `main` (Node 22 e 24), sem secrets e com permissões mínimas.
- A `main` exige os checks `check (node 22)` e `check (node 24)` atualizados com a base, histórico linear e sem force push; sem exigir aprovação humana. Não desabilitar nem contornar essas regras (nem `--admin`).
- Todo PR (inclusive documental) usa o template; validações não aplicáveis são justificadas, nunca marcadas como executadas.
- Ambiente local recomendado: clone dentro do WSL (`docs/setup.md`); commits pelo git do WSL.
