# Política de CI/CD — DEVOPS v0.7.0

Aprovada pelo mantenedor em 08/12/2026. Alvo de implementação, não afirmação de que o pipeline atual já atende a esta política. Até a migração comprovada permanecem obrigatórios os gates vigentes. Objetivo: alta frequência (6–10 PRs/h em sessões intensas), segurança proporcional ao impacto, sem espera/polling de IA, sem custo novo. Regras A20, privacidade e aceite da V1 permanecem vigentes.

## Regras operacionais

- DEV-01: desenvolvimento com testes focados; antes de PR, CI local proporcional uma vez por estado final, repetir só entradas invalidadas ou falha.
- DEV-02: pre-commit staged-only (format/lint aplicáveis, limites e proteção de segredos); preservar staged parcial e alterações alheias. Sem build/teste integral no hook; commitlint continua.
- DEV-03: motor central de classificação reutilizado por local/CI/CD. Diff correto de staged, working tree, merge-base e resultado integrado; renomes incluem ambos caminhos, exclusões, dependentes reversos transitivos e pré-requisitos do build.
- DEV-04: impacto desconhecido, crítico ou classificação incompleta = FULL. Mudança do classificador, workflows, gates, lockfile, configuração global, segurança/privacidade, HMAC, persistência, contratos ou publicação privilegiada exige FULL; não confiar no PR para reduzir os próprios checks. Política vigente validada independentemente do código alterado; proteger mudanças à política com revisão do mantenedor/orquestração.
- DEV-05: draft sem jobs pesados, gate não autoriza merge enquanto draft; ready_for_review dispara CI requerida. Push sem PR não exige CI completa. Edição de título/descrição não repete teste.
- DEV-06: cancelar somente CI obsoleta do mesmo PR/ref; jamais cancelar operação privilegiada de estado/publicação em andamento. Novo HEAD/base relevante invalida evidência anterior.
- DEV-07: reutilização local somente com hash das entradas, dependências, configuração, runtime, OS e estado base relevantes; não substituir CI independente. Não cachear resultado não determinístico.
- DEV-08: agrupar correções pequenas e diretamente relacionadas; issues individuais e critérios independentes, Closes apenas após cumprimento integral; Refs para parcial; não agrupar mudanças críticas independentes.
- DEV-09: agente abre PR pronto, entrega evidência e termina o turno ou avança tarefa independente em isolamento. Não gastar tokens fazendo polling da CI. Automação determinística ou orquestração trata aprovação/falha; só voltar ao agente para correção real.
- DEV-10: auto-merge condicionado à autorização da missão, checks obrigatórios, revisão, base atual e dependências; se indisponível, integração serializada. Nenhum bypass. Não assumir disponibilidade de merge queue em conta pessoal. Não misturar revisão do código com aceite de produto.
- DEV-11: eliminar CI pós-merge idêntica apenas se resultado integrado (árvore, entradas, configuração e evidência de base) já foi comprovado. Se não, validar antes do deploy. Não dispensar testes necessários por checkpoint futuro. PRs concorrentes que alteram a base exigem reclassificação/revalidação pertinente.
- DEV-12: CD somente se entradas de produção mudarem; depender de validação do código efetivamente integrado. Artefato de produção imutável e SHA/hash, nunca bundle com fixture de teste. Dados novos na branch generated não são release de software; preservar gate ApprovedDataset.
- DEV-13: checkpoints integrais complementares por lote relevante e diariamente se houver mudanças, sobre SHA rastreável, evitar execução duplicada; falha suspende publicação afetada, corrigir/reverter. Proposta operacional inicial: após 5 merges STANDARD desde último FULL aprovado ou ao encerrar sessão, o que vier primeiro; sem substituir checks críticos pré-merge.
- DEV-14: homologação de cada release com FULL, Node 22/24, regressão E2E abrangente, segurança, artefato real e smoke aplicável, evidência e aceite. Sem tag por PR.
- DEV-15: gate remoto estável e fail-closed, sempre declara plano e resultados. Não aprovar job necessário ausente, cancelado, skipped ou falho. Migração: manter quatro required checks atuais até novo gate validado em paralelo, adicionar novo requisito primeiro, remover redundantes só após comprovação e autorização condicional; preservar strict, enforce_admins e demais proteções. Nada de segredo em PR externo, runner público com acesso privado ou cache/artefato não confiável em publicação.

## Perfis e matriz

| Impacto                                                                                                                   | Perfil   | Validação mínima                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------- |
| Docs Markdown puros, sem política executável ou entrada de build                                                          | FAST     | Formatação/links/privacidade; sem E2E                                                                          |
| Roadmap e governança isolados                                                                                             | FAST     | Schema/DAG/artefatos/links/privacidade e testes de governança                                                  |
| Mudança de texto/tradução, estilos, componente isolado                                                                    | STANDARD | Paridade de i18n, módulos/consumidores, build/typecheck e E2E relevante quando impacta UI                      |
| Frontend funcional ou design compartilhado                                                                                | STANDARD | Dependentes, contratos de consumo, testes afetados e E2E relevante/smoke                                       |
| Coletor/backend isolado                                                                                                   | STANDARD | Dependentes, build, tipos, testes unitários/integração afetados; sem E2E visual se comprovadamente não afetado |
| Contratos globais, persistência, privacidade, autorização, publicação, CI, lockfile, configuração global, impacto incerto | FULL     | Suíte integral, Node 22/24, testes críticos e regressão E2E abrangente                                         |
| Release                                                                                                                   | FULL     | Suite integral e homologação de produção/artefato                                                              |

FAST para código só se trivialidade e ausência de efeito indireto forem comprovadas por regra testada; caso contrário STANDARD. Seleção é união dos impactos, FULL prevalece. Metas preliminares FAST 15–45s, STANDARD 45–120s, FULL 3–5min, release até 10–15min como alvo, não garantia; medir P50/P95. Segurança essencial e privacidade universais. Manter arquivos ≤300/400 linhas, duplicação global ≤3%, sem manipular métricas.

## Comandos e estratégia

- check:changed: feedback rápido, inclui alterações locais relevantes; check:affected: módulos e consumidores afetados; check: auto; check:full: comportamento integral atual; check:release: FULL mais homologação; test:smoke e test:affected. Sem alterar a semântica atual de check antes de migração documentada, testada e compatível com todos consumidores.
- pnpm nativo primeiro; nenhum Nx/Turbo/cache remoto/infra paga. DAG com build antes de typecheck/testes que dependem de dist, tarefas independentes paralelas. Limitar concorrência de tarefas pesadas e workers pelo orçamento CPU/RAM WSL/Docker/agentes; medir, não saturar.
- Node 24 primário, Node 22 compatibilidade afetada; FULL nos críticos e releases, preservar engines >=22.16.0. Cache pnpm por lock/runtime/OS, builds somente entradas equivalentes; separar dados privados e contextos não confiáveis.
- Playwright: bootstrap #252 mantém 127 testes completos. Preferir imagem oficial compatível com versão instalada (1.65.2 observada), tag/digest verificados, sem APT repetitivo; medir pull/setup/testes. Depois separar smoke, affected, visual, regression, release e production, mantendo testes válidos. Sharding só se ganho medido; retries não mascaram flakiness. Fixtures exclusivamente sintéticas no CI.
- CD: Pages deve considerar dependências/config/lockfile e código, não dados generated. Verificar SHA integrado e proveniência antes de deploy, smoke e rollback. Preservar HMAC, revogação, escritor único, orçamento e verificação incremental A20 5 min melhor esforço.

## Evidência e aceite

Baseline e comparações por classe e SHA/run: fila, setup, cache hit/miss, build, teste, E2E, P50/P95, wall-clock e minutos acumulados distintos, CPU/RAM, cancelamentos e flakiness. Não afirmar economia faturável ou ganho não medido. Medição fria/quente comparável, limitações documentadas. Testar classificação, base concorrente, draft, cancelamento, skip, falha e rollback de política. Ver plano DEVOPS e versionamento.
