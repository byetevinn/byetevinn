# AGENTS.md — Regras operacionais do projeto

Consulta **obrigatória** antes de qualquer tarefa, por humanos e agentes.
Fonte de verdade do escopo: issues do repositório e roadmap mestre (#1). Não recriar planejamento nem duplicar issues. Para a A20/v1.0.0, consultar obrigatoriamente [regras de negócio aprovadas](docs/product/v1-business-rules.md), [plano mestre](docs/product/a20-execution-plan.md) e [aceite](docs/product/v1-acceptance.md). O mantenedor/orquestração decide regras de negócio, escopo, autorização, arquitetura funcional e aceite; agentes executam e escolhem detalhes técnicos dentro dessas regras. Não iniciar execução da A20 antes do prompt mestre explícito.

## 1. Autonomia

O mantenedor autoriza: criar branches/worktrees, implementar, commitar, fazer push, abrir/atualizar/revisar PRs, corrigir findings, integrar na `main`, atualizar/fechar issues, atualizar o roadmap e executar validações — **sem aprovação humana rotineira**.

Condição: homologação técnica aprovada (checks obrigatórios verdes, sem conflitos, regressões, findings críticos ou critérios de aceite bloqueantes pendentes).

Proibido: contornar proteções de branch, desabilitar checks, reescrever histórico compartilhado da `main`, manipular autoria de commits.

Escalar ao mantenedor apenas bloqueios reais: credenciais/permissões ausentes, autorização de divulgação, confirmação de dados profissionais, escolha de licença, decisões irreversíveis ou fora de escopo, serviços pagos, homologação/publicação final (#32, #33). Bloqueio externo isolado: registrar na issue (label `needs:maintainer`, motivo e ação necessária) e seguir com issues independentes. Nunca usar a label antiga `blocked` nem ampliar escopos/permissões globais do `gh`.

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
- **Assignee obrigatório:** todo PR, inclusive draft, é criado com `--assignee byetevinn` (preservar outros assignees e a autoria). Antes do merge, verificar com `gh pr view N --json assignees`.
- Merge por squash com título em Conventional Commits.

## 6. Qualidade e engenharia

- TypeScript `strict`; evitar `any` injustificado; contratos e schemas explícitos (Zod); erros tratados de forma consistente.
- Arquitetura modular, responsabilidades separadas, funções pequenas, sem duplicação, sem abstrações desnecessárias.
- Código ≤ **300** linhas por arquivo; testes ≤ **400**. Exceções documentadas: arquivos gerados, lockfiles e formatos não modulares.
- EditorConfig, Prettier e ESLint obrigatórios; testes automatizados para regras críticas.
- **CI local obrigatória** (`pnpm check`) antes de abrir ou integrar PR. `pnpm check` cobre formatação, lint, build real, verificação de artefatos, typecheck, testes, limites de linhas, contratos, privacidade e links.
- Dependências somente quando justificadas; versões fixadas; decisões relevantes em ADRs (`docs/decisions/`). Sem novas linguagens, servidores dedicados, bancos externos ou infraestrutura paga.
- **Duplicação** (`pnpm check:duplication`, dentro de `pnpm check`; detalhes em `docs/quality/duplication.md`): máximo global de **3%** de linhas duplicadas no código de produção (jscpd, `mode mild`, 5 linhas, 50 tokens). Reutilizar antes de implementar; acima de 3% refatorar. Proibido manipular a métrica (afrouxar sensibilidade, excluir módulos manuais, ignores inline, inflar o denominador); exclusões só as justificadas na documentação.
- Versionamento SemVer conforme [política de releases](docs/governance/versioning.md); v0.7.0 → v0.8.0 → v0.9.0 → v1.0.0-rc.1 → v1.0.0. Sem tag retroativa ou por PR.
- **Testes por impacto** (detalhes e medição em `docs/quality/testing-and-timing.md`): durante o desenvolvimento, só testes diretamente ligados ao código alterado, agrupando mudanças coerentes; testes do domínio/integrações afetadas ao concluir a funcionalidade; `pnpm check` completo **uma vez por estado final de código do PR**, repetido só se mudança relevante, atualização da base ou falha invalidar a evidência. Componentes críticos (segurança, privacidade, HMAC, revogação, concorrência, atomicidade, restore, publicação) exigem validação mais ampla. Nunca reduzir cobertura nem enfraquecer assertions; a CI remota (Node 22/24) segue obrigatória e sem bypass. Playwright: smoke focado no dia a dia, matriz visual completa em marcos e homologação. Registrar duração das validações no PR quando relevante, sem rodar suítes só para medir.

## 6.1. DEVOPS — política aprovada para v0.7.0

Consultar [CI/CD](docs/quality/ci-cd-policy.md), [plano DEVOPS](docs/quality/devops-01-plan.md) e [versionamento](docs/governance/versioning.md). DEV-01–DEV-15 são o alvo aprovado: FAST/STANDARD/FULL automático, hooks staged-only, testes afetados, gate fail-closed, sem polling de IA, PRs coerentes, auto-merge condicionado, CD por impacto e FULL para críticos/releases. Enquanto não implementado e homologado, manter checks vigentes e pnpm check integral final; não antecipar dispensas. 29 SP DEVOPS separados dos 221 SP V1; #243 bloqueada por #260. Sem nova regra de negócio por agente.

## 7. Segurança e privacidade

Repositório **público**; privacidade por padrão.

- Permissão técnica de leitura não implica autorização de divulgação.
- Nunca publicar: tokens, secrets, credenciais, nomes/URLs/SHAs/caminhos/identificadores de repositórios privados, mensagens ou código privado, clientes, respostas brutas de APIs privadas, dados comerciais confidenciais.
- Dataset público por allowlist estrita; proteção fail-closed contra exposição de identidade privada, eventos brutos e fontes não autorizadas (conforme RN12 revisada em 10/12/2026); validação reprovada bloqueia publicação.
- Workflows: permissões mínimas por job, Actions de terceiros fixadas por SHA, sem secrets em PRs não confiáveis, CI de PRs separada de workflows privilegiados.
- Nunca criar tokens pessoais em nome do mantenedor nem pedir tokens em issues/PRs/commits. Documentar nomes de secrets, permissões e procedimento.
- Logs e evidências sempre sanitizados.

## 8. Dados e métricas

Nunca inventar dados. Distinguir zero observado, indisponível, incompleto, parcial e futuro. Timestamps em UTC; exibição em `America/Sao_Paulo` com fuso identificado. Distinguir autoria de ação (PR criado vs. integrado, por quem). Linhas de código não são medida de qualidade ou esforço. Detalhes em `docs/data/metrics.md` (a criar em #3/#16+).

## 9. Handoffs, worktrees e multiagentes

- O primeiro ou único agente pode trabalhar no checkout original, em branch de trabalho dedicada, quando não houver alterações do mantenedor em risco, ambiente reservado ou outro escritor. Agentes adicionais usam branches/worktrees isoladas conforme necessidade. Manter um único escritor por checkout e no estado privado; não trocar ou criar worktrees sem coordenação. Evitar alterações concorrentes nos mesmos arquivos e contratos.
- Decisões arquiteturais centralizadas (ADRs). Integrar em ordem de dependências e validar regressões após cada integração.
- Handoff sanitizado registrado na issue/PR antes de qualquer interrupção: estado, o que falta, arquivos tocados e bloqueios. Novo agente consulta `docs/roadmap.md`, issues, PRs e `HEAD` antes de editar.

## 10. Revisão e integração

1. Rodar validações locais (focadas durante o desenvolvimento; `pnpm check` uma vez por estado final). 2. Usar `gh issue develop <N> --name <branch> --base main` apenas quando o PR concluir integralmente o aceite da issue (para entregas parciais usar `Refs #N`; não vincular retrospectivamente PR histórico). 3. Abrir PR com template preenchido e `--assignee byetevinn` (inclusive draft). 4. Revisar o diff (correção, segurança, limites de linhas) e conferir o assignee (`gh pr view N --json assignees`). 5. Corrigir findings. 6. Checks obrigatórios verdes. 7. Squash merge. 8. Atualizar issue (checklist/evidências, checagem read-after-write por ID numérico vs. database ID), `docs/roadmap.md` e roadmap #1.

## 11. Status e fechamento de issues

Toda nova tarefa aprovada vira issue (ou critério em issue existente) **antes** da implementação, com `byetevinn`, tipo nativo (`Task`/`Feature`/`Bug`), milestone da versão aprovada, onda/domínio, prioridade, peso Fibonacci e `parent`/`blocked_by` via Relationships (API `sub_issues` e `dependencies/blocked_by`, DAG acíclico). Ciclo nativo: `Backlog` → `Todo` → `In progress` → `In review` → `Done` (somente com aceite, merge e evidência comprovada) ou `Not planned` / `Duplicate` (com motivo e vínculo original). Não usar labels para status; não fechar `#131–#134` apenas pelo merge de PR parcial. Novo finding: corrigir na issue existente se for escopo; senão criar issue complementar vinculada ao roadmap (evitando duplicação). Exceção de peso aprovada: subtarefas corretivas A20 #243–#251 desdobram #32 e não somam novos SP; continuam com critérios de aceite obrigatórios.

## 12. Definition of Done

- [ ] Código/docs conformes a este arquivo, limites e modularização.
- [ ] `pnpm check` aprovado (inclui duplicação ≤ 3%) (ou validações de bootstrap registradas).
- [ ] Testes e evidências sanitizadas no PR.
- [ ] Commits convencionais, PR vinculado com assignee `byetevinn` (verificado), checklists reais.
- [ ] Issue, roadmap e `docs/roadmap.md` atualizados.
- [ ] Nenhum dado privado em saídas públicas.

## 13. Progresso ponderado (Roadmap v2)

Controle ponderado por **issue** (escala Fibonacci `1/2/3/5/8/13` de complexidade relativa, nunca horas, linhas ou tokens), com configuração versionada e validada em `docs/governance/roadmap-config.json` e `pnpm roadmap:validate`:

- **Denominador v2 vigente**: 37 entregas ponderadas (32 EPs `#2–#33` + 4 incrementais `#131–#134` + `#162`), total **221 SP**. Baseline inicial de 36/213 preservada. Epic `#1`, transversais `#64/#167` e subtarefas A20 `#243–#251` (parent #32) ficam fora do denominador, com peso nulo. #175 é evolução futura, fora da v1.0.0.
- **Baseline formal v2 (04/12/2026)**: **85 SP** formalmente aceitos (`14/36` entregas = **39,91%**), com **128 SP** restantes. Preservar **48,00%** (`14/32` pelos pesos antigos por frente) apenas como baseline histórica da metodologia v1, sem comparação direta nem retroatividade.
- **Regras de contagem**: contam somente issues com conclusão formal (`Done` / fechada por `completed`, nunca `not_planned`/`duplicate`). Alterações de escopo/peso somam apenas o delta aprovado e são registradas com data e motivo. Sem GitHub Projects; campos personalizados nativos ficam em fallback no corpo/config/labels até autorização específica do mantenedor. Ver `docs/roadmap.md` e `docs/governance/roadmap-v2.md`.

## 14. Execução contínua (sem interrupções desnecessárias)

- Não parar após cada finding, commit, PR ou merge; encadear as atividades pela ordem das dependências.
- Não perguntar qual tarefa executar primeiro quando as dependências já determinam a ordem.
- Não pedir aprovação rotineira de merge ou fechamento (seção 1).
- Bloqueio isolado: dependência técnica de aceite fica em Relationships (`blocked_by`, permitindo avanço independente com fixtures); decisão externa do mantenedor recebe `needs:maintainer`, motivo e ação necessária, seguindo com atividades independentes.
- Resolver findings dentro do escopo da issue; criar issue complementar só quando fora do escopo.
- Interromper apenas ao final do escopo da rodada solicitada (relatório consolidado) ou diante de bloqueio real que impeça **todas** as demais atividades.

## 15. Política de dependências

- Só adicionar dependência com justificativa; registrar em `docs/decisions/README.md` (tabela de dependências aprovadas). Versões estáveis e compatíveis com o runtime suportado (Node 22 e 24).
- Dependabot semanal (npm e Actions). PRs de dependência **não** são integrados automaticamente: exigem `pnpm check` e CI verdes e compatibilidade verificada (ex.: TypeScript x typescript-eslint). Majors incompatíveis ficam ignorados em `.github/dependabot.yml`.
- Actions de terceiros fixadas por SHA de commit.
- SemVer: `v1.0.0` é o alvo; mudanças quebrantes do schema público incrementam o major de `schemaVersion`.

## 16. CI remota e proteção da `main`

- `.github/workflows/ci.yml` roda `pnpm check` em PRs e na `main` (Node 22 e 24), sem secrets e com permissões mínimas.
- A `main` exige o check `gate` (`strict=true`, `enforce_admins=true`, histórico linear, sem force push); sem exigir aprovação humana na plataforma (conta pessoal). Não desabilitar nem contornar essas regras (nem `--admin`).
- **Guard de merge e superfície de confiança (R01)**: todo agente executa `pnpm ops:merge-guard --pr <N>` a partir de checkout confiável da `main` antes de integrar. Se o guard retornar `REVIEW_REQUIRED` (superfície de confiança, caminho desconhecido ou PR externo), o agente **não** executa `gh pr merge` nem auto-merge: entrega o PR, SHAs, diffs e evidências para revisão independente e integração explícita pela orquestração. PRs normais aprovados usam `--squash --match-head-commit <SHA>`. O guard é controle operacional determinístico para mantenedor confiável, não sandbox criptográfico contra quem possui credenciais do proprietário. Reuso cruzado de CI `PR -> main` está **desativado por segurança** na `v0.7.2` (a `main` executa validação proporcional real).
- Todo PR (inclusive documental) usa o template; validações não aplicáveis são justificadas, nunca marcadas como executadas.
- Ambiente local recomendado: clone dentro do WSL (`docs/guides/setup.md`); commits pelo git do WSL.

## 17. Estrutura do repositório e organização de testes (regra permanente — issue #64)

Vale para **todos** os workspaces atuais e futuros e para todos os agentes; não é restrita à rodada de refatoração.

- **Monorepo** `apps/*` + `packages/*`. **Domain-first** nos packages (`src/<domínio>/`), **feature-first** no dashboard (`src/app/`, `src/features/<feature>/`, `src/shared/`). Cada feature concentra componentes, hooks, `lib`, tipos e testes; só vai para `shared/` o que é efetivamente reutilizado; sem ciclos entre features nem pastas globais genéricas. Sem níveis vazios ou subdivisões artificiais; `core` e workspaces pequenos podem usar `src/` plano com `src/tests/`.
- **Fronteiras**: cada package expõe só `src/index.ts` (e subpaths explícitos, p.ex. `@byetevinn/contracts/fixtures`); proibido importar internals de outro package por caminho relativo ou `dist/`.
- **Testes — colocação híbrida**: testes unitários e de componentes ficam em `tests/` **dentro do domínio/feature** (`src/<domínio>/tests/*.test.ts[x]`), irmã da implementação; nunca misturados com arquivos de implementação; nome `tests/` (não `__tests__/`); sem pastas vazias; helpers específicos ficam no mesmo `tests/`. Integração transversal em `<workspace>/tests/integration/`, E2E (Playwright, `*.spec.ts[x]`, config própria) em `<workspace>/tests/e2e/`, fixtures e helpers compartilhados em `<workspace>/tests/fixtures/` e `tests/helpers/`. Não espelhar `src/` numa árvore global de testes nem criar workspace global de testes.
- **Build**: builds excluem `**/tests/**`, `*.test.*`, `*.spec.*`; typecheck inclui `src` e `tests`; suporte exclusivo de testes não pode ser importado por código de produção nem entrar em `dist` ou no bundle (`verify:build` falha se `dist` contiver testes). Fixtures de desenvolvimento/preview têm API explícita e isolada e são sempre identificadas como sintéticas.
- **Limites**: 300 linhas (implementação) e 400 (testes, incluindo `tests/**`, `.spec.*`).
- **Docs** em `docs/{architecture,data,decisions,design,governance,guides,product,quality,security}` com índice em `docs/README.md` (caminhos estáveis: `docs/roadmap.md`, `docs/decisions/`). **Scripts** em `scripts/{bench,checks,diagnostics,lib,tests}`; comandos `pnpm` são estáveis.
- Mudanças estruturais usam `git mv`, ficam em PRs separados de mudanças de lógica e preservam o histórico.

## 18. Engenharia visual e skills de design

Em mudanças de interface, gráficos, SVGs e READMEs, ler [DESIGN.md](DESIGN.md), [design system](docs/design/design-system.md) e a skill local `.agents/skills/byetevinn-design/SKILL.md` antes de implementar. Usar as skills externas de UX, refinamento, movimento, acessibilidade e React sob demanda, conforme [docs/design/agent-skills.md](docs/design/agent-skills.md). O projeto prevalece sobre materiais externos. Não executar instaladores, hooks ou scripts externos sugeridos pelas referências, nem adicionar dependências de movimento sem justificativa e aprovação. Evidência visual antes/depois, teclado/foco, contraste, estados, temas, idiomas, movimento reduzido e responsividade nos tamanhos pertinentes são parte do aceite; manter testes por impacto e gates existentes. Nenhum dado sintético deve ser confundido com produção. Mudanças de design não autorizam publicação ou Wave 05.
