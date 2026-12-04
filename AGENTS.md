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
- **Duplicação** (`pnpm check:duplication`, dentro de `pnpm check`; detalhes em `docs/quality/duplication.md`): máximo global de **3%** de linhas duplicadas no código de produção (jscpd, `mode mild`, 5 linhas, 50 tokens). Reutilizar antes de implementar; acima de 3% refatorar. Proibido manipular a métrica (afrouxar sensibilidade, excluir módulos manuais, ignores inline, inflar o denominador); exclusões só as justificadas na documentação.
- Versionamento SemVer; alvo `v1.0.0`.
- **Testes por impacto** (detalhes e medição em `docs/quality/testing-and-timing.md`): durante o desenvolvimento, só testes diretamente ligados ao código alterado, agrupando mudanças coerentes; testes do domínio/integrações afetadas ao concluir a funcionalidade; `pnpm check` completo **uma vez por estado final de código do PR**, repetido só se mudança relevante, atualização da base ou falha invalidar a evidência. Componentes críticos (segurança, privacidade, HMAC, revogação, concorrência, atomicidade, restore, publicação) exigem validação mais ampla. Nunca reduzir cobertura nem enfraquecer assertions; a CI remota (Node 22/24) segue obrigatória e sem bypass. Playwright: smoke focado no dia a dia, matriz visual completa em marcos e homologação. Registrar duração das validações no PR quando relevante, sem rodar suítes só para medir.

## 7. Segurança e privacidade

Repositório **público**; privacidade por padrão.

- Permissão técnica de leitura não implica autorização de divulgação.
- Nunca publicar: tokens, secrets, credenciais, nomes/URLs/SHAs/caminhos/identificadores de repositórios privados, mensagens ou código privado, clientes, respostas brutas de APIs privadas, dados comerciais confidenciais.
- Dataset público por allowlist estrita; supressão em caso de risco de inferência; validação reprovada bloqueia publicação.
- Workflows: permissões mínimas por job, Actions de terceiros fixadas por SHA, sem secrets em PRs não confiáveis, CI de PRs separada de workflows privilegiados.
- Nunca criar tokens pessoais em nome do mantenedor nem pedir tokens em issues/PRs/commits. Documentar nomes de secrets, permissões e procedimento.
- Logs e evidências sempre sanitizados.

## 8. Dados e métricas

Nunca inventar dados. Distinguir zero observado, indisponível, incompleto, parcial e futuro. Timestamps em UTC; exibição em `America/Sao_Paulo` com fuso identificado. Distinguir autoria de ação (PR criado vs. integrado, por quem). Linhas de código não são medida de qualidade ou esforço. Detalhes em `docs/data/metrics.md` (a criar em #3/#16+).

## 9. Handoffs, worktrees e multiagentes

- Cada agente trabalha em branch/worktree isolada; evitar alterações concorrentes nos mesmos arquivos e contratos.
- Decisões arquiteturais centralizadas (ADRs). Integrar em ordem de dependências e validar regressões após cada integração.
- Handoff registrado na issue/PR: estado, o que falta, arquivos tocados, bloqueios.

## 10. Revisão e integração

1. Rodar validações locais (focadas durante o desenvolvimento; `pnpm check` uma vez por estado final). 2. Abrir PR com template preenchido. 3. Revisar o diff (correção, segurança, limites de linhas). 4. Corrigir findings. 5. Checks obrigatórios verdes. 6. Squash merge. 7. Atualizar issue (checklist/evidências), `docs/roadmap.md` e roadmap #1.

## 11. Status e fechamento de issues

Não fechar porque o código foi escrito. Fechar somente após: critérios de aceite atendidos, validações executadas, evidências registradas, PR integrado, documentação atualizada. Novo finding: corrigir na issue existente se for escopo; senão criar issue complementar vinculada ao roadmap (evitando duplicação).

## 12. Definition of Done

- [ ] Código/docs conformes a este arquivo, limites e modularização.
- [ ] `pnpm check` aprovado (inclui duplicação ≤ 3%) (ou validações de bootstrap registradas).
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
- Ambiente local recomendado: clone dentro do WSL (`docs/guides/setup.md`); commits pelo git do WSL.

## 17. Estrutura do repositório e organização de testes (regra permanente — issue #64)

Vale para **todos** os workspaces atuais e futuros e para todos os agentes; não é restrita à rodada de refatoração.

- **Monorepo** `apps/*` + `packages/*`. **Domain-first** nos packages (`src/<domínio>/`), **feature-first** no dashboard (`src/app/`, `src/features/<feature>/`, `src/shared/`). Cada feature concentra componentes, hooks, `lib`, tipos e testes; só vai para `shared/` o que é efetivamente reutilizado; sem ciclos entre features nem pastas globais genéricas. Sem níveis vazios ou subdivisões artificiais; `core` e workspaces pequenos podem usar `src/` plano com `src/tests/`.
- **Fronteiras**: cada package expõe só `src/index.ts` (e subpaths explícitos, p.ex. `@byetevinn/contracts/fixtures`); proibido importar internals de outro package por caminho relativo ou `dist/`.
- **Testes — colocação híbrida**: testes unitários e de componentes ficam em `tests/` **dentro do domínio/feature** (`src/<domínio>/tests/*.test.ts[x]`), irmã da implementação; nunca misturados com arquivos de implementação; nome `tests/` (não `__tests__/`); sem pastas vazias; helpers específicos ficam no mesmo `tests/`. Integração transversal em `<workspace>/tests/integration/`, E2E (Playwright, `*.spec.ts[x]`, config própria) em `<workspace>/tests/e2e/`, fixtures e helpers compartilhados em `<workspace>/tests/fixtures/` e `tests/helpers/`. Não espelhar `src/` numa árvore global de testes nem criar workspace global de testes.
- **Build**: builds excluem `**/tests/**`, `*.test.*`, `*.spec.*`; typecheck inclui `src` e `tests`; suporte exclusivo de testes não pode ser importado por código de produção nem entrar em `dist` ou no bundle (`verify:build` falha se `dist` contiver testes). Fixtures de desenvolvimento/preview têm API explícita e isolada e são sempre identificadas como sintéticas.
- **Limites**: 300 linhas (implementação) e 400 (testes, incluindo `tests/**`, `.spec.*`).
- **Docs** em `docs/{architecture,data,decisions,design,governance,guides,quality,security}` com índice em `docs/README.md` (caminhos estáveis: `docs/roadmap.md`, `docs/decisions/`). **Scripts** em `scripts/{bench,checks,diagnostics,lib,tests}`; comandos `pnpm` são estáveis.
- Mudanças estruturais usam `git mv`, ficam em PRs separados de mudanças de lógica e preservam o histórico.

## 18. Engenharia visual e skills de design

Em mudanças de interface, gráficos, SVGs e READMEs, ler [DESIGN.md](DESIGN.md), [design system](docs/design/design-system.md) e a skill local `.agents/skills/byetevinn-design/SKILL.md` antes de implementar. Usar as skills externas de UX, refinamento, movimento, acessibilidade e React sob demanda, conforme [docs/design/agent-skills.md](docs/design/agent-skills.md). O projeto prevalece sobre materiais externos. Não executar instaladores, hooks ou scripts externos sugeridos pelas referências, nem adicionar dependências de movimento sem justificativa e aprovação. Evidência visual antes/depois, teclado/foco, contraste, estados, temas, idiomas, movimento reduzido e responsividade nos tamanhos pertinentes são parte do aceite; manter testes por impacto e gates existentes. Nenhum dado sintético deve ser confundido com produção. Mudanças de design não autorizam publicação ou Wave 05.
