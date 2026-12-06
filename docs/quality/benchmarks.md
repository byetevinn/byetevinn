# Benchmark de persistência: JSON particionado x SQLite

Dados **100% sintéticos** e determinísticos (`scripts/bench/synthetic.ts`, semente fixa), 8 anos de eventos. Reproduzir: `pnpm exec tsx scripts/bench/run.ts 10000 100000 500000` (Node 24.18, WSL2 Ubuntu; valores indicativos, dependem da máquina).

- **A — JSON**: um arquivo por mês, escrita atômica (tmp + rename), upsert idempotente por `id`.
- **B — SQLite** (`node:sqlite`, sem dependência): WAL, PK em `id`, upsert condicionado a `updated_at`.

| Eventos | Escrita em lote JSON | SQLite | +1000 incremental JSON | SQLite | Tamanho JSON |  SQLite |
| ------: | -------------------: | -----: | ---------------------: | -----: | -----------: | ------: |
|  10 mil |                36 ms |  24 ms |                   7 ms |   4 ms |       1,7 MB |  1,6 MB |
| 100 mil |               394 ms | 461 ms |                  35 ms |  10 ms |      15,6 MB | 16,1 MB |
| 500 mil |                3,9 s |  2,8 s |                  93 ms |  12 ms |      77,7 MB | 79,9 MB |

Consulta de um mês: ≤ 5 ms (JSON, só a partição) e < 1 ms (SQLite, com índice). Idempotência (reaplicar o mesmo lote): confirmada nos dois. Corrupção induzida: detectada nos dois (JSON: erro de parse **apenas na partição afetada**; SQLite: erro ao abrir/`integrity_check`).

## Leitura dos resultados

O volume esperado (um perfil individual) fica na ordem de 10⁴–10⁵ eventos/ano; ambos aguentam com folga muito acima disso e a execução incremental de 5 min mexe em poucos eventos. Diferença de desempenho não decide; **manutenção e recuperação** decidem (ADR 0003).

## Limitações

Medição única por tamanho, sem isolamento de cache de disco; não mede memória nem concorrência de escritores; `total()` do JSON lê todas as partições (não usado no caminho incremental).

# Benchmark do motor completo (persistência + agregação + dataset + gate)

Reproduzir: `pnpm exec tsx scripts/bench/pipeline.ts 3 10000 100000 500000`. Dados **100% sintéticos** (gerador determinístico do coletor simulado), 8 anos de histórico, disco local em WSL2 (Node 24.18; o fsync por arquivo pesa), **3 amostras por tamanho, mediana**, ms salvo indicação. Mede apenas processamento **local**: nenhuma latência ou limite real da API.

| Eventos | Persistir (carga inicial) | Carregar tudo | Agregação integral | +100 eventos (persistir) | Agregação incremental | Gerar dataset |  Gate | Partições alteradas/total |   Disco | RSS (Δ) |
| ------: | ------------------------: | ------------: | -----------------: | -----------------------: | --------------------: | ------------: | ----: | ------------------------: | ------: | ------: |
|  10 mil |                   1007 ms |         76 ms |              16 ms |                    26 ms |                1,4 ms |        280 ms | 56 ms |                     1/132 |  1,8 MB |   75 MB |
| 100 mil |                   9820 ms |        639 ms |             113 ms |                    34 ms |                5,5 ms |        306 ms | 44 ms |                    1/1315 | 17,9 MB |   74 MB |
| 500 mil |                    48,1 s |        3,25 s |             649 ms |                    47 ms |                 59 ms |        946 ms | 52 ms |                    1/6572 | 89,8 MB |  147 MB |

## Leitura

- O caminho de **sincronização incremental** (persistir um lote pequeno, agregar só os dias afetados, gerar dataset, gate) custa < 2 s localmente mesmo com 500 mil eventos; só uma partição mensal é reescrita. A carga inicial cresce linearmente (um fsync por partição) e é feita uma vez (backfill).
- O custo dominante do dataset é a geração (recordes e 25 métricas por período), não o gate.
- Uma sincronização de 5 minutos precisa de ~3 requisições por fonte (commits, PRs/revisões, issues) mais 1 por commit novo; com 20 fontes, ~17 mil requisições/dia, abaixo do limite REST autenticado (120 mil/dia) **como projeção**. Latência real, limites secundários e custo GraphQL **não foram medidos**.

## Limitações

Não prova a frequência de 5 minutos em produção (sem API real, sem GitHub Actions, sem concorrência de escritores real); amostras em máquina única e cache de disco quente; a carga inicial de 500 mil eventos é um limite superior irreal para um perfil individual. O cache de dias (`indexes/day-state.json`) acompanha o número de dias, não de eventos.

# Custo da execução a cada 5 minutos (estimativa, não medição)

Fontes consultadas em 2026-12-03 (verificar antes de decidir; valores mudam): [Preço dos runners do Actions](https://docs.github.com/en/billing/reference/actions-runner-pricing), [Cobrança do Actions](https://docs.github.com/billing/managing-billing-for-github-actions/about-billing-for-github-actions), [Anúncio de preços 2026](https://github.blog/changelog/2025-12-16-coming-soon-simpler-pricing-and-a-better-experience-for-github-actions/). Premissas: runner Linux 2 núcleos hospedado a **US$ 0,006/min**; cobrança por job **arredondada para cima ao minuto** em repositórios privados (confirmada apenas por documentação antiga e discussão da comunidade); cota gratuita do plano Free de ~2.000 min/mês (≈ US$ 12). Runners padrão são **gratuitos em repositórios públicos**. A cobrança extra de runners _self-hosted_ anunciada para 2026 foi adiada: não presuma execução privada ilimitada e gratuita.

Execuções nominais: 288/dia ≈ **8.640/mês** (30 dias). Duração por execução (checkout + `pnpm install` com cache + build + coleta + persistência + publicação) **não foi medida em produção**; a computação local do motor é < 2 s (tabela acima), o resto é _bootstrap_ do runner. Cenários:

| Minutos cobrados por execução | Minutos/mês | Custo bruto/mês | Após ~2.000 min gratuitos |
| ----------------------------: | ----------: | --------------: | ------------------------: |
|                     1 (ótimo) |       8.640 |       US$ 51,84 |                 US$ 39,84 |
|                             2 |      17.280 |      US$ 103,68 |                 US$ 91,68 |
|                             3 |      25.920 |      US$ 155,52 |                US$ 143,52 |

Repositório **público** (workflow e `generated` públicos, estado em repositório privado acessado por token): US$ 0 em minutos de runner padrão, mas **logs públicos** (só registrar dados sanitizados) e agendamentos de repositórios públicos podem ser desativados por inatividade (verificar a regra vigente).

## Leitura e alternativas (a decisão é do mantenedor)

- Com 5 min nominais, o custo em repositório privado hospedado é provavelmente **inviável sem orçamento**; em repositório público é **viável em custo**, sujeito a atrasos, descartes de execuções agendadas e à necessidade de logs 100 % sanitizados.
- Alternativas documentadas: (a) executar o workflow no repositório público com estado privado; (b) frequência de 15 ou 30 min (2.880 ou 1.440 execuções/mês); (c) `workflow_dispatch`/execução local para atualizações sob demanda; (d) _runner_ próprio (custos e manutenção do mantenedor).
- A frequência-alvo aprovada **não** foi alterada e a automação **não** foi ativada.
- Latência real da API, limites secundários e duração do runner só serão conhecidos após a ativação autorizada.

# Evidências de homologação visual (local, sintéticas)

`PREVIEW_SCREENSHOT_DIR=.evidence/screenshots pnpm --filter @byetevinn/dashboard test:e2e` (com `VITE_PREVIEW_FIXTURE=true pnpm --filter @byetevinn/dashboard build` antes) executa os smoke tests em todas as áreas, EN/PT-BR, claro/escuro e 5 larguras (360–1440 px: sem overflow horizontal) e grava screenshots de 390 px em `.evidence/` (ignorado pelo Git). **Todas as imagens usam dados sintéticos** (o aviso de prévia aparece nelas): não são evidência de métricas reais e nada disso vai ao perfil nem à branch `generated`. Não cobre contraste automatizado nem leitores de tela.

# Ciclo de publicação simulado (medido em 2026-12-04)

Reproduzir: `pnpm exec tsx scripts/bench/publication.ts 7` e `pnpm exec tsx scripts/bench/cycle.ts 5`. Ambiente: Node 24.18, WSL2 (16 núcleos), disco local com `fsync`; dados **sintéticos**; API **simulada** (latência zero: mede só o processamento local, nunca o GitHub real); Git local temporário (remoto bare em disco). Mediana das amostras.

| Etapa (bundle de 24 SVGs + dataset + status + manifesto, 86 KB)                               |         Mediana |
| --------------------------------------------------------------------------------------------- | --------------: |
| Bundle completo                                                                               |           33 ms |
| Bundle com status-only (render seletivo: 12 renderizados, 12 reaproveitados)                  |           34 ms |
| Bundle sem mudança (24 reaproveitados)                                                        |           26 ms |
| Git: primeira publicação (27 arquivos)                                                        |          144 ms |
| Git: status-only (poucos arquivos)                                                            |          125 ms |
| Git: no-op (sem commit)                                                                       |           32 ms |
| Ciclo CLI: sync completo de 200 commits (502 requisições simuladas, persistência com `fsync`) |          11,0 s |
| Ciclo CLI: repetição na mesma janela (sobreposição de 24 h)                                   |          13,6 s |
| Publicador (intenção, push, verificação, registro): completo / no-op                          | 440 ms / 238 ms |

Leituras honestas:

- O render seletivo **não reduz o tempo** de forma mensurável (os SVGs são baratos; a validação domina); seu ganho é **menos arquivos reescritos/commitados** (status-only não toca `monthly` nem banners), comprovado por teste.
- O custo do ciclo simulado é dominado por persistência durável (checkpoint por página, `fsync`), não pela API simulada nem pelo gate. A checagem de posse do lock (fencing) custava ~30 % nesse cenário quando renovava a cada escrita (14,3 s); passou a ler o lock a cada escrita e só reescrevê-lo a cada 1/3 da concessão (10,9 s). Latência real da API e do runner **continuam desconhecidas**.
- Tamanho do bundle do dashboard (preview): `index` 398 KB (118 KB gzip), `charts` 412 KB (112 KB gzip), `i18n` 55 KB (17 KB), CSS 13 KB (3,5 KB); total `dist` ≈ 884 KB.

# Ciclo SQLite transacional e arquitetura detector 5 min (medido em 2026-12-05)

Reproduzir: `pnpm exec tsx scripts/bench/sqlite-cycle.ts` (Node 24.18.0, WSL2, dados sintéticos).

| Etapa                                                  |  Medição |
| ------------------------------------------------------ | -------: |
| Carga inicial sintética (`openStateFs` + pipeline)     | 366,6 ms |
| No-op incremental (`sync` na mesma janela)             | 225,3 ms |
| Escrita com lock F49 (`withStateLock` + `writeAtomic`) |  25,7 ms |
| `close()` com `PRAGMA wal_checkpoint(TRUNCATE)`        |  10,7 ms |
| Backup consistente (`VACUUM INTO`)                     |  15,3 ms |
| Restauração e `PRAGMA integrity_check`                 |   0,9 ms |

## Comparativo `ubuntu-slim` vs `ubuntu-latest` e franquia GitHub Free

- **`ubuntu-slim`** (runner leve em contêiner, 1 vCPU): adequado ao detector público de 5 min (`ops/workflows/detect-public.yml`, `GET /users/<login>/events/public` + `If-None-Match`), pois reduz o custo de startup e não executa build pesado nem Playwright.
- **`ubuntu-latest`** (2 vCPU, 7 GB RAM): adequado ao pipeline completo (`collect-publish.yml`, build TypeScript + SQLite + render SVG + push) e ao `deploy-pages.yml` (`pnpm check` + Vite build).
- **Franquia e mitigação de custo**:
  - No repositório **público**, runners padrão (`ubuntu-slim` e `ubuntu-latest`) têm **0 custo de minutos**; o detector de 5 min (`288` runs/dia) não consome a franquia privada.
  - No repositório **privado**, o plano Free oferece **US$ 12,00/mês** em compute (`1.500 min/mês` no `ubuntu-latest` a `US$ 0,008/min`, com orçamento adicional `US$ 0` / bloqueio ativo) e arredondamento para cima por minuto inteiro por job. Medições reais em produção (06/12/2026) mostraram `62s–83s` por execução (`2 min` faturados/job; `27–60` requisições). Em um mês de 31 dias, com cron complementar privado de `6h` (`23 */6 * * *` = `124` jobs), reconciliação diária (`17 3 * * *` = `31` jobs) e teto diário conservador de `12 dispatches/dia` no detector público (`MAX_DISPATCHES_PER_DAY = 12`, `372` jobs, preservando `pendingDispatch` para coalescência sem perda de sinais), a projeção de pior caso nominal é `(372 + 124 + 31) × 2 = 527 × 2 = 1.054 min/mês` (`US$ 8,432` sob hipótese `US$ 0,008/min`), deixando `446 min` (`US$ 3,568`) de margem para retries e outros jobs (não constitui teto financeiro absoluto, pois `actions/cache` no detector público é melhor esforço sujeito a eviction/cache miss).
  - **Isolamento de privacidade**: o detector público consulta apenas eventos públicos sem credenciais privadas; portanto, disparar `repository_dispatch` em mudança pública não vaza existência nem timing de atividade privada. Atividade privada autorizada (`local-only` ou fontes privadas permitidas) é reconciliada exclusivamente no ambiente privado.
