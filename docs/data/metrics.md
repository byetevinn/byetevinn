# Metodologia de métricas

> A20 (revisão normativa de 10/12/2026 em [#250](https://github.com/byetevinn/byetevinn/issues/250)): [regras de negócio aprovadas](../product/v1-business-rules.md) (RN01–RN09, RN12) são o alvo normativo da v1.0.0. As descrições históricas abaixo (por exemplo cf1, 25 meses, ausência de séries diárias privadas e limitações de supressão por quantidade) são registros históricos e não substituem as regras aprovadas vigentes.

Fonte única: `packages/contracts` (catálogo fechado, schema versionado `2.x`). Este documento descreve apenas o que está implementado; cálculos de agregação, indicadores e recordes são documentados aqui à medida que a Wave 02 os integra.

## Estados de um valor

`observed`, `zero` (zero **observado**), `partial` (período aberto), `incomplete` (cobertura incompleta; limite inferior ou nada), `unavailable` (nunca vira zero), `future` e `suppressed` (ocultado pela política de privacidade). Estado do período (`complete`/`partial`/`future`) é derivado da data de geração em `America/Sao_Paulo` (UTC−03:00 fixo desde 2019) e validado pelo contrato.

## Relações aritméticas (`ARITHMETIC`, versão 1)

| Resultado        | Relação                      |
| ---------------- | ---------------------------- |
| `linesModified`  | `linesAdded + linesRemoved`  |
| `netGrowth`      | `linesAdded − linesRemoved`  |
| `excludedVolume` | `rawVolume − adjustedVolume` |
| (ordem)          | `adjustedVolume ≤ rawVolume` |

Só valores totalmente observados (`observed`/`zero`) são comparados; valores parciais, incompletos ou suprimidos nunca são forçados a igualdade. Filhos somam ao pai (dia→mês→ano, métricas aditivas) apenas quando todos os filhos existem e são exatos.

## Recordes

Cada recorde separa **janela** (`year` ou `history`), **granularidade** (`day`, `month`, `year`, `streak`), **períodos** de ocorrência, **valor**, **cobertura** (`from`, `to`, `complete`) e **empates**. Política de desempate determinística: todos os períodos empatados são recordistas, listados em ordem crescente e truncados nos 10 mais antigos; `tieCount` informa o total. Cobertura incompleta nunca gera `observed` (usa `incomplete`), então um recorde nunca é apresentado como "de toda a carreira" sem cobertura. Valores seguem a natureza da métrica (crescimento líquido pode ser negativo). Métricas recordáveis: 17 (ver `RECORDABLE`).

## Limitações

Métricas de código não medem qualidade, produtividade humana nem esforço individual. Linhas de código não são medida de qualidade.

## Cálculo (implementado em `packages/metrics`)

- **Dia**: dia civil na zona IANA real `America/Sao_Paulo` (horário de verão histórico incluído; um dia pode ter 23 ou 25 horas nos dias de transição). Os timestamps originais permanecem em UTC. O calendário oficial do GitHub usa a data fornecida pela API, sem reinterpretar como UTC. Mês/ano vão do primeiro ao último dia; o dia corrente é aberto (`partial`); períodos futuros não têm dados.
- **Períodos**: histórico (coletado), anos, últimos 25 meses, janelas de 30 e 365 dias; personalizados via contrato. Dias não são publicados por padrão (inferência por diferença).
- **Status**: cobertura desconhecida → `unavailable`; cobertura parcial ou diff ausente → `incomplete` (limite inferior); período aberto → `partial`; zero só quando observado com cobertura completa.
- **Agregação incremental**: o balde diário é a unidade; ao mudar um evento só os dias afetados são reconstruídos e o resultado é igual ao integral (testado: lotes, fora de ordem, atrasados, corrigidos, removidos).
- **Código**: escopo padrão **ajustado** (`linesAdded/Removed/Modified`, `netGrowth`); `rawVolume`, `adjustedVolume` e `excludedVolume = raw − adjusted`. Filtros `cf1` (lockfiles, snapshots, metadados Drizzle/migrations, builds, minificados, vendor, gerados); inclusão vence exclusão; migrations SQL escritas à mão permanecem. Merges (mais de um pai) não contam, evitando dupla contagem; commits e PRs nunca são somados para as mesmas linhas (só commits). Diff truncado ou sem estatística → `incomplete`.
- **Atividade**: dia ativo = qualquer commit, PR criado/integrado, issue criada/fechada pelo autor, revisão ou contribuição oficial > 0; fechamentos/merges feitos por mim sobre terceiros não ativam o dia. Sequência atual: o dia aberto sem atividade não a interrompe. Dias sem cobertura não são inativos.
- **Taxa de integração**: coorte = PRs criados no período (denominador); numerador = os da coorte já integrados; amostra mínima 5; sem divisão por zero (`unavailable`); período aberto → `partial`. Mediana de ciclo: mediana (criação→merge) dos PRs integrados no período.
- **Issues**: a métrica conta **eventos de fechamento** (uma issue fechada, reaberta e fechada de novo conta duas vezes); o ator vem da timeline (`closedAt` não é usado; autoria não substitui ação).
- **Categorias sobrepostas** (oficial, commits observados, PRs, issues, revisões) nunca são somadas.
- **Linguagens**: distribuição de **repositórios em bytes** (não é proficiência pessoal). Linguagens das alterações observadas: não implementado.
- **Recordes**: recalculados do estado atual a cada execução; só períodos fechados dentro da cobertura; valores não positivos não geram recorde (exceto `netGrowth`).

Não implementado: tempo mediano de resolução de issues e comparação com o período anterior (sem métrica no catálogo fechado).

## Contrato 3.0.0 (sincronização, granularidade, linguagens)

- **Carimbos de sincronização** (cada um com semântica própria; nunca reaproveitados): `lastAttemptAt` (última tentativa, qualquer resultado), `lastPartialSyncAt` (última tentativa que terminou só parcialmente), `lastFullSyncAt` (última em que **todos** os coletores terminaram sem lacunas), `lastChangeAt` (última mudança efetiva de conteúdo), `lastFullReconcileAt` (última reconciliação que concluiu todo o escopo). `state` descreve a última tentativa: `ok`, `partial`, `failed`; `stale`/`never` são definidos pelo produtor. Um coletor concluído não torna a sincronização "bem-sucedida"; só execuções `sync` atualizam esses carimbos (a reconciliação completa atualiza o seu).
- **Granularidade**: `granularity.{day,month,year}` ∈ `available | unavailable | suppressed | not-authorized`. Células diárias só existem quando `day` é `available`; caso contrário não há dia algum (nunca zero). `dataScope` distingue `public-sources`, `private-aggregates`, `mixed` e `synthetic`.
- **Cobertura**: `limits` registra restrições que persistem mesmo com cobertura `complete` (`default-branch-only`, `official-scope-unverified`).
- **Linguagens**: cada entrada tem `basis`: `repository-bytes` (bytes presentes nos repositórios) ou `observed-changes` (participação das alterações autorais); unidades diferentes, nunca somadas ou comparadas.
- **Métricas novas**: `medianIssueResolutionSeconds` (mediana criação→fechamento das issues autorais fechadas no período).

### Linguagens das alterações (`observed-changes`)

Participação das linhas alteradas **ajustadas** (adições + remoções, após filtros) por linguagem do arquivo, no histórico coletado. Linguagem por nome exato e extensão (tabela determinística em `languages-map.ts`; extensões ambíguas ficam sem classificação, nunca adivinhadas). O denominador inclui arquivos sem linguagem e linguagens fora do catálogo publicável. Não é publicada enquanto algum commit não tiver estatísticas. Unidade (linhas) diferente de `repository-bytes`; nunca somadas nem comparadas; não indicam proficiência.

## Comparações, granularidade diária e revisões

- **Comparações** (`comparePeriods`): só células aprovadas, `observed`/`zero`, de períodos **completos** e com a **mesma duração** em dias (31 x 30 dias não são comparáveis; mês corrente parcial nunca é comparado). Informa o motivo quando incomparável (`partial-period`, `different-duration`, `not-observed`, `missing-period`, `future-period`). A razão só existe se o valor anterior for > 0 (sem divisão por zero). População: a mesma métrica e definição nos dois períodos; coorte da taxa de integração, numerador e denominador como em "Cálculo".
- **Faixas personalizadas** (`sumDays`): soma de células **diárias** publicadas, apenas se todos os dias do intervalo existirem e forem observados; qualquer dia ausente/suprimido/indisponível torna a faixa indisponível. O filtro nunca reconstrói células ocultas por diferença e nunca trata dia desconhecido como zero.
- **Granularidade diária**: pela revisão normativa de 10/12/2026, séries diárias agregadas autorais elegíveis são publicáveis quando habilitadas (`dailyGranularity`) e autorizadas, sem bloqueio por origem privada autorizada ou supressão por quantidade mínima; fontes não autorizadas e identidade de projetos privados continuam bloqueadas (fail-closed). O calendário oficial permanece métrica independente.
- **Transição `3.0.0` → `3.1.0`**: `SCHEMA_MAJOR = 3` mantém compatibilidade de leitura do app `3.1.0` com snapshots `3.0.0` da v0.9.0 (campo opcional `cohortMerged`), mas o schema `3.0.0` strict da v0.9.0 rejeita `cohortMerged`; portanto, o software `v1.0.0-rc.1` deve ser implantado antes de publicar datasets `3.1.0`.
- **Revisões**: `PENDING` nunca foi submetida e não conta; `DISMISSED` foi submetida e **conta** (a métrica mede revisões realizadas). Revisões e timelines são paginadas por follow-up; contagem que não fecha vira lacuna. Reaberturas de PR feitas por mim geram `pr.reopened.by-me` (armazenadas, sem métrica pública).
- **Permissões**: o inventário registra a permissão efetiva (`admin`/`write`/`read`/`none`/`unknown`); acesso técnico só habilita a coleta, nunca a divulgação. Permissão desconhecida só é aceita em repositórios públicos.
