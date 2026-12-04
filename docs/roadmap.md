# Roadmap v1.0.0

Fonte de verdade: issue #1 e issues da milestone `v1.0.0`. Este arquivo espelha o progresso ponderado **pelas frentes do roadmap mestre** (não por onda).

## Metodologia

- Peso por frente (A–H); cada frente divide o peso igualmente entre suas issues de execução (#N = EP-(N−1); #2 = EP-05).
- A epic #1 não conta. Só conta issue integrada, validada e **fechada** (ver `AGENTS.md`, seções 11 e 13).
- Valores intermediários sem arredondamento; só o total é arredondado para exibição.

## Estado por frente

| Frente                          | Peso | Issues         | Concluídas       |                        Contribuição (exata) |
| ------------------------------- | ---: | -------------- | ---------------- | ------------------------------------------: |
| A — Viabilidade e fundação      |  10% | #3, #4, #5, #6 | #4, #5, #6 (3/4) |                                        7,5% |
| B — Governança e segurança      |  10% | #2, #7, #8, #9 | #2, #8 (2/4)     |                                          5% |
| C — Coleta e persistência       |  25% | #10–#15        | #10–#15 (6/6)    |                                         25% |
| D — Motor de métricas           |  15% | #16–#19        | #16, #18 (2/4)   |                                        7,5% |
| E — Identidade visual e READMEs |  12% | #20–#23        | — (0/4)          |                                          0% |
| F — Dashboard interativo        |  15% | #24–#28        | #24 (1/5)        |                                          3% |
| G — Automação e publicação      |   8% | #29–#31        | — (0/3)          | 0% (implementada e desativada; ver Wave 04) |
| H — Homologação e release       |   5% | #32–#33        | —                |                                          0% |
| **Total**                       | 100% | 32             | 14/32            |                                  **48,00%** |

Por onda: 1 (A+B, 20%) = 12,5% (62,5% da onda); 2 (C+D, 40%) = 32,5% (81,25% da onda); 3 (E+F, 27%) = 3,0% (11,11% da onda); 4 (G, 8%) = 0%; 5 (H, 5%) = 0%.

> **Reconciliação (F34, 2026-12-03 UTC).** O progresso anterior (66,00%) contava #21, #22 e #25–#28 como fechadas embora tivessem critérios obrigatórios sem comprovação (validação real no GitHub, homologação visual, filtros/KPIs). Elas foram **reabertas** e o progresso foi recalculado sem inflar: 48,00%. As issues #13, #14, #18 e #24 permanecem fechadas (critérios funcionais comprovados; itens de processo retroativos registrados como limitação). Tetos condicionais continuam: Waves 1–3 completas = 87%, 1–4 = 95%.

## Pendências por onda (Waves 01–03)

| Issue | Onda | Estado             | Pendência                                                                                                                                    |
| ----- | ---- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| #3    | 1    | parcial            | Amostra histórica **privada** com dados reais (exige #7)                                                                                     |
| #7    | 1    | parcial, `blocked` | Autorização explícita de coleta/divulgação e secrets (mantenedor)                                                                            |
| #9    | 1    | parcial, `blocked` | Escolha/aprovação da licença (`docs/governance/license-proposal.md`)                                                                         |
| #17   | 2    | parcial            | Validação com amostra histórica real autorizada (exige #7)                                                                                   |
| #19   | 2    | parcial            | Validação com amostra real autorizada contra referência (exige #7)                                                                           |
| #20   | 3    | parcial, `blocked` | Confirmação de cargos, competências e links institucionais (mantenedor)                                                                      |
| #23   | 3    | parcial            | Substituição definitiva dos READMEs na raiz (depende de #20 e Wave 04)                                                                       |
| #21   | 3    | reaberta           | Validação real do banner animado no GitHub; inspeção visual no ambiente real (licenças de ícones e matriz local aprovadas em #101/#115/#120) |
| #22   | 3    | reaberta           | Renderização real e cache do GitHub (exige publicação na `generated`)                                                                        |
| #25   | 3    | reaberta           | Período selecionável (`30d`/`365d`/ano/mês), cobertura e paridade sintética com SVGs implementados (#102, #113); falta ambiente real         |
| #26   | 3    | reaberta           | Totais/médias/destaques, comparação arbitrária e teclado/contraste validados (#104, #113, #115); falta validação com dados reais             |
| #27   | 3    | reaberta           | Histórico mensal/anual, código bruto/ajustado, metodologia e navegação validados (#91, #101, #115); falta validação com dados reais          |
| #28   | 3    | reaberta           | Exportação CSV/JSON v2.1.0, canários e teclado/contraste validados (#102, #113, #115); falta link README → dashboard (URL do Pages)          |

## Bloqueios do mantenedor

1. Autorizar (ou não) coleta e divulgação agregada de fontes privadas e criar os secrets documentados em `docs/security/auth.md` (#7).
2. Escolher a licença (#9).
3. Fornecer amostra histórica privada para reprodução (#3, #17, #19) — opcional enquanto não houver credencial.
4. Confirmar cargos, competências e links institucionais (#20, #23).

## Melhorias transversais obrigatórias (fora do cálculo de pesos)

| Issue | Escopo                                                                             | Estado                                                                                                                             |
| ----- | ---------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| #64   | Organização do monorepo por domínios, testes colocados e documentação categorizada | **fechada** (reconciliada em F34: estrutura, testes colocados, limites, duplicação 0,75% e checklists dos PRs #84–#115 concluídos) |

A #64 é complementar e transversal: não é um EP, não altera os pesos nem o denominador das 32 issues originais e não conta para o progresso.

## Wave 04 — Automação e publicação (implementada, **desativada**)

Pesos inalterados (G = 8%). Nenhuma das issues foi fechada: a ativação real depende do mantenedor e nada foi publicado. Não é contado como progresso.

| Issue | Implementado e testado localmente                                                                                                                                                                                           | Pendente                                                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| #29   | Orquestração com lock de escritor único, checkpoints, orçamento, registro operacional sanitizado, templates de sync/reconcile/backfill (`ops/workflows/`)                                                                   | Ativação do agendamento; medição real de duração/consumo     |
| #30   | Publicador (staging, manifesto, status versionado, commit único, dry-run, CLI `publish:*` desativada por padrão), selo de procedência, bootstrap/âncora, render seletivo (#99), canários e rejeição (#103, #109–#111, #114) | Publicação real da `generated`; validação de cache do GitHub |
| #31   | Verificador de workflows (`check:workflows`), template de deploy do Pages, leitura de dados de origem separada com verificação de manifesto, checagem de bundle/base path, runbook                                          | URL do Pages, CORS/cache reais, ativação                     |

Custo e viabilidade da frequência de 5 minutos: `docs/quality/benchmarks.md` (estimativa; decisão do mantenedor). Procedimento de ativação: `docs/guides/runbook.md`.

## Consolidação técnica das Waves 01–04 (2026-12-04)

F42–F48 corrigidos e F49 **parcial** com gate fail-closed (`atomicCrossKeyFencing: false` / `BYETEVINN_STATE_SERIALIZED=1`) e prova pós-`precommit` (PRs #94–#100, #103, #108–#112, #114, #119, #123); F35/F36 comparação arbitrária, seletor do overview, cobertura futura e exportação `2.3.0` (#113, #118, #122, #130); F41 e Rodada 04.2 de UX, estabilidade de layout, `DateRangePicker`, identidade visual semântica das 26 métricas, `preview/design-review` sintético e visualização local real loopback (#115, #117, #120, #124–#130, #135); política de testes e medição (#105) e gate de duplicação ≤ 3% (#106, ver `docs/quality/testing-and-timing.md` e `docs/quality/duplication.md`). Detalhes e limitações (incluindo janela residual F49 e ausência de leitor de tela real) em `docs/quality/audit-2026-12.md`. Nenhuma issue de execução (EP) foi fechada nesta rodada: os critérios restantes dependem de dados reais, publicação, Pages ou decisões do mantenedor (#64 transversal foi fechada). Pesos e progresso inalterados (**48,00%**, 14/32). Nenhuma ativação de produção; Wave 05 não iniciada.
