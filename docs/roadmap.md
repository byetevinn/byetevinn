# Roadmap v1.0.0

Fonte de verdade: issue #1 e issues da milestone `v1.0.0`. Este arquivo espelha o progresso ponderado **pelas frentes do roadmap mestre** (não por onda).

## Metodologia

- Peso por frente (A–H); cada frente divide o peso igualmente entre suas issues de execução (#N = EP-(N−1); #2 = EP-05).
- A epic #1 não conta. Só conta issue integrada, validada e **fechada** (ver `AGENTS.md`, seções 11 e 13).
- Valores intermediários sem arredondamento; só o total é arredondado para exibição.

## Estado por frente

| Frente                          | Peso | Issues         | Concluídas               |                      Contribuição (exata) |
| ------------------------------- | ---: | -------------- | ------------------------ | ----------------------------------------: |
| A — Viabilidade e fundação      |  10% | #3, #4, #5, #6 | #4, #5, #6 (3/4)         |                                      7,5% |
| B — Governança e segurança      |  10% | #2, #7, #8, #9 | #2, #8 (2/4)             |                                        5% |
| C — Coleta e persistência       |  25% | #10–#15        | #10, #11, #12, #15 (4/6) |                            100/6 ≈ 16,67% |
| D — Motor de métricas           |  15% | #16–#19        | #16 (1/4)                |                                     3,75% |
| E — Identidade visual e READMEs |  12% | #20–#23        | —                        |                                        0% |
| F — Dashboard interativo        |  15% | #24–#28        | —                        |                                        0% |
| G — Automação e publicação      |   8% | #29–#31        | —                        | 0% (CI remota básica antecipada, ver #31) |
| H — Homologação e release       |   5% | #32–#33        | —                        |                                        0% |
| **Total**                       | 100% | 32             | 10/32                    |                     **32,92%** (32,9166…) |

Por onda: 1 (A+B, 20%) = 12,5% (62,5% da onda); 2 (C+D, 40%) = 20,42% (51,04% da onda); demais 0%.

O progresso **formal** só conta issues fechadas. Implementações técnicas parciais (sem contar): #13 (falta reabertura de PR e estados/dismissals de revisão), #14 (falta distribuição de linguagens das alterações e fallback Git), #17 (falta reproduzir amostra histórica autorizada), #18 (faltam comparação com período anterior e mediana de resolução de issues), #19 (falta validar amostra real e integrar publicadores), #3, #7 e #9. Todas as validações contra a API real continuam pendentes (dependem de #7); nada foi executado com credenciais.

## Wave 01 — pendências

| Issue | Estado             | Pendência                                                                         |
| ----- | ------------------ | --------------------------------------------------------------------------------- |
| #3    | parcial            | Amostra histórica **privada** e fechamento/reabertura com dados reais (exigem #7) |
| #7    | parcial, `blocked` | Autorização explícita de coleta/divulgação e criação dos secrets (mantenedor)     |
| #9    | parcial, `blocked` | Escolha/aprovação da licença (`docs/governance/license-proposal.md`)              |

A #8 foi reaberta (F17) e fechada de novo após o teste de privacidade ponta a ponta do pipeline; a integração do gate nos publicadores JSON/SVG/CSV/Pages foi **redistribuída formalmente** para #19, #22, #28 e #30 sem reduzir o nível de segurança. O teto teórico sem as três pendências externas da Wave 01 é 52,50% apenas se todas as issues da Wave 02 forem concluídas; o progresso real não é ajustado artificialmente.

## Bloqueios do mantenedor

1. Autorizar (ou não) coleta e divulgação agregada de fontes privadas e criar os secrets documentados em `docs/security/auth.md` (#7).
2. Escolher a licença (#9).
3. Fornecer um valor de referência privado para reprodução histórica (#3) — opcional enquanto não houver credencial.
4. Confirmar cargos, competências e links (#20, Wave 03).

## Parciais (Wave 02)

Ver "Estado por frente". Pipeline local, persistência, coletores e dataset existem e são testados com GitHub falso e dados sintéticos; **não** há validação real nem publicadores (Wave 03/04).

## Melhorias transversais obrigatórias (fora do cálculo de pesos)

| Issue | Escopo                                                                             | Estado                                                                                                    |
| ----- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| #64   | Organização do monorepo por domínios, testes colocados e documentação categorizada | em andamento: packages, collector, docs e scripts integrados; dashboard/renderer nascem na estrutura nova |

A #64 é complementar e transversal: não é um EP, não altera os pesos nem o denominador das 32 issues originais e não conta para o progresso.
