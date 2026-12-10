# Privacidade

> A20 (revisão normativa de 10/12/2026 em [#250](https://github.com/byetevinn/byetevinn/issues/250)): [RN12](../product/v1-business-rules.md) prevalece sobre as restrições históricas abaixo. A produtividade própria comprovada e autorizada (contagens, linhas, dias ativos, streaks, médias, recordes, comparações e linguagens do catálogo V1, inclusive por dia e intervalos personalizados) é integralmente publicável **sem** supressão por quantidade mínima (`minCount`), divulgação adiada (`holdSmallChanges`) ou sobreposição de janelas. Gates `ApprovedDataset`, allowlist, autorização/revogação, HMAC/âncora, anti-replay, fencing e proteção estrita contra exposição de identidade de projetos privados e eventos brutos permanecem obrigatórios e fail-closed.

O repositório é público; privacidade por padrão. Permissão técnica de leitura **não** implica autorização de divulgação.

## Contrato público (`packages/contracts`)

- Catálogo **fechado** de métricas (`METRICS`) com tipo por métrica (contagem, com sinal, decimal, percentual, duração). Métrica fora do catálogo é rejeitada; adicionar uma é uma mudança de contrato revisada.
- Status, valor e supressão formam uma união discriminada: `observed`, `zero`, `partial`, `incomplete`, `unavailable`, `future`, `suppressed`. Indisponível e suprimido nunca equivalem a zero; período futuro exige status futuro.
- Períodos: dia, mês, ano, móveis (30/365), personalizado e histórico, com datas reais validadas.
- Recordes com data, cobertura por fonte, estado de sincronização e linguagens (lista fechada).
- `schemaVersion` semver; consumidores rejeitam outra versão maior.

## Gate (`packages/privacy`)

`publishDataset` é a **única** rota para um `ApprovedDataset` (tipo marcado): autorização → varredura de conteúdo sensível → validação estrita → **supressão obrigatória** → revalidação e nova varredura. A API do pacote não exporta a supressão isolada, então ela não pode ser contornada. Publicadores futuros (JSON, CSV, SVG, Pages) devem aceitar somente `ApprovedDataset`; essa integração **não** está implementada ainda (#19, #22, #30).

### Erros e logs

Erros carregam apenas **código** e **caminho sanitizado** (chaves fora do contrato viram `*`); nunca chaves arbitrárias, valores rejeitados, mensagens do Zod ou respostas de APIs.

### Política de supressão

Política conservadora e documentada; **não** há garantia formal de privacidade diferencial.

1. Contagens não nulas abaixo de `minCount` (padrão 5; mínimo configurável 2) são suprimidas; zero real permanece.
2. Relações aritméticas do catálogo (`ARITHMETIC`, versionado): `linesModified = added + removed`, `netGrowth = added − removed`, `excludedVolume = rawVolume − adjustedVolume`. Suprimir um membro suprime todos.
3. Derivados (`DERIVATIONS`: médias, taxa de integração, mediana): ocultos com qualquer fonte oculta, e também quando uma fonte (denominador/tamanho da amostra) não é publicada.
4. Sobreposição de períodos: toda célula publicada que se sobreponha a uma célula oculta (dia→mês→ano, janelas móveis de 30/365 dias, períodos personalizados, histórico) e não esteja estritamente dentro dela é ocultada.
5. Recordes: ocultos quando o valor é pequeno, quando o período aponta para célula oculta (ou de métrica relacionada), ou quando foram ocultos no snapshot anterior; recordes de métricas relacionadas (mesma janela e granularidade) são ocultos juntos.
6. Linguagens: participações abaixo de `minLanguagePercent` (padrão 1%) são descartadas e as demais arredondadas para baixo (percentual inteiro).
7. Estado anterior obrigatório: `previous` deve ser o snapshot publicado anterior (validado; não pode ser mais novo que o atual) ou `'first-publication'` explícito. Ausente → `PREVIOUS_STATE_MISSING`; inválido → `PREVIOUS_STATE_INVALID`; inconsistente → `PREVIOUS_STATE_INCONSISTENT`.
8. Divulgação adiada: se um valor ou recorde mudou menos que `minCount` desde o snapshot anterior, o valor anterior é republicado (membros de uma relação e derivados andam juntos). Persistência de ocultação vale apenas para períodos fechados; períodos abertos são reavaliados a cada snapshot.
9. Se as regras produzirem um dataset incoerente, a validação de contrato rejeita e a publicação é **bloqueada** (fail-closed).

### Limitações conhecidas

- A varredura de strings é defesa em profundidade; a barreira principal é o catálogo fechado.
- Linguagens: somente arredondamento e limiar; sem proteção contra inferência entre snapshots.
- O gate é validado para o núcleo; a integração dos publicadores (JSON, CSV, SVG, Pages) e os testes de privacidade ponta a ponta continuam obrigatórios em #19, #22, #28 e #30.

## Autorizações

| Item                                                 | Estado                                                                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Coleta de fontes públicas e atividade própria        | **autorizada** pelo mantenedor (05/12/2026) — escopo `collect[]` com credencial read-only                    |
| Coleta de fontes privadas especificamente permitidas | **autorizada pelo titular** (05/12/2026), sujeita às políticas de terceiros/organizações                     |
| Divulgação pública agregada (públicas + privadas)    | **autorizada** pelo mantenedor (05/12/2026) sem revelar identidades/projetos privados; ativação na Wave 04   |
| Granularidade diária privada (agregada)              | **autorizada** pela revisão de 10/12/2026 para produtividade própria elegível, sem eventos brutos/identidade |
| Calendário oficial (`officialAggregate`)             | **`withheld`** na publicação se origem mista não verificável; uso local separado                             |

### Registro de consentimento, modelo de ameaças e fronteira de artefatos (05/12/2026)

- **Consentimento explícito**: o mantenedor autorizou em 05/12/2026 (`#7`) a coleta local/recorrente de sua própria atividade e a divulgação pública exclusivamente de contagens/agregados de fontes públicas e privadas especificamente permitidas em `disclose[]` e `baselines`, sem revelar quais projetos privados existem ou em quais trabalha. A autorização do titular **não** substitui políticas de terceiros ou organizações.
- **Isolamento absoluto do estado privado**: `state.sqlite`, sidecars (`-wal`, `-shm`), `backups/`, `authorization.json`, chaves e logs brutos nunca entram em Git público (inclusive refs/histórico), Actions logs/artifacts/cache, bundle/source maps, CSV/JSON/SVG/Pages ou banco público. Todo artefato público é construído **do zero** exclusivamente via catálogo fechado e gate (`publishDataset`), jamais por cópia ou sanitização ad-hoc do banco interno.
- **Modelo de ameaças e inferência**: o gate considera risco de inferência por diferença entre fontes públicas/privadas/totais, sobreposição de períodos, comparação entre snapshots e categorias raras (aplicando `minCount`, arredondamento de linguagens, supressão cruzada de relações/derivados e proibição de granularidade diária privada). Não se alega anonimato absoluto; na dúvida ou risco de identificação, a publicação falha fechado.

## Snapshots, invalidação e limites

- **Primeira publicação legítima x perda de estado**: o pipeline grava snapshot aprovado, hashes e um marcador (`published/init.json`) **no mesmo commit journalado**. Só é "primeira publicação" quando nenhum dos três existe; snapshot ausente com marcador/hashes presentes é `previous-state-lost`; snapshot ilegível `previous-state-invalid`; hashes que não correspondem ao conteúdo, ou marcador ausente, `previous-state-inconsistent`. Em todos os casos a publicação é bloqueada, o estado é preservado e só o código sanitizado é reportado (`publication-blocked:state:<código>`; recusas do gate usam `publication-blocked:privacy:<CÓDIGO>`).
- **Invalidação**: se a autorização ou a metodologia mudam, o snapshot anterior vira `invalidated` para o gate: não segura valores (divulgação adiada) nem é republicado. Não é tratado como ausente.
- **Transições de status**: observed, partial, incomplete (limite inferior) e zero formam uma família numérica; variações menores que `minCount` entre snapshots são seguradas mesmo com mudança de status, inclusive em recordes, relações, derivados e linguagens (variação < 2 pontos).
- **Limite**: conteúdo já divulgado publicamente (histórico Git, caches, cópias) **não pode ser recolhido** por esta ferramenta; a invalidação só impede novas publicações. Não se alega privacidade diferencial formal.

## Procedência, continuidade e agregado oficial (F38–F40)

- Um dataset só é "aprovado" enquanto seu conteúdo coincide com o digest registrado no gate; persistido, só volta a ser aprovado com selo HMAC verificado por chave da fronteira confiável (ADR 0007). Hash informado pelo chamador não autoriza nada.
- A primeira publicação exige bootstrap explícito e uma âncora privada detecta perda/_rollback_ do estado publicado.
- O calendário oficial agrega fontes cuja origem a API não delimita: só é divulgado com `officialAggregate: "acknowledged"` no `authorization.json`; por padrão fica retido. Commits são atribuídos localmente (autor, aliases, `Co-authored-by`); não há filtro remoto de autor.
