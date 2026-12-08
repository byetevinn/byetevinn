# Roadmap — Engineering Analytics (v2)

Fonte de verdade de execução: epic [#1](https://github.com/byetevinn/byetevinn/issues/1), escopo cumulativo `v1.0.0`, milestones por versão, Relationships nativos e configuração versionada [roadmap-config.json](governance/roadmap-config.json).

## Progresso formal (Roadmap v2)

- **Progresso ponderado atual**: **95,02%** (**210 / 221 SP** Fibonacci; **35/37** entregas formalmente aceitas; **11 SP** restantes).
- **Baseline histórica v1 (preservada para referência)**: **48,00%** (14/32). Metodologia v1 por frentes preservada apenas como referência histórica.
- **Estrutura verificada**: **67** issues totais (incluindo epic #1 e histórico transversal fora do denominador), **39** sub-issues diretas de #1 e **135** relações `blocked_by` acíclicas.
- **Status reconciliados (estado GitHub e fallback versionado para campos nativos indisponíveis)**: In progress: **5** · Done: **50** · Todo: **10** · Backlog: **2**.

## Progresso por versão

Escopo de cada versão, não comprovação de release. DEVOPS tem esforço separado do denominador V1. [Política de versionamento](governance/versioning.md).

| Versão                                                            | Entrega                        | Issues aceitas | Esforço DEVOPS |
| ----------------------------------------------------------------- | ------------------------------ | -------------: | -------------: |
| [v0.7.0](https://github.com/byetevinn/byetevinn/milestone/2)      | Engenharia eficiente           |            8/8 |             29 |
| [v0.7.1](https://github.com/byetevinn/byetevinn/milestone/7)      | Hardening DEVOPS               |            5/5 |             14 |
| [v0.7.2](https://github.com/byetevinn/byetevinn/milestone/8)      | Garantias finais de integração |            0/4 |             11 |
| [v0.8.0](https://github.com/byetevinn/byetevinn/milestone/3)      | Consolidação histórica         |            0/3 |              — |
| [v0.9.0](https://github.com/byetevinn/byetevinn/milestone/4)      | Indicadores e operação         |            0/4 |              — |
| [v1.0.0-rc.1](https://github.com/byetevinn/byetevinn/milestone/5) | Homologação                    |            0/2 |              — |
| [v1.0.0](https://github.com/byetevinn/byetevinn/milestone/1)      | MVP estável                    |            0/3 |              — |
| [v1.1.0](https://github.com/byetevinn/byetevinn/milestone/6)      | Pós-MVP: espanhol              |            0/1 |              — |

## Visão por onda

| Onda    | Entregas | Aceitas | Pontos (SP) | Concluídos (SP) |
| ------- | -------: | ------: | ----------: | --------------: |
| Wave 01 |        8 |       8 |          36 |              36 |
| Wave 02 |       10 |      10 |          71 |              71 |
| Wave 03 |       13 |      13 |          74 |              74 |
| Wave 04 |        4 |       4 |          29 |              29 |
| Wave 05 |        2 |       0 |          11 |               0 |

## Entregas ponderadas (37 itens no denominador)

| Issue | Onda | Tipo    | Prioridade |  SP | Status nativo             | PRs / Notas                                                            | Dependências (`blocked_by`)                                                                                 |
| ----: | :--: | ------- | :--------: | --: | ------------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
|    #2 | W01  | Task    |     P0     |   5 | Done                      | —                                                                      | —                                                                                                           |
|    #3 | W01  | Task    |     P0     |   5 | Done                      | —                                                                      | #2, #7                                                                                                      |
|    #4 | W01  | Task    |     P1     |   3 | Done                      | —                                                                      | #2                                                                                                          |
|    #5 | W01  | Task    |     P1     |   3 | Done                      | —                                                                      | #4                                                                                                          |
|    #6 | W01  | Task    |     P1     |   5 | Done                      | —                                                                      | #5                                                                                                          |
|    #7 | W01  | Task    |     P0     |   5 | Done (`needs:maintainer`) | —                                                                      | #2, #4                                                                                                      |
|    #8 | W01  | Feature |     P0     |   8 | Done                      | —                                                                      | #4, #5                                                                                                      |
|    #9 | W01  | Task    |     P1     |   2 | Done                      | #145                                                                   | #2                                                                                                          |
|   #10 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #6                                                                                                          |
|   #11 | W02  | Feature |     P0     |   5 | Done                      | —                                                                      | #8, #10                                                                                                     |
|   #12 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #11                                                                                                         |
|   #13 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #11                                                                                                         |
|   #14 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #12                                                                                                         |
|   #15 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #8, #11                                                                                                     |
|   #16 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #12, #13, #15                                                                                               |
|   #17 | W02  | Feature |     P1     |   5 | Done                      | —                                                                      | #7, #14, #16                                                                                                |
|   #18 | W02  | Feature |     P1     |   5 | Done                      | —                                                                      | #13, #16                                                                                                    |
|   #19 | W02  | Feature |     P0     |   8 | Done                      | —                                                                      | #8, #17, #18                                                                                                |
|   #20 | W03  | Task    |     P1     |   3 | Done                      | #157                                                                   | #2                                                                                                          |
|   #21 | W03  | Feature |     P1     |   5 | Done                      | #158                                                                   | #131, #133                                                                                                  |
|   #22 | W03  | Feature |     P1     |   8 | Done                      | —                                                                      | #21, #133                                                                                                   |
|   #23 | W03  | Feature |     P1     |   3 | Done                      | —                                                                      | #20, #22, #31                                                                                               |
|   #24 | W03  | Feature |     P1     |   3 | Done                      | —                                                                      | #5, #6                                                                                                      |
|   #25 | W03  | Feature |     P1     |   5 | Done                      | —                                                                      | #132, #133, #134                                                                                            |
|   #26 | W03  | Feature |     P1     |   8 | Done                      | #139, #146, #148, #151                                                 | #132, #133, #134                                                                                            |
|   #27 | W03  | Feature |     P1     |   5 | Done                      | —                                                                      | #132, #133, #134                                                                                            |
|   #28 | W03  | Feature |     P1     |   5 | Done                      | —                                                                      | #31, #131, #132                                                                                             |
|   #29 | W04  | Feature |     P0     |   8 | Done (`needs:maintainer`) | —                                                                      | #7, #15, #19                                                                                                |
|   #30 | W04  | Feature |     P0     |   8 | Done (`needs:maintainer`) | —                                                                      | #8, #19, #29                                                                                                |
|   #31 | W04  | Feature |     P1     |   5 | Done (`needs:maintainer`) | —                                                                      | #6, #24, #30                                                                                                |
|   #32 | W05  | Task    |     P0     |   8 | Todo                      | —                                                                      | #3, #9, #17, #19, #20, #21, #22, #23, #25, #26, #27, #28, #29, #30, #31, #131, #132, #133, #134, #162, #251 |
|   #33 | W05  | Task    |     P1     |   3 | Backlog                   | —                                                                      | #32                                                                                                         |
|  #131 | W03  | Feature |     P1     |   8 | Done                      | #125, #126, #129, #138, #139, #143, #146, #148, #149, #154, #156, #160 | #24                                                                                                         |
|  #132 | W03  | Feature |     P1     |   8 | Done                      | #130, #143, #146, #148, #151, #153                                     | #16, #24                                                                                                    |
|  #133 | W03  | Feature |     P1     |   5 | Done                      | #127, #135, #139, #147, #152, #155                                     | #24                                                                                                         |
|  #134 | W04  | Feature |     P0     |   8 | Done                      | #128, #141, #142, #150, #159, #161                                     | #8, #15                                                                                                     |
|  #162 | W03  | Feature |     P1     |   8 | Done                      | —                                                                      | #26, #28, #134                                                                                              |

### Itens fora do denominador

- **#1** — EP-00 — Roadmap mestre v1.0.0 | Engineering Profile (`In progress`).
- **#64** — Refactor — Organizar monorepo por domínios, testes e documentação (`Done`; deps: #5).
- **#167** — Task — Otimizar CI, caches e sincronização automática do roadmap (`Done`; deps: #2, #6).
- **#243** — A20.01 — Inventariar e reconciliar as fontes históricas (`Todo`; deps: #260, #274).
- **#244** — A20.02 — Consolidar eventos por identidade canônica e idempotência (`Todo`; deps: #243).
- **#245** — A20.03 — Completar histórico recuperável e validar proveniência (`Todo`; deps: #244).
- **#246** — A20.04 — Recuperar estatísticas de código na metodologia vigente (`Todo`; deps: #245).
- **#247** — A20.05 — Recalcular indicadores e projeção pública integral (`Todo`; deps: #245, #246).
- **#248** — A20.06 — Estabelecer sincronização incremental e checkpoints definitivos (`Todo`; deps: #244, #245).
- **#249** — A20.07 — Implantar base consolidada e automação privada segura (`Todo`; deps: #247, #248).
- **#250** — A20.08 — Homologar produto integral com dados reais (`Todo`; deps: #249).
- **#251** — A20.09 — Reconciliar roadmap e preparar aceite final (`Todo`; deps: #250).
- **#253** — DEVOPS-01 — Instituir versionamento SemVer e governança de releases (`Done`).
- **#254** — DEVOPS-02 — Estabilizar ambiente E2E (`Done`).
- **#255** — DEVOPS-03 — Classificador central FAST/STANDARD/FULL (`Done`; deps: #254).
- **#256** — DEVOPS-04 — Hooks e validações locais proporcionais (`Done`; deps: #255).
- **#257** — DEVOPS-05 — Gate remoto fail-closed e integração de alta frequência (`Done`; deps: #255, #256).
- **#258** — DEVOPS-06 — Paralelismo, cache e testes afetados (`Done`; deps: #255, #256).
- **#259** — DEVOPS-07 — CD condicional e eliminação de redundâncias (`Done`; deps: #257, #258).
- **#260** — DEVOPS-08 — Homologação de eficiência e operação multiagente (`Done`; deps: #253, #254, #255, #256, #257, #258, #259).
- **#270** — COR-01 — F01+F02: Fronteira confiável e gate fail-closed (`Done`).
- **#271** — COR-02 — F03+F05: Fingerprint seguro, plano único e classificação correta (`Done`).
- **#272** — COR-03 — F04+F06: CD protegido e eliminação da CI pós-merge redundante (`Done`; deps: #270, #271).
- **#273** — COR-04 — F07: Paralelismo real, cobertura afetada e benchmarks (`Done`; deps: #270, #271).
- **#274** — COR-05 — F08+F09: Reconciliação, deploy real, homologação e v0.7.1 (`Done`; deps: #270, #271, #272, #273).
- **#287** — R01 — Controle de confiança real e guard determinístico de merge (`In progress`).
- **#288** — R02 — Contrato v2 e evidência por árvore em todos os jobs (`In progress`; deps: #287).
- **#289** — R03 — CD cumulativo baseado no último deployment success no github-pages (`In progress`; deps: #287, #288).
- **#290** — R04 — Reuso comprovado PR -> main e checkpoints reais (`In progress`; deps: #287, #288).
- **#175** — Feature — Internacionalização completa em espanhol (ES): dashboard, READMEs e assets (`Backlog`).

## Caminho crítico e dependências principais

A20 — [plano mestre de conclusão](product/a20-execution-plan.md), [regras aprovadas](product/v1-business-rules.md) e [aceite](product/v1-acceptance.md). Nove subtarefas de #32, sem SP adicionais; #175 permanece evolução futura.

```mermaid
flowchart LR
  I7["#7 Credenciais/Autorização (needs:maintainer)"] --> I3["#3 Viabilidade API"]
  I8["#8 Privacidade"] --> I134["#134 Local Real Preview"]
  I15["#15 Persistência/Backfill"] --> I134
  I16["#16 Motor de Métricas"] --> I132["#132 DateRangePicker"]
  I24["#24 App React/Vite"] --> I131["#131 Design/Layout"]
  I24 --> I132
  I24 --> I133["#133 Identidade Semântica"]
  I9["#9 Licença (needs:maintainer)"] --> I32["#32 Homologação Final"]
  I20["#20 Conteúdo Profissional (needs:maintainer)"] --> I32
  I131 --> I32
  I132 --> I32
  I133 --> I32
  I134 --> I32
  I26["#26 Atividade"] --> I162["#162 Comparação multidimensional"]
  I28["#28 Exportação e navegação"] --> I162
  I134 --> I162
  I162 --> I32
  I243["#243 A20.01"]
  I260 --> I243
  I274 --> I243
  I244["#244 A20.02"]
  I243 --> I244
  I245["#245 A20.03"]
  I244 --> I245
  I246["#246 A20.04"]
  I245 --> I246
  I247["#247 A20.05"]
  I245 --> I247
  I246 --> I247
  I248["#248 A20.06"]
  I244 --> I248
  I245 --> I248
  I249["#249 A20.07"]
  I247 --> I249
  I248 --> I249
  I250["#250 A20.08"]
  I249 --> I250
  I251["#251 A20.09"]
  I250 --> I251
  I253["#253 DEVOPS-01"]
  I254["#254 DEVOPS-02"]
  I255["#255 DEVOPS-03"]
  I254 --> I255
  I256["#256 DEVOPS-04"]
  I255 --> I256
  I257["#257 DEVOPS-05"]
  I255 --> I257
  I256 --> I257
  I258["#258 DEVOPS-06"]
  I255 --> I258
  I256 --> I258
  I259["#259 DEVOPS-07"]
  I257 --> I259
  I258 --> I259
  I260["#260 DEVOPS-08"]
  I253 --> I260
  I254 --> I260
  I255 --> I260
  I256 --> I260
  I257 --> I260
  I258 --> I260
  I259 --> I260
  I270["#270 COR-01"]
  I271["#271 COR-02"]
  I272["#272 COR-03"]
  I270 --> I272
  I271 --> I272
  I273["#273 COR-04"]
  I270 --> I273
  I271 --> I273
  I274["#274 COR-05"]
  I270 --> I274
  I271 --> I274
  I272 --> I274
  I273 --> I274
  I287["#287 R01"]
  I288["#288 R02"]
  I287 --> I288
  I289["#289 R03"]
  I287 --> I289
  I288 --> I289
  I290["#290 R04"]
  I287 --> I290
  I288 --> I290
  I251 --> I32
  I32 --> I33["#33 Release v1.0.0"]
```

## Burnup / Burndown e alterações de escopo

Última observação em **2026-12-08**: **221 SP** totais, **210 SP** concluídos, **11 SP** restantes. Com apenas 7 ponto observado, não há série histórica de tendência nem curva ideal/prazo aprovado.

- ![Roadmap Burnup](governance/roadmap-burnup.svg)
- ![Roadmap Burndown](governance/roadmap-burndown.svg)

| Data       | Total SP | Concluído SP | Restante SP | Entregas | Observação                                                                                                                                                                                                                               |
| ---------- | -------: | -----------: | ----------: | -------: | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-04 |      221 |           98 |         123 |    16/37 | Observação consolidada do dia. Baseline inicial da migração v2: 85/213 SP (14/36); antes da ampliação: 98/213 SP (16/36); #162 acrescentou 8 SP. Status de execução dos abertos usa fallback versionado quando campo nativo inacessível. |
| 2026-12-05 |      221 |          129 |          92 |    22/37 | Marco automático reconciliado: 129/221 SP (22/37 entregas).                                                                                                                                                                              |
| 2026-12-05 |      221 |          147 |          74 |    25/37 | Marco automático reconciliado: 147/221 SP (25/37 entregas).                                                                                                                                                                              |
| 2026-12-05 |      221 |          165 |          56 |    28/37 | Marco automático reconciliado: 165/221 SP (28/37 entregas).                                                                                                                                                                              |
| 2026-12-06 |      221 |          173 |          48 |    29/37 | Marco automático reconciliado: 173/221 SP (29/37 entregas).                                                                                                                                                                              |
| 2026-12-06 |      221 |          194 |          27 |    32/37 | Marco automático reconciliado: 194/221 SP (32/37 entregas).                                                                                                                                                                              |
| 2026-12-08 |      221 |          210 |          11 |    35/37 | Marco automático reconciliado: 210/221 SP (35/37 entregas).                                                                                                                                                                              |

### Histórico de escopo

| Data       | Delta SP | Issues                                               | Motivo                                                                                                                                                                          |
| ---------- | -------: | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-04 |      +29 | #131, #132, #133, #134                               | Inclusão das entregas incrementais da Rodada 04.2 (UX/Layout Stability, DateRangePicker, Identidade Semântica e Local Real Preview).                                            |
| 2026-12-04 |       +8 | #162                                                 | Ampliação aprovada: comparação multidimensional de atividade e produtividade (Wave 03). Correções da comparação existente em #26/#28 e granularidade em #134 mantêm seus pesos. |
| 2026-12-08 |       +0 | #243, #244, #245, #246, #247, #248, #249, #250, #251 | A20: desdobramento corretivo aprovado de #32; nove subtarefas sem peso, mantém 221 SP / 37 entregas.                                                                            |
| 2026-12-08 |       +0 | #253, #254, #255, #256, #257, #258, #259, #260       | DEVOPS v0.7.0: oito subtarefas, estimativa separada de 29 SP; escopo V1 permanece 221 SP/37 entregas.                                                                           |
| 2026-12-08 |       +0 | #270, #271, #272, #273, #274                         | Hardening DEVOPS v0.7.1: cinco subtarefas corretivas (F01–F09), estimativa separada de 14 SP; escopo V1 permanece 221 SP/37 entregas.                                           |

## Decisões pendentes do mantenedor (`needs:maintainer` e release gates)

1. **#7** — Definir autorização por fonte/finalidade e credenciais de produção (`docs/security/auth.md`); coleta local própria não autoriza publicação ou terceiros.
2. **#9** — Escolher a licença do projeto.
3. **#20** — Confirmar dados/conteúdo profissional público.
4. **#32 e #33** — Homologação final, comprovação operacional da automação e release `v1.0.0`.

## Consolidação técnica e ampliação do escopo

Consultar estados, PRs e dependências da tabela acima. Comparação existente permanece na #26/#28; dados locais na #134; evolução multidimensional na #162. A homologação global #32 sucede o aceite individual. A20 exige validação da produção existente, sem declarar aceite antes das evidências.
