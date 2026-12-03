# Roadmap v1.0.0

Fonte de verdade: issue #1 e issues da milestone `v1.0.0`. Este arquivo espelha o progresso ponderado **pelas frentes do roadmap mestre** (não por onda).

## Metodologia

- Peso por frente (A–H); cada frente divide o peso igualmente entre suas issues de execução (#N = EP-(N−1); #2 = EP-05).
- A epic #1 não conta. Só conta issue integrada, validada e **fechada** (ver `AGENTS.md`, seções 11 e 13).
- Valores intermediários sem arredondamento; só o total é arredondado para exibição.

## Estado por frente

| Frente                          | Peso | Issues         | Concluídas       |                      Contribuição (exata) |
| ------------------------------- | ---: | -------------- | ---------------- | ----------------------------------------: |
| A — Viabilidade e fundação      |  10% | #3, #4, #5, #6 | #4, #5, #6 (3/4) |                                      7,5% |
| B — Governança e segurança      |  10% | #2, #7, #8, #9 | #2 (1/4)         |                                      2,5% |
| C — Coleta e persistência       |  25% | #10–#15        | #10 (1/6)        |                            25/6 ≈ 4,1667% |
| D — Motor de métricas           |  15% | #16–#19        | —                |                                        0% |
| E — Identidade visual e READMEs |  12% | #20–#23        | —                |                                        0% |
| F — Dashboard interativo        |  15% | #24–#28        | —                |                                        0% |
| G — Automação e publicação      |   8% | #29–#31        | —                | 0% (CI remota básica antecipada, ver #31) |
| H — Homologação e release       |   5% | #32–#33        | —                |                                        0% |
| **Total**                       | 100% | 32             | 5/32             |                     **14,17%** (14,1666…) |

Por onda: 1 (A+B, 20%) = 10%; 2 (C+D, 40%) = 4,17%; demais 0%.

A #8 foi **reaberta** (F17): o gate do núcleo está homologado, mas o teste ponta a ponta do pipeline local e a integração por formato (redistribuída formalmente para #19, #22, #28 e #30, sem reduzir o nível de segurança) ainda não existem. O percentual anterior (16,67%) contava a #8 como fechada.

## Wave 01 — pendências

| Issue | Estado             | Pendência                                                                         |
| ----- | ------------------ | --------------------------------------------------------------------------------- |
| #3    | parcial            | Amostra histórica **privada** e fechamento/reabertura com dados reais (exigem #7) |
| #7    | parcial, `blocked` | Autorização explícita de coleta/divulgação e criação dos secrets (mantenedor)     |
| #9    | parcial, `blocked` | Escolha/aprovação da licença (`docs/license-proposal.md`)                         |

A meta de 24,17% só é atingível com a resolução dessas três pendências externas; o progresso real **não** é ajustado artificialmente.

## Bloqueios do mantenedor

1. Autorizar (ou não) coleta e divulgação agregada de fontes privadas e criar os secrets documentados em `docs/auth.md` (#7).
2. Escolher a licença (#9).
3. Fornecer um valor de referência privado para reprodução histórica (#3) — opcional enquanto não houver credencial.
4. Confirmar cargos, competências e links (#20, Wave 03).

## Parciais (Wave 02)

#11, #12 e #13 têm modelo de eventos, política de fontes e contribuições oficiais; faltam coleta paginada em volume, persistência (#15) e cobertura.
