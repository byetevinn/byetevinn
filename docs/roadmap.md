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
| B — Governança e segurança      |  10% | #2, #7, #8, #9 | #2, #8 (2/4)     |                                        5% |
| C — Coleta e persistência       |  25% | #10–#15        | #10–#15 (6/6)    |                                       25% |
| D — Motor de métricas           |  15% | #16–#19        | #16, #18 (2/4)   |                                      7,5% |
| E — Identidade visual e READMEs |  12% | #20–#23        | #21, #22 (2/4)   |                                        6% |
| F — Dashboard interativo        |  15% | #24–#28        | #24–#28 (5/5)    |                                       15% |
| G — Automação e publicação      |   8% | #29–#31        | —                | 0% (CI remota básica antecipada, ver #31) |
| H — Homologação e release       |   5% | #32–#33        | —                |                                        0% |
| **Total**                       | 100% | 32             | 20/32            |                                **66,00%** |

Por onda: 1 (A+B, 20%) = 12,5% (62,5% da onda); 2 (C+D, 40%) = 32,5% (81,25% da onda); 3 (E+F, 27%) = 21,0% (77,78% da onda); demais 0%.

## Pendências por onda (Waves 01–03)

| Issue | Onda | Estado             | Pendência                                                               |
| ----- | ---- | ------------------ | ----------------------------------------------------------------------- |
| #3    | 1    | parcial            | Amostra histórica **privada** com dados reais (exige #7)                |
| #7    | 1    | parcial, `blocked` | Autorização explícita de coleta/divulgação e secrets (mantenedor)       |
| #9    | 1    | parcial, `blocked` | Escolha/aprovação da licença (`docs/governance/license-proposal.md`)    |
| #17   | 2    | parcial            | Validação com amostra histórica real autorizada (exige #7)              |
| #19   | 2    | parcial            | Validação com amostra real autorizada contra referência (exige #7)      |
| #20   | 3    | parcial, `blocked` | Confirmação de cargos, competências e links institucionais (mantenedor) |
| #23   | 3    | parcial            | Substituição definitiva dos READMEs na raiz (depende de #20 e Wave 04)  |

## Bloqueios do mantenedor

1. Autorizar (ou não) coleta e divulgação agregada de fontes privadas e criar os secrets documentados em `docs/security/auth.md` (#7).
2. Escolher a licença (#9).
3. Fornecer amostra histórica privada para reprodução (#3, #17, #19) — opcional enquanto não houver credencial.
4. Confirmar cargos, competências e links institucionais (#20, #23).

## Melhorias transversais obrigatórias (fora do cálculo de pesos)

| Issue | Escopo                                                                             | Estado                                                                                   |
| ----- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| #64   | Organização do monorepo por domínios, testes colocados e documentação categorizada | concluída: packages, collector, renderer, dashboard, docs e scripts no padrão definitivo |

A #64 é complementar e transversal: não é um EP, não altera os pesos nem o denominador das 32 issues originais e não conta para o progresso.
