# Governança do Roadmap v2 e GitHub Issues Nativas

Especificação permanente da gestão de entregas do projeto em `byetevinn/byetevinn`. Sem GitHub Projects; sem alteração de escopo global de credencial (`gh auth refresh` proibido).

## 1. Modelo de ponderação e baseline

- **Unidade**: complexidade relativa em escala Fibonacci (`1, 2, 3, 5, 8, 13`) — nunca horas, linhas de código ou tokens.
- **Denominador v2 vigente**: 37 entregas ponderadas (`#2–#33` + `#131–#134` + `#162`), totalizando **221 SP**. Preservar baseline inicial de 36/213; epic #1, transversais #64/#167 e nove subtarefas corretivas A20 #243–#251 (parent #32) ficam fora do denominador. #175 permanece fora do escopo v1.0.0. Ver [plano A20](../product/a20-execution-plan.md).
- **Baseline inicial observada (04/12/2026)**: **85 SP** formalmente aceitos (`14/36` entregas = **39,91%**), **128 SP** restantes.
- **Baseline histórica v1 (preservada para referência)**: **48,00%** (`14/32` pelos pesos antigos por frente). Não comparar percentuais v1 e v2 diretamente nem inventar retroatividade.
- **Mudanças de escopo**: somar somente o delta aprovado, registrando data, motivo e aprovação na configuração versionada (`docs/governance/roadmap-config.json`).

## 2. Ciclo nativo, Relationships e fallback de campos

- **Status nativo**: `Backlog` → `Todo` → `In progress` (ao iniciar) → `In review` (pronto para revisão) → `Done` (fechada com `completed` somente após aceite/merge/evidência). Descartes usam `Not planned` ou `Duplicate` com motivo e vínculo original (nunca contam como progresso).
- **Labels**: usar labels apenas para onda, domínio, prioridade e `needs:maintainer` (decisões externas: `#7`, `#9`, `#20`). Não usar labels para status; preservar `blocked` no catálogo apenas por histórico, sem uso em novas issues.
- **Relationships (API `2026-03-10`)**:
  - `sub_issues`: hierarquia pai/filho (#1: sub-issues diretas conforme configuração versionada; #32: nove subtarefas A20 #243–#251).
  - `dependencies/blocked_by`: pré-requisitos reais de aceite, acíclicos e sincronizados com a configuração versionada. Representam gates de conclusão formal, não impedindo avanço independente com fixtures.
- **Campos personalizados (`Issue Fields`)**: `/repos/.../issues/N/issue-field-values` (GET) retorna vazio; `/user/issue-fields` retorna `403` sem `read:user`/escrita de conta. Enquanto não habilitados pelo mantenedor, pontos, prioridade e validação permanecem no corpo demarcado (`<!-- roadmap-v2:start --> ... <!-- roadmap-v2:end -->`), labels de prioridade e `docs/governance/roadmap-config.json` como fonte versionada única.

## 3. Comandos GitHub CLI e checagem read-after-write

- **Development (apenas para PR que conclui o aceite da issue)**:
  - `gh issue develop <N> --name <branch> --base main`
  - Para PRs parciais, usar `Refs #N` (nunca `Closes #N` prematuro nem vínculo retrospectivo de PR já integrado).
- **Mutação/leitura via API (`X-GitHub-Api-Version: 2026-03-10`)** (sempre usar ID numérico de banco em payloads de `sub_issue_id` / `issue_id`, distinto de `number`):
  - Listar sub-issues: `gh api -H "X-GitHub-Api-Version: 2026-03-10" /repos/byetevinn/byetevinn/issues/1/sub_issues`
  - Listar dependências: `gh api -H "X-GitHub-Api-Version: 2026-03-10" /repos/byetevinn/byetevinn/issues/<N>/dependencies/blocked_by`
  - Read-after-write obrigatório após mutações de status, corpo ou relações.

## 4. Burnup / Burndown e comandos locais

- **Baseline observada (04/12/2026)**: `213` total / `85` concluídos / `128` restantes. Sem curva histórica inventada, sem prazo falso e sem ideal line sem prazo aprovado. Com apenas 1 ponto observado, os gráficos registram explicitamente a baseline e a insuficiência de série histórica para tendência.
- **Artefatos de governança**: gráficos SVG do roadmap (`docs/governance/roadmap-burnup.svg` e `docs/governance/roadmap-burndown.svg`) são internos de governança e ficam **fora** de `generated/` e `preview/design-review`.
- **Comandos**:
  - `pnpm roadmap:validate`: validação determinística offline da configuração (`roadmap-config.json`), pesos Fibonacci, unicidade, DAG sem ciclos, consistência de snapshot e totais.
  - `pnpm roadmap:status`: resumo somente leitura da baseline, ondas, bloqueios e histórico burnup/burndown.
  - `pnpm roadmap:sync`: leitura explícita da API pública do GitHub (`gh api`) para reconciliar estados/relações atuais, atualizar observações e gerar `docs/roadmap.md` + SVGs sem fechar issues nem alterar metadata remotamente.
