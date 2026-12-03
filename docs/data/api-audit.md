# Auditoria de APIs e cobertura (issue #3)

Probes **somente leitura**, executados com a identidade autenticada do mantenedor via `gh`, em 2026-12-03. Esta matriz é sanitizada: sem tokens, sem nomes ou respostas de fontes privadas e sem valores de métricas.

## Capacidades verificadas

| Capacidade                                         | API                                | Resultado                   | Latência (1 chamada) | Observação                                                                                               |
| -------------------------------------------------- | ---------------------------------- | --------------------------- | -------------------- | -------------------------------------------------------------------------------------------------------- |
| Identidade autenticada                             | REST `GET /user`                   | OK                          | ~0,5 s               |                                                                                                          |
| Contribuições oficiais e calendário                | GraphQL `contributionsCollection`  | OK                          | ~1,3 s               | Inclui `restrictedContributionsCount`: contagem anônima, sem detalhes privados.                          |
| Contagem por tipo (commits, PRs, revisões, issues) | GraphQL `contributionsCollection`  | OK (5 campos)               | ~1,3 s               | Janela máxima de 1 ano por consulta: exige particionamento anual.                                        |
| PRs por autoria                                    | REST Search `search/issues`        | OK                          | ~1,8 s               | Search tem limite próprio (30 req/min) e teto de 1000 resultados: exige particionar por janela de datas. |
| Commits por autoria                                | REST Search `search/commits`       | OK                          | ~1,7 s               | Mesmo teto/limite do Search; só repositórios indexados.                                                  |
| Eventos públicos                                   | REST `users/{u}/events`            | OK                          | ~1,4 s               | Janela curta (~90 dias): útil só como sinal incremental, não como histórico.                             |
| Repositórios acessíveis                            | REST `user/repos`                  | OK                          | ~0,8 s               | Paginação por `Link`; lista é privada e nunca publicada.                                                 |
| Arquivos por commit                                | REST `repos/{o}/{r}/commits/{sha}` | OK                          | —                    | Retorna `files`; truncado em 300 arquivos (usar fallback Git para commits maiores).                      |
| ETag / requisições condicionais                    | REST                               | Suportado (`ETag` presente) | —                    | 304 não consome limite primário.                                                                         |

## Orçamento de API (limites observados)

- REST core: 5000/h. GraphQL: 5000 pontos/h. Search: 30/min.
- A meta de 5 min (288 execuções/dia) cabe se cada execução usar poucas chamadas condicionais (ETag) e checkpoints incrementais; o benchmark real fica para #29.

## Pontos de projeto derivados

1. Contribuição oficial (GraphQL) e commits observados (REST/Git) são categorias **sobrepostas**: nunca somar.
2. Autoria ≠ ação: PR criado, PR integrado por terceiro e PR de terceiro integrado pelo mantenedor exigem campos distintos (`author`, `mergedBy`).
3. Cobertura histórica: GraphQL cobre por ano; Search tem teto por consulta; eventos têm janela curta. O backfill deve registrar cobertura por fonte e período.
4. Arquivos truncados (>300) e linguagens exigem fallback via clone raso/Git (#14).

## Pendente (por que #3 segue aberta)

- [ ] Reproduzir amostra histórica conhecida em ambiente privado e explicar diferenças. Exige dados autorizados e um valor de referência fornecido pelo mantenedor.
- [ ] Testar merge actor, fechamento/reabertura e `committer` vs `author` com amostras reais.
- [ ] Probe de fontes de organizações (restrições de token/App): depende de #7 e autorização.
- [ ] Medir latência/erros em volume (p95), não apenas uma chamada.

## Amostra pública verificável (2026-12-03)

Somente repositórios **públicos** (`is:public`), reprodutível por qualquer pessoa com `gh`. Não são métricas oficiais do projeto: apenas validação cruzada entre APIs.

| Consulta                                          |                      REST Search | GraphQL Search | Coincidem |
| ------------------------------------------------- | -------------------------------: | -------------: | --------- |
| PRs criados por `byetevinn` (`type:pr is:public`) | 87 (`incomplete_results: false`) |             87 | sim       |
| …integrados (`is:merged`)                         |                               86 |             86 | sim       |

```
gh api -X GET search/issues -f q='author:byetevinn type:pr is:public' -f per_page=1 -q .total_count
gh api graphql -f query='{search(query:"author:byetevinn type:pr is:public", type: ISSUE, first:1){issueCount}}'
```

Atribuição: em `repos/byetevinn/byetevinn/pulls/45`, `user.login` e `merged_by.login` são ambos `byetevinn` — o modelo emite `pr.created`, `pr.merged.authored` e `pr.merged.by-me` como fatos distintos. Contagens mudam com o tempo; a validação vale na data indicada.

## Estado dos critérios da #3

- [x] Mapear endpoints, paginação e limites (matriz acima)
- [x] Distinguir contribuições anônimas (`restrictedContributionsCount`, apenas número; indisponível sem credencial do alvo)
- [x] Atribuição de autoria/merge actor verificada em amostra pública; `author` x `committer` coberto por testes sintéticos
- [x] Arquivos por commit: `files` truncado em 300 (fallback Git planejado em #14)
- [ ] Reproduzir amostra histórica **privada** conhecida — bloqueado: sem credencial/autorização (#7) e sem valor de referência
- [x] Registrar cobertura, ausência de dados e orçamento de API
- [x] Nenhum token, nome privado ou resposta bruta nesta evidência
- [ ] Fechamento/reabertura de issues e cobertura histórica longa: medir com dados reais quando autorizado

## Endpoints usados pelos coletores (Wave 02)

REST: `/user/repos`, `/repos/{o}/{r}/commits` (+ detalhe por commit para estatísticas), `/repos/{o}/{r}/languages`. GraphQL: `pullRequests` e `issues` por repositório (ordenados por atualização, até 50 por página, revisões e timeline limitadas a 100 itens com lacuna explícita), `contributionsCollection` (≤ 1 ano por consulta). Orçamento: um único `Budget` compartilhado por execução e credencial, contado em chamadas lógicas; o custo GraphQL real é medido à parte na telemetria do cliente. **Nada disso foi exercitado contra a API real** (depende de #7); os testes usam um GitHub falso determinístico.

## Orçamento no transporte (F20)

Um único `Budget` por credencial e execução é aplicado **no transporte** (`budgetedTransport`): nada sai do processo sem reserva, inclusive descoberta de fontes, linguagens, calendário oficial, detalhes de commits e cada retry automático. REST (chamadas) e GraphQL (pontos, com o `rateLimit.cost` real cobrado após a resposta) têm limites independentes; `x-ratelimit-remaining: 0` interrompe tudo. Orçamento esgotado vira execução **parcial** retomável (código `budget-exhausted`), nunca falha silenciosa. Os detalhes de commit são lidos por página (até 30) e os totais de adições **e** remoções são conferidos; estatísticas já armazenadas com a mesma versão de filtros, metodologia e fonte são reutilizadas sem requisição. Linguagens dos repositórios são atualizadas no máximo a cada 6 h (cache no estado privado, independente da sincronização frequente).
