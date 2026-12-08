# DEVOPS-01 — Plano de execução v0.7.0

Aprovado pelo mantenedor em 08/12/2026. Escopo único: engenharia eficiente e versionamento, sem iniciar A20 nem mudar regras de dados. [Política CI/CD](ci-cd-policy.md), [versionamento](../governance/versioning.md), AGENTS.md e issues são normativos. Antigravity executa em checkout principal exclusivo, sem worktree novo; orquestração decide produto. Autorização condicional de implementação, squash merge e prerelease v0.7.0 somente após aceite técnico comprovado; sem autorização para alterar credenciais, dados privados, orçamento ou reduzir proteção.

| Issue | Esforço separado | Dependências | Entrega                |
| ----- | ---------------: | ------------ | ---------------------- |
| #253  |                2 | —            | Versionamento          |
| #254  |                3 | —            | Bootstrap E2E #252     |
| #255  |                5 | #254         | Classificador          |
| #256  |                3 | #255         | Hooks/CI local         |
| #257  |                5 | #255, #256   | Gate/drafts/integração |
| #258  |                5 | #255, #256   | Affected/DAG/cache/E2E |
| #259  |                3 | #257, #258   | CD condicional         |
| #260  |                3 | #253–#259    | Homologação/release    |
| Total |               29 |              | Fora dos 221 SP V1     |

Ordem: concluir PR #252 (inclui esta formalização) antes de outros PRs; solucionar instalação APT lenta com imagem oficial Playwright compatível fixada, validar E2E completo 127 testes, quatro checks existentes; squash e main limpa. #254 só fecha com prova. Depois #253/#255/#256, #257/#258 em incrementos coerentes sem escrita concorrente, #259 e #260. A20 #243 depende #260. Não enviar outro agente para o mesmo checkout. Reaproveitar código; nenhuma nova ferramenta avançada por hipótese.

Gate migração: auditar branch protection (strict, enforce_admins, required checks atuais classify, Node22, Node24, e2e); novo gate fail-closed em paralelo com antigos, comprovar matriz negativa e FULL em alteração do classificador; adicionar novo requerido antes de remover antigos. Se não houver autorização/capacidade técnica, manter antigos e escalar bloqueio; não simular aprovação. CI independente, proteção de PR externo e branch atualizada. Evitar espera/polling de agente; registrar PR pronto, evidências, próxima ação independente; automação determinística autorizada ou orquestração integra. Não repetir suite local sem alteração relevante.

Aceite: casos docs, governança, i18n, UI, dependente compartilhado, coletor, persistência, contrato, privacidade, lockfile, CI, dados generated e release; testes de seleção/negação, base alterada, cancelamento/skip, cache e artefato, segurança, rollback, comparação de duração e recursos. Metas são hipóteses, não exigir números fabricados. Registrar baseline e resultados em ci-benchmark.md. FULL de release e versão/changelog/SHA/tag coerentes, prerelease v0.7.0 e fechamento milestone somente após comprovação; #260 permanece aberta até critérios satisfeitos. Não iniciar #243 ou A20 sem próxima missão explícita.

## Adendo corretivo — v0.7.1 Hardening DEVOPS (#270–#274)

Rodada corretiva aprovada para resolver todos os findings `F01–F09` da auditoria independente antes da A20 (`#243` depende de `#274` além de `#260`). Estimativa separada: **14 SP** (`#270` COR-01 3 SP, `#271` COR-02 3 SP, `#272` COR-03 3 SP, `#273` COR-04 3 SP, `#274` COR-05 2 SP), `weight: null` / `includedInDenominator: false`, preservando `221 SP / 37 entregas` da V1 e `v0.7.0` histórica intacta.
