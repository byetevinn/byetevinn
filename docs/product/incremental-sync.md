# A20 — Sincronização incremental e contingência

Alvo aprovado: RN10–RN12 de [regras de negócio](v1-business-rules.md); issues #248–#249. Nenhuma instalação/ativação resulta apenas desta documentação.

## Contrato de operação

| Processo                                     | Cadência / condição                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------ |
| Verificação incremental autenticada          | A cada 5 min, melhor esforço, independente de evento público             |
| Sync                                         | Novos/alterados desde checkpoint por fonte/coletor + 48h de sobreposição |
| Reconciliação recente                        | Diária, 7 dias, sem duplicar; prova e retry de lacunas                   |
| Linguagens de repositórios                   | 6h                                                                       |
| Lacunas antigas, enriquecimento e revogações | Fila persistente específica, com orçamento e prioridade                  |
| Publicação                                   | Alteração relevante aprovada; estado/carimbos coerentes                  |
| Auditoria                                    | Diária e após mudanças estruturais                                       |

A campanha inicial tem checkpoint próprio, não roda integralmente em cada sync. O corte não congela eventos antigos: PR criado anteriormente e integrado agora, issue reaberta, evento atrasado ou fonte revogada são atualizados pela identidade e pela data real da ação. Buscar alterações além da sobreposição quando conhecidas; fila de reconciliação, sem prometer que 48h cobre todos os atrasos. Distinguir timestamp de ocorrência, atualização na origem, observação e publicação. Checkpoint só avança após persistência e cobertura comprovada; resposta incompleta mantém gap/cursor. Tratar backoff e interrupção, sem loops improdutivos.

## Arquitetura operacional preferida

- Estado privado remoto é a única fonte de verdade. Processo leve no WSL é preferencial para verificação de 5 min, sem IA contínua. Actions privado existente como contingência quando o PC/WSL estiver indisponível; reaproveitar detector público e heartbeat como sinais opacos, nunca como fonte de atividade privada.
- Antes de instalar, comprovar credencial mínima já autorizada para leitura e, quando necessário, publicação pelo fluxo privado confiável. Não tentar ler secret write-only, copiar token privado para repositório público, criar PAT, alterar escopos ou abrir portas públicas. Usar infraestrutura e controles existentes; custos/consumo reais medidos, não presumir franquia.
- Um escritor global: CAS/fencing por ref/geração do estado privado, lease e recuperação; processo local e Actions não podem gravar a partir de bases divergentes. Releitura/reconciliação ao detectar ref alterada; sem force push, sem substituir histórico por cache local. Se o caminho de publicação direto no WSL exigir segredo/permissão não disponível, preservar publicação privada existente e usar o mecanismo de sinalização somente se orçamento e cadência viáveis; caso contrário apresentar bloqueio para decisão do mantenedor.
- Verificação local pode ser barata (inventário, prova incremental e mudanças recentes); ausência de evento público/ETag não comprova ausência de atividade privada. Não avançar checkpoints sem enumerar o escopo aplicável. Coordenar cooldown/limite de disparos e evitar loops gerados. Não criar scheduler de ChatGPT nem processo de agente permanente.
- GitHub Actions cron é melhor esforço, pode atrasar/omitir; polling do dashboard de 5 min não é frescor do coletor. Fallback existente permanece seguro enquanto a alternativa não estiver comprovada. Não aumentar orçamento nem frequência onerosa por suposição.

## Aceite e recuperação

Medir tempo, requisições e rate limits por recurso, minutos privados efetivamente usados e disponibilidade da franquia. Reservar orçamento para coleta e lacunas sem starvation. Se o acesso a billing não permitir comprovar disponibilidade, declarar limite e não prometer custo zero. Comprovar operação normal e interrupção/restart, catch-up com eventos ocorridos durante indisponibilidade, repetição sem novos eventos, uma criação nova +1, mudança de PR antigo e revogação. Teste de atividade privada independente de evento público: disparo opaco, autenticação, escritor único, agregado novo elegível sem identificar projeto; não fabricar evento em repositório de terceiro. Se não houver evento natural, diferenciar prova controlada de prova de atividade natural; limitação do aceite deve ser decidida pelo mantenedor.

Preservar estado, último snapshot válido, HMAC, anti-replay, proteção de publicação e flags. Não deixar coleta pausada ou publicação manual aberta ao terminar. Evidenciar horários reais das tentativas, coleta completa/parcial, alteração e publicação, sem afirmar cadência por configuração de cron. Runbook, backup e restauração testados. Operação definitiva após [aceite](v1-acceptance.md).

## Exceção operacional temporária da v0.9.0

Em 10/12/2026, o mantenedor autorizou o pré-release com o Actions como escritor
único, mantendo a automação privada atual e a publicação manual bloqueada.
A coleta automática, a reconciliação recente e a paridade integral/incremental
foram comprovadas; o alvo de verificação privada de cinco minutos pelo WSL
permanece não comprovado. O detector público de cinco minutos não comprova
frescor da atividade privada. Heartbeat de três horas e fallback de seis horas
são configurações de melhor esforço, não SLA.

A ausência de credenciais e configuração operacional autorizadas no WSL e a
indisponibilidade dos endpoints de faturamento impedem comprovar a operação
local e a franquia/custo efetivo. Não ampliar frequência, orçamento ou escopos.
Reconciliar essas limitações antes do aceite final da V1 (#250/#32), mantendo
a autoridade única e os gates de privacidade. A exceção não altera o alvo
definitivo nem os SP.
