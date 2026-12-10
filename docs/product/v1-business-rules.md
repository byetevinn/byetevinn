# V1 — Regras de negócio aprovadas (A20)

Status: especificação aprovada pelo mantenedor em 08/12/2026, com revisão normativa aprovada em 10/12/2026 (RN04/RN08/RN09/RN12 em [#250](https://github.com/byetevinn/byetevinn/issues/250)); **alvo de implementação e aceite, não declaração de conclusão**. Escopo da v1.0.0: [epic #1](https://github.com/byetevinn/byetevinn/issues/1), [homologação #32](https://github.com/byetevinn/byetevinn/issues/32), [release #33](https://github.com/byetevinn/byetevinn/issues/33). A20 desdobra os critérios existentes sem novos SP. A internacionalização ES (#175) fica para evolução posterior.

Este documento é a fonte de verdade funcional da A20. [AGENTS.md](../../AGENTS.md), contratos, ADRs e controles de segurança continuam obrigatórios. Divergências entre a implementação/descrição histórica e estas regras são findings a corrigir, não autorização para contornar gates. Decisões de negócio, escopo, autorização e exceções são do mantenedor/orquestração. Agentes têm autonomia técnica para implementar, testar, corrigir e integrar dentro das regras. Não redefinir sem aprovação.

## RN01 — Escopo e autoria

- Unidade central: atividade de engenharia da conta GitHub, não portfólio por repositório. Consolidar em um único conjunto de indicadores a atividade própria comprovada de fontes públicas e privadas elegíveis.
- Incluir atividade própria em fontes públicas de terceiros; incluir atividade em fontes privadas próprias e de terceiros somente quando autorizada para divulgação agregada. Leitura/acesso não é consentimento de divulgação. Não ampliar a autorização, inferir consentimento de organizações nem incluir dados desconhecidos.
- Atribuir commits ao autor GitHub, aliases/e-mails comprovados ou coautoria reconhecida conforme identidade do projeto; committer sozinho não comprova autoria. Excluir atores automatizados conforme a política existente. Commit exclusivamente local sem prova de presença no GitHub não integra a métrica GitHub.
- Preservar atividades de autoria e ações efetivamente praticadas pelo mantenedor em métricas distintas. Não contar atividade de terceiros como autoria. Não exibir separação público/privado nem identificação de projetos privados.

## RN02 — Identidade canônica e atualizações

| Tipo                                        | Identidade lógica independente de coletor                               |
| ------------------------------------------- | ----------------------------------------------------------------------- |
| Commit autoral                              | SHA completo, com prova de autoria; uma vez entre branches/forks/fontes |
| Criação de PR / issue                       | ID global do objeto + tipo de evento                                    |
| PR integrado                                | ID global do PR + tipo de evento (autoral ou por mim)                   |
| PR fechado sem integração                   | Fechamento real de PR não integrado; ID da timeline quando aplicável    |
| Issue fechada/reaberta; PR reaberto por mim | ID global do evento da timeline + tipo                                  |
| Revisão                                     | ID global da revisão submetida                                          |
| Contribuição oficial                        | Conta + data do calendário oficial público                              |

Identidade de objeto não é identidade de ação. IDs legados de fechamento por objeto e por timeline exigem correspondência verificável; não fazer dedup por timestamp, título, número local ou semelhança. Quando a correspondência não puder ser estabelecida, preservar candidatos privados e resolver antes de publicar. Tipos de autoria/ação distintos podem referir-se ao mesmo objeto; nunca somá-los como categorias mutuamente exclusivas.

Inserção/atualização idempotente: idêntico = nenhuma alteração; novo = inserir uma vez; complemento confiável = enriquecer; mudança comprovada = atualizar o mesmo evento; conflito = registrar e resolver. Versão mais recente não deve apagar campos válidos por ausência de informação. Revogação/correção comprovada prevalece sobre a elegibilidade antiga. Preservar proveniência mínima necessária, privadamente; nenhum identificador bruto no público. Ausência em Search não prova exclusão.

## RN03 — Ciclo de vida

- PR criado conta na criação; PR autoral integrado conta na data real de merge, mesmo quando outro usuário o integrou. PR integrado por mim conta a ação comprovada, inclusive PR de outro autor. Não contar novamente a criação no merge. PR fechado sem merge mantém a semântica de PR não integrado/fechado, reconciliada quando reabre ou integra; não duplicar o fechamento entre coletores.
- Issues criadas contam na criação. Fechamentos autorais e fechamentos realizados por mim são categorias separadas; timeline real, com ID, ator e data, prevalece sobre snapshot de closedAt. Fechar, reabrir e fechar novamente gera dois eventos de fechamento; reabertura não duplica criação. Ações de reabertura por mim também são reconhecidas na atividade.
- Revisão conta uma vez por revisão realmente submetida por mim em PR de outro autor; PENDING não conta, DISMISSED submetida continua sendo evento, conforme metodologia existente.
- Atualizar vínculos de criação/merge, ciclos e coortes quando eventos antigos mudarem. Não usar a contagem do calendário oficial para completar artificialmente commits, PRs ou issues.

## RN04 — Dias ativos, médias, sequências e recordes

- Dia ativo = data distinta com ao menos uma atividade elegível: commit autoral, criação/integração/fechamento de PR autoral, integração/reabertura por mim, criação/fechamento autoral de issue, fechamento/reabertura por mim, revisão submetida ou contribuição oficial positiva. Atividade apenas de terceiros não ativa dia. Um dia conta no máximo uma vez, mesmo com várias categorias.
- Timestamps UTC; dia civil de atividade em America/Sao_Paulo. Calendário oficial preserva a data fornecida pelo GitHub. Ausência de cobertura não significa dia inativo. Dia corrente aberto sem atividade não interrompe a sequência atual, conforme regra existente. Maior sequência = máximo de dias consecutivos ativos no intervalo; lacuna desconhecida não é prova de inatividade nem de continuidade.
- Média diária = total / dias corridos observados do período, incluindo dia corrente quando aberto; média por dia ativo = total / dias ativos. Média semanal = total / (dias do período / 7). Média mensal em janela de meses civis = total / meses observados; se houver frações, normalizar pela fração de cada mês civil transcorrida, sem ratear o próprio total de eventos. Não dividir por zero. Exibir somente indicadores previstos no catálogo e nos critérios aprovados; não introduzir métricas novas fora da v1.
- Taxa de integração: coorte de PRs criados no período, numerador dos mesmos PRs integrados (amostra mínima existente de 5). Medianas dos ciclos reais criação→merge ou criação→fechamento. Não usar mera razão entre merges de PRs antigos e criações recentes.
- Recorde = máximo verificável no período/granularidade elegível; manter regra de empate, cobertura, fechamento de período e natureza do indicador. Não marcar recorde parcial como definitivo. Recordes diários agregados da produtividade própria autorizada são divulgáveis conforme RN12 (revisão 10/12/2026), sem expor eventos individuais nem identidade de projetos privados.
- Razões, médias, streaks, recordes e medianas não são aditivos. Não somar ou ratear células mensais para inventar dias, nem representar desconhecido como zero.

## RN05 — Código

Volume de alterações reais de commits únicos, não estoque de linhas dos projetos e não medida de qualidade. Manter bruto separado do ajustado. Metodologia de filtros atual cf2: excluir migrations/DB e metadados gerados, dumps, snapshots, dependências, vendor, lockfiles, arquivos gerados, minificados e build. Código-fonte, testes, documentação e configuração autorais não gerados entram, respeitando exclusões. Não reincluir migrations manuscritas no ajustado.

- Linhas adicionadas/removidas = adições/remoções ajustadas; modificadas = soma; saldo = adicionadas − removidas.
- Bruto = adições + remoções antes dos filtros; excluído = bruto − ajustado. Sem dupla contagem de linhas por commit + PR; merges de múltiplos pais seguem regra existente de excluir volume para evitar recontagem. Contagem de commits e cobertura de código são independentes.
- Reutilizar diffs Git locais comprovadamente correspondentes ao commit no GitHub; complementar por API. Mesma semântica para renomes, binários, merges, arquivos truncados e filtros em ambos os caminhos. Não inventar linhas; ausência ou diff incompleto fica explícito.
- Estatísticas cf1/sem versão não são cf2: reaproveitar evidência bruta verificável, recalcular ajustado com versão válida; não misturar metodologias como se completas. Invariantes aritméticas obrigatórias.

## RN06 — Linguagens

Linguagens por atividade = participação das linhas modificadas ajustadas, por classificação de arquivo determinística, para o período consultado quando verificável. Linguagens dos repositórios = composição por bytes, informação complementar de unidade distinta. Não confundir com proficiência, não somar unidades, não inferir extensões ambíguas, preservar denominador e cobertura. Projeção pública passa pelo gate de privacidade, sem revelar fontes ou categorias identificáveis.

## RN07 — Recuperação histórica única

Consolidar em cópia isolada: estado remoto atual (fonte de verdade e eventos recentes) + estado local existente + evidência Git local verificável + API autenticada para lacunas e proveniência + calendário oficial público independente. Não substituir o remoto por cópia local e não recoletar tudo do zero. Data real de criação da conta: 29/11/2021 (consultada via API GitHub). Investigar desde a criação; preservar atividade anterior associada posteriormente à conta apenas com prova. Corte histórico de referência: fechamento de 07/12/2026 em America/Sao_Paulo; preservar e reconciliar todos os eventos de 08/12 em diante, inclusive os ocorridos durante a campanha. O marco só vira checkpoint quando verificado, por coletor/fonte; não avançar artificialmente.

Regras operacionais em [recuperação histórica](historical-recovery.md). Não copiar autorizações, locks, baselines de publicação, caches ou checkpoints de um ambiente como prova de outro. Consolidar dados, não contadores.

## RN08 — Cobertura e completude

Cobertura por tipo, fonte privada e intervalo verificado. Distinguir completo dentro do escopo declarado, parcial/incompleto, indisponível, restrito/suprimido, futuro e zero comprovado. Manter uma fila retomável de lacunas; cursor esgotado, resultado Search vazio, erro ou ausência de acesso não comprovam completude nem exclusão. Lacunas antigas não invalidam automaticamente janela recente comprovada. Fonte restrita não se torna elegível por completar paginação.

Encerrar campanha quando todas as fontes/intervalos recuperáveis foram investigados, lacunas recuperáveis resolvidas, conflitos tratados, limitações definitivamente irrecuperáveis justificadas, dedup e métricas comprovadas. Não afirmar histórico absoluto além do que APIs/evidências suportam. Não abandonar lacunas recuperáveis como limitações externas. Aceite de limitação que altera expectativa é do mantenedor.

## RN09 — Períodos

Janelas móveis de 7/30/90/365 dias civis incluindo hoje; mês e ano civis; histórico desde a criação da conta; intervalos personalizados suportados pelos dados autorizados. Disponibilizar todos os meses/anos históricos elegíveis (não limitar arbitrariamente a 25 meses) e séries diárias agregadas autorais elegíveis em `America/Sao_Paulo` (revisão 10/12/2026). Antes da criação da conta não presumir cobertura; excluir datas futuras. Usar um motor único para todos os períodos e consumidores (JSON, Pages, SVG, README, export); sem somar métricas não aditivas e sem expor eventos individuais ou identidade de projetos privados.

## RN10 — Incremental

Separar campanha inicial da operação normal. Verificar novidades/alterações a cada 5 min, melhor esforço; checkpoint por fonte/coletor, sobreposição inicial de 48h, reconciliação diária de 7d, atualização de linguagens dos repositórios a cada 6h e fila específica de lacunas/revogações/alterações antigas. Reprocessar sem duplicação; jamais percorrer o histórico inteiro em todo sync. Checkpoint e dados persistidos de forma consistente. Publicar conteúdo alterado de forma segura, distinguindo tentativa, consulta completa/parcial, alteração e publicação. [Operação incremental](incremental-sync.md).

## RN11 — Infraestrutura e custo

Manter arquitetura, SQLite StateFs, contratos, Pages e GitHub Actions existentes. Estado privado remoto é fonte de verdade. Recuperação inicial no WSL em ambiente isolado; preferir verificador/coletor leve no WSL a cada 5 min com Actions como contingência, condicionado a evidência de viabilidade, credenciais mínimas existentes, disponibilidade, custo e escritor único entre ambientes. Não instalar runner público com acesso privado, não abrir portas públicas, não executar IA permanente, não criar scheduler de ChatGPT, não criar/ampliar PAT ou orçamento. Se não for possível satisfazer os gates com o acesso/custo autorizado, preservar fallback e solicitar decisão do mantenedor; não trocar a regra de negócio. Frequência não é garantia absoluta de latência.

## RN12 — Privacidade e publicação

- Somente agregados autorais elegíveis e calendário oficial público diretamente verificado, independente (não somado com métricas autorais). Sem diferença visual público/privado. Pela revisão aprovada em 10/12/2026, toda produtividade própria comprovada e autorizada (contagens, linhas, dias ativos, streaks, médias, recordes, comparações e linguagens agregadas do catálogo V1, inclusive por dia e intervalos arbitrários) é integralmente publicável, sem quantidade mínima (`minCount`), sem divulgação adiada por delta pequeno e sem ocultação por inferência de quantidade, data ou sobreposição. Não ampliar autorização de terceiros, incluir atividade alheia ou fontes desconhecidas/revogadas.
- Nunca divulgar nomes de projetos/empresas/organizações privadas, IDs, refs, SHAs, URLs, paths, títulos, mensagens, conteúdo, fontes privadas, credenciais ou eventos brutos; inclusive Git público, logs, screenshots, fixtures, export, bundle, caches e artefatos. Estado, prova e autorização ficam na fronteira privada.
- Preservar gate ApprovedDataset, catálogo, allowlist, autorização/revogação, HMAC/âncora, anti-replay, fencing e baseline da última divulgação. Falhas estruturais e risco de identificação de projetos privados continuam fail-closed.
- Valores indisponíveis/incompletos nunca viram zeros ou estimativas exatas; cobertura parcial e indisponibilidade real continuam explícitas.
- Release apenas após [aceite da v1](v1-acceptance.md) e autorização explícita. Melhorias futuras não ampliam o escopo aprovado.
