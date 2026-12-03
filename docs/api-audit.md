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
