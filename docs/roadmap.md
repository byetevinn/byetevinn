# Roadmap — Engineering Analytics (v2)

Fonte de verdade de execução: epic [#1](https://github.com/byetevinn/byetevinn/issues/1), milestone `v1.0.0`, Relationships nativos e configuração versionada [roadmap-config.json](governance/roadmap-config.json).

## Progresso formal (Roadmap v2)

- **Progresso ponderado atual**: **39,91%** (**85 / 213 SP** Fibonacci; **14/36** entregas formalmente aceitas; **128 SP** restantes).
- **Baseline histórica v1 (preservada para referência)**: **48,00%** (14/32). Metodologia v1 por frentes preservada apenas como referência histórica.
- **Estrutura verificada**: **38** issues totais (#1 epic + 32 EPs #2–#33 + 4 incrementais #131–#134 + #64 histórico transversal fora do denominador), **37** sub-issues diretas de #1 e **87** relações `blocked_by` acíclicas.
- **Status nativos**: In progress: **1** · Done: **15** · In review: **18** · Todo: **2** · Backlog: **2**.

## Visão por onda

| Onda    | Entregas | Aceitas | Pontos (SP) | Concluídos (SP) |
| ------- | -------: | ------: | ----------: | --------------: |
| Wave 01 |        8 |       5 |          36 |              24 |
| Wave 02 |       10 |       8 |          71 |              58 |
| Wave 03 |       12 |       1 |          66 |               3 |
| Wave 04 |        4 |       0 |          29 |               0 |
| Wave 05 |        2 |       0 |          11 |               0 |

## Entregas ponderadas (36 itens no denominador)

| Issue | Onda | Tipo    | Prioridade |  SP | Status nativo                  | PRs / Notas      | Dependências (`blocked_by`)                                                                     |
| ----: | :--: | ------- | :--------: | --: | ------------------------------ | ---------------- | ----------------------------------------------------------------------------------------------- |
|    #2 | W01  | Task    |     P0     |   5 | Done                           | —                | —                                                                                               |
|    #3 | W01  | Task    |     P0     |   5 | In review                      | —                | #2, #7                                                                                          |
|    #4 | W01  | Task    |     P1     |   3 | Done                           | —                | #2                                                                                              |
|    #5 | W01  | Task    |     P1     |   3 | Done                           | —                | #4                                                                                              |
|    #6 | W01  | Task    |     P1     |   5 | Done                           | —                | #5                                                                                              |
|    #7 | W01  | Task    |     P0     |   5 | Todo (`needs:maintainer`)      | —                | #2, #4                                                                                          |
|    #8 | W01  | Feature |     P0     |   8 | Done                           | —                | #4, #5                                                                                          |
|    #9 | W01  | Task    |     P1     |   2 | Todo (`needs:maintainer`)      | —                | #2                                                                                              |
|   #10 | W02  | Feature |     P0     |   8 | Done                           | —                | #6                                                                                              |
|   #11 | W02  | Feature |     P0     |   5 | Done                           | —                | #8, #10                                                                                         |
|   #12 | W02  | Feature |     P0     |   8 | Done                           | —                | #11                                                                                             |
|   #13 | W02  | Feature |     P0     |   8 | Done                           | —                | #11                                                                                             |
|   #14 | W02  | Feature |     P0     |   8 | Done                           | —                | #12                                                                                             |
|   #15 | W02  | Feature |     P0     |   8 | Done                           | —                | #8, #11                                                                                         |
|   #16 | W02  | Feature |     P0     |   8 | Done                           | —                | #12, #13, #15                                                                                   |
|   #17 | W02  | Feature |     P1     |   5 | In review                      | —                | #7, #14, #16                                                                                    |
|   #18 | W02  | Feature |     P1     |   5 | Done                           | —                | #13, #16                                                                                        |
|   #19 | W02  | Feature |     P0     |   8 | In review                      | —                | #8, #17, #18                                                                                    |
|   #20 | W03  | Task    |     P1     |   3 | In review (`needs:maintainer`) | —                | #2                                                                                              |
|   #21 | W03  | Feature |     P1     |   5 | In review                      | —                | #131, #133                                                                                      |
|   #22 | W03  | Feature |     P1     |   8 | In review                      | —                | #21, #133                                                                                       |
|   #23 | W03  | Feature |     P1     |   3 | In review                      | —                | #20, #22, #31                                                                                   |
|   #24 | W03  | Feature |     P1     |   3 | Done                           | —                | #5, #6                                                                                          |
|   #25 | W03  | Feature |     P1     |   5 | In review                      | —                | #132, #133, #134                                                                                |
|   #26 | W03  | Feature |     P1     |   8 | In review                      | —                | #132, #133, #134                                                                                |
|   #27 | W03  | Feature |     P1     |   5 | In review                      | —                | #132, #133, #134                                                                                |
|   #28 | W03  | Feature |     P1     |   5 | In review                      | —                | #31, #131, #132                                                                                 |
|   #29 | W04  | Feature |     P0     |   8 | In review                      | —                | #7, #15, #19                                                                                    |
|   #30 | W04  | Feature |     P0     |   8 | In review                      | —                | #8, #19, #29                                                                                    |
|   #31 | W04  | Feature |     P1     |   5 | In review                      | —                | #6, #24, #30                                                                                    |
|   #32 | W05  | Task    |     P0     |   8 | Backlog                        | —                | #3, #9, #17, #19, #20, #21, #22, #23, #25, #26, #27, #28, #29, #30, #31, #131, #132, #133, #134 |
|   #33 | W05  | Task    |     P1     |   3 | Backlog                        | —                | #32                                                                                             |
|  #131 | W03  | Feature |     P1     |   8 | In review                      | #125, #126, #129 | #24                                                                                             |
|  #132 | W03  | Feature |     P1     |   8 | In review                      | #130             | #16, #24                                                                                        |
|  #133 | W03  | Feature |     P1     |   5 | In review                      | #127, #135       | #24                                                                                             |
|  #134 | W04  | Feature |     P0     |   8 | In review                      | #128             | #8, #15                                                                                         |

### Itens fora do denominador

- **#1** — Epic mestre do roadmap (`In progress`).
- **#64** — Melhoria transversal histórica de estrutura/testes (`Done`, fechada como `completed`, sem alterar denominador).

## Caminho crítico e dependências principais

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
  I32 --> I33["#33 Release v1.0.0"]
```

## Burnup / Burndown e alterações de escopo

Baseline observada em **2026-12-04**: **213 SP** totais, **85 SP** concluídos, **128 SP** restantes. Com apenas 1 ponto observado, não há série histórica de tendência nem curva ideal/prazo aprovado.

- ![Roadmap Burnup](governance/roadmap-burnup.svg)
- ![Roadmap Burndown](governance/roadmap-burndown.svg)

| Data       | Total SP | Concluído SP | Restante SP | Entregas | Observação                                                              |
| ---------- | -------: | -----------: | ----------: | -------: | ----------------------------------------------------------------------- |
| 2026-12-04 |      213 |           85 |         128 |    14/36 | Baseline inicial observada na migração Roadmap v2 (32 EPs + #131-#134). |

### Histórico de escopo

| Data       | Delta SP | Issues                 | Motivo                                                                                                                               |
| ---------- | -------: | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-12-04 |      +29 | #131, #132, #133, #134 | Inclusão das entregas incrementais da Rodada 04.2 (UX/Layout Stability, DateRangePicker, Identidade Semântica e Local Real Preview). |

## Decisões pendentes do mantenedor (`needs:maintainer` e release gates)

1. **#7** — Autorizar (ou não) coleta privada e configurar secrets documentados (`docs/security/auth.md`).
2. **#9** — Escolher a licença do projeto.
3. **#20** — Confirmar dados/conteúdo profissional público.
4. **#32 e #33** — Homologação final, ativação de automação (Wave 04 desativada) e release `v1.0.0`.

## Consolidação técnica recente (Rodada 04.2 — PRs #122–#136)

Entregas A–K integradas e validadas em ambiente local/sintético (#122–#130, #135, #136); #131–#134 permanecem abertas em `In review` aguardando critérios finais e homologação em #32. Nenhuma ativação de produção; Wave 05 não iniciada.
