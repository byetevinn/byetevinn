# A20 — Plano mestre de conclusão da v1.0.0

Aprovado pelo mantenedor em 08/12/2026, com revisão normativa aprovada em 10/12/2026 (RN04/RN08/RN09/RN12 em [#250](https://github.com/byetevinn/byetevinn/issues/250); sem novos SP e sem reabrir entregas históricas aceitas). Esta onda encerra o escopo aprovado; não é redesign ou expansão de produto. [Regras RN01–RN12](v1-business-rules.md) são normativas; [recuperação](historical-recovery.md), [incremental](incremental-sync.md) e [aceite](v1-acceptance.md) detalham os gates. [Roadmap](../roadmap.md), [#1](https://github.com/byetevinn/byetevinn/issues/1), [#32](https://github.com/byetevinn/byetevinn/issues/32) e [#33](https://github.com/byetevinn/byetevinn/issues/33) seguem como controle. Estado inicial: planejamento formalizado, nenhuma implementação da A20 iniciada por este registro.

## Work packages

| Marco                           | Issue                                                     | Dependências de aceite         | Responsabilidade de execução                                                |
| ------------------------------- | --------------------------------------------------------- | ------------------------------ | --------------------------------------------------------------------------- |
| A20.01 Inventário               | [#243](https://github.com/byetevinn/byetevinn/issues/243) | —                              | Frente A / Antigravity                                                      |
| A20.02 Consolidação             | [#244](https://github.com/byetevinn/byetevinn/issues/244) | #243                           | Frente A                                                                    |
| A20.03 Histórico e proveniência | [#245](https://github.com/byetevinn/byetevinn/issues/245) | #244                           | Frente A                                                                    |
| A20.04 Estatísticas de código   | [#246](https://github.com/byetevinn/byetevinn/issues/246) | #245                           | Frente A                                                                    |
| A20.05 Indicadores              | [#247](https://github.com/byetevinn/byetevinn/issues/247) | #245, #246                     | Frente A                                                                    |
| A20.06 Incremental              | [#248](https://github.com/byetevinn/byetevinn/issues/248) | #244, #245                     | Frente A                                                                    |
| A20.07 Automação e publicação   | [#249](https://github.com/byetevinn/byetevinn/issues/249) | #247, #248                     | Frente A                                                                    |
| A20.08 Homologação              | [#250](https://github.com/byetevinn/byetevinn/issues/250) | #249                           | Frente B / Claude (ou agente técnico disponível com mesma responsabilidade) |
| A20.09 Roadmap e aceite         | [#251](https://github.com/byetevinn/byetevinn/issues/251) | #250                           | Orquestração, apoio técnico                                                 |
| EP-31 Homologação formal        | #32                                                       | #251 e dependências anteriores | Mantenedor/orquestração                                                     |
| EP-32 Release                   | #33                                                       | #32 aceita                     | Execução autorizada + aceite                                                |

Todas as nove tarefas são Task, milestones v0.8.0 (#243–#245), v0.9.0 (#246–#249) e v1.0.0-rc.1 (#250–#251), parent #32, assignee byetevinn, Wave 5. Fora do denominador (weight null, sem novos SP), pois desdobram critérios já ponderados. #1 fecha por último. #175 fica no backlog futuro, sem dependência de release. Não criar duplicatas nem reabrir entregas sem finding comprovado. Se critério de entrega fechada falhar, registrar em tarefa corretiva vinculada, corrigir e reconciliar aceite; reabrir somente quando a conclusão formal estiver de fato invalidada, mantendo pesos.

## Fluxo de execução e gates

Pré-requisito: [DEVOPS v0.7.0](../quality/devops-01-plan.md), #260, #274 e #287–#290 aceitas; #243 depende nativamente de #260, #274 e #287–#290. Nenhuma A20 antes da autorização de nova missão. Ver [versionamento](../governance/versioning.md).

1. **G1 inventário** (#243): comparar fontes, integridade, baseline, lacunas e conflitos. Não importar antes de compreender a diferença.
2. **G2 histórico** (#244–#245): consolidar em cópia, corrigir identidade/proveniência, recuperar todo histórico verificável, idempotência e fila de lacunas. Não aceitar mera implementação de coletor como dados recuperados.
3. **G3 métricas** (#246–#247): completar estatísticas recuperáveis, recalcular e validar todos os indicadores e períodos; explicar diferenças e supressões. #248 pode desenvolver mecanismo incremental independente depois de G2, sem editar estado concorrente.
4. **G4 produção e G5 operação** (#248–#249): comprovar checkpoint, publicação controlada e automação segura; validar atividade privada, orçamento e disponibilidade. Preservar atualizações pós-corte.
5. **G6 homologação** (#250): matriz real de interface/dados, segurança, links, acessibilidade, artefatos e testes. Corrigir bloqueantes sem redesign.
6. **G7 aceite e release** (#251, #32, #33): reconciliação por evidência, confirmação explícita de #32 pelo mantenedor, autorização explícita de release, tag v1.0.0, changelog e smoke pós-release. Fechar #33 depois do release, #1 por último.

## Regras de delegação

Orquestração decide regras de negócio, arquitetura funcional, autorização, prioridade e aceite. Agente lê documentos/issues/AGENTS.md e executa dentro das regras, pode escolher implementação técnica; não redefine produto, limiares de privacidade, autoria, orçamento, escopo ou infraestrutura sem gate aprovado. Se bloqueio isolado, registrar evidência e continuar etapas independentes; se nova decisão de negócio for necessária, escalar somente essa decisão. Não terminar só com plano ou PR integrado: critérios dependentes de dados/produção requerem prova real.

Reaproveitar código e infra existentes; nenhum novo agente/worktree concorrente sem necessidade. Frente A é caminho crítico, serial para estado/contratos; Frente B pode preparar validações independentes, mas aceite definitivo após snapshot consolidado. ChatGPT/orquestração audita evidências, não delega decisões de produto. Sem agendamento de monitoramento ChatGPT. Execução somente após envio explícito do prompt mestre; esta formalização não autoriza iniciar a coleta, importar dados, mudar secrets ou instalar serviço.

PRs pequenos vinculados às issues (Refs para parcial), assignee byetevinn, commits convencionais PT-BR, 300/400 linhas, duplicação ≤3%, pnpm check e CI obrigatória, sem force push/bypass. Atualizar checklist real e PRs no roadmap, fechar somente critérios comprovados. Relatórios sanitizados, sem referências identificáveis de fontes privadas.

## Governança de conclusão

O denominador permanece 221 SP / 37 entregas; reconciliar estado real de #23 (3), #28 (5), #162 (8) e demais issues fechadas sem inventar aceite. #32 vale 8 SP; #33 vale 3 SP. Com 210 SP aceitos, #32 leva a 218/221 e 36/37; #33 só leva a 221/221 e 37/37 **depois do release e smoke**, não antes. As subtarefas sem peso têm aceite obrigatório. Atualizar configuração versionada, roadmap e burnup/burndown pelo sync existente, validar DAG. Fechar #1 por último; nenhuma issue da milestone v1.0.0 em aberto, #175 permanece evolução futura.
