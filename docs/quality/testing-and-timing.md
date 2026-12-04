# Política de testes por impacto e medição de tempo

Decisão do mantenedor (registrada em #2). Altera regras de engenharia e processo; não altera regras de negócio das métricas. Não reduz garantias: a CI remota (Node 22/24) e `pnpm check` continuam obrigatórios.

## Política

1. **Durante o desenvolvimento**: rodar só testes unitários/de regressão diretamente ligados ao código alterado (`pnpm --filter <pacote> exec vitest run <caminho>`), agrupando alterações coerentes antes de validar. Typecheck do workspace afetado é barato e vale a cada grupo.
2. **Ao concluir uma funcionalidade**: testes do domínio e das integrações afetadas, incluindo dependências transversais.
3. **Por PR**: `pnpm check` completo **uma vez por estado final de código**. Repetir só quando mudança relevante, atualização da base ou falha invalidar a evidência. Não repetir comandos já cobertos por `pnpm check` no mesmo estado. Pós-merge: verificar a CI, sem repetir localmente validação equivalente.
4. **Componentes críticos** (segurança, privacidade, HMAC, revogação, concorrência, atomicidade, persistência/restore, publicação): alteração exige integração e regressão adequadas; a validação ampla é justificada.
5. **Playwright**: smoke/cenário focado da área alterada durante o desenvolvimento; a matriz visual completa (5 larguras, EN/PT-BR, claro/escuro, contraste) nos marcos de onda/entrega e na homologação final. Um job E2E vermelho na CI não é ignorado nem tornado opcional para esconder falha.
6. **Testes**: não reduzir cobertura, não enfraquecer assertions, não mascarar falhas. Criar testes novos só para comportamento/risco ainda não coberto, preferindo parametrização e fixtures existentes.
7. **Espera de CI**: observação eficiente (`gh pr checks --watch` em segundo plano), sem `sleep` repetido; aproveitar a espera para tarefas independentes em outra branch/worktree. PRs agrupados por unidade lógica e risco.

## Medição leve

Registrar no PR, quando relevante: comando, escopo/estado testado, duração e motivo de reexecução. Fontes: saída do Vitest/Playwright, `/usr/bin/time -f "%es"`, timestamps do GitHub Actions (`gh api repos/<repo>/actions/runs/<id>/jobs`). Não rodar suítes só para medir; sem telemetria nem dependências novas.

Cuidados: somar jobs paralelos **não** é tempo de parede (a CI roda `check 22`, `check 24` e `e2e` em paralelo); fila (`started_at - created_at`) é separada da execução; instalação/build/lint/typecheck são separados do tempo de testes; tokens não são duração. Faixas orientativas de tempo bloqueante por testes/CI sobre o tempo ativo (não são SLA): ≤ 15% eficiente · 15–25% saudável · 25–35% investigar · 35–50% possível gargalo · > 50% prioridade de otimização. Só calcular o percentual quando numerador e denominador forem observáveis; caso contrário, registrar “indisponível”.

## Medições desta rodada (reais)

| Item                                                              | Medição                                            |
| ----------------------------------------------------------------- | -------------------------------------------------- |
| Teste focado do dashboard (`src/features/activity src/shared`)    | 66 testes, 2,6 s                                   |
| `pnpm check` completo local (680 testes, 70 arquivos)             | 54–56 s de parede (dashboard #26)                  |
| CI remota, 30 execuções recentes: `check (node 22)` / `(node 24)` | mediana 79 s / 80 s (máx. 106 s); fila mediana 2 s |
| CI remota: `e2e (dashboard smoke)` (8 execuções)                  | mediana 66 s (máx. 83 s); fila mediana 2 s         |
| CI remota: tempo de parede por execução (jobs paralelos)          | mediana 92 s, máx. 111 s; 2 falhas, 0 reexecuções  |

Limites de observabilidade: não há registro do tempo de raciocínio/implementação nem do tempo ocioso do agente; portanto o percentual de tempo bloqueante **não pode ser calculado de forma confiável** nesta rodada (denominador indisponível). As 2 falhas de CI observadas foram o job E2E do #101 (PR e push na `main`; servidor em `localhost`/`::1`, corrigido no #102 e verde desde então). Evitável com a execução focada do smoke antes do PR; não foi uma falha da suíte do `pnpm check`. Reexecuções (`run_attempt > 1`): 0. Falhas locais do `pnpm check` por limite de linhas ocorreram na própria rodada (ex.: #26), evitáveis rodando `pnpm check:lines` antes do `pnpm check` completo.

Gargalo observado: a espera da CI (~1,5 min por PR) é pequena frente ao `pnpm check` local (~1 min), logo o ganho principal está em **não repetir** `pnpm check` por estado e em agrupar PRs, não em otimizar a suíte.

## Otimização de CI, caches e automação de governança (#167)

- **Classificação conservadora (`scripts/checks/classify-ci.ts`)**: o job `classify` classifica como `governance` **somente** diffs em que 100% dos arquivos pertencem à allowlist estrita (`docs/roadmap.md`, `docs/governance/roadmap-config.json`, `docs/governance/roadmap-burnup.svg`, `docs/governance/roadmap-burndown.svg`, `docs/governance/roadmap-v2.md`, `scripts/roadmap/*.ts`, `scripts/tests/roadmap-v2.test.ts`). Qualquer diff misto, desconhecido, de workflow, lockfile, contrato ou sem `git diff` confiável cai no caminho `full`.
- **Checks preservados**: `check (node 22)`, `check (node 24)` e `e2e (dashboard smoke)` mantêm os nomes exatos. No modo `governance`, `check` executa validação real de governança (`format:check`, `check:links`, `check:privacy`, `check:workflows`, `roadmap:validate`, `roadmap-v2.test.ts`, `classify-ci.test.ts`) e `e2e` executa `roadmap:validate` registrando a dispensa do browser no resumo do job.
- **Caches avaliados**:
  - **Escolhido**: cache `pnpm` (por `pnpm-lock.yaml`) e cache do binário Chromium do Playwright em `~/.cache/ms-playwright` por `runner.os + runner.arch + hashFiles('pnpm-lock.yaml')` (mantendo `install-deps chromium` para libs do sistema no cache hit).
  - **Rejeitado**: compartilhamento de `dist/` entre Node 22 e Node 24 ou entre build com `VITE_PREVIEW_FIXTURE=true` e build de produção, por risco de contaminação de ambiente/flags e baixo retorno frente ao build de ~4–5 s.
- **Limitação da automação (`roadmap-sync.yml`)**: PRs abertos com `GITHUB_TOKEN` não disparam automaticamente workflows `pull_request` no GitHub Actions (proteção anti-recursão); portanto, PRs gerados automaticamente exigem push subsequente ou disparo do mantenedor antes do merge, preservando a proteção da `main` sem criar PAT/App nem contornar checks.
