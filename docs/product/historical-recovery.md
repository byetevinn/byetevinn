# A20 — Recuperação histórica e consolidação

Regras normativas: [RN01–RN09 e RN12](v1-business-rules.md). Issues #243–#247. Operação única e retomável, com evidências privadas; não é um novo coletor concorrente permanente.

## Inventário e congelamento lógico

1. Capturar identidade da conta e created_at pela API; corte de referência 08/12/2026 00:00:00 America/Sao_Paulo (03:00 UTC), inclusivo para incremental, exclusivo para campanha histórica. A data não prova cobertura. Preservar o que já existe antes e depois dela.
2. Obter cópias consistentes da base local e do estado privado remoto com geração/ref, hashes, schema, manifesto e autorização vigente (não expor valores). SQLite: utilizar backup consistente em ambiente isolado, sem copiar arquivo WAL em uso. Originais permanecem intactos.
3. Inventariar eventos por kind, identidade, datas, classe, prova de autoria, estatísticas e versão, checkpoints e lacunas. Relacionar conjuntos exclusivos e interseção, discrepâncias, conflitos, tombstones/revogações e dados irrecuperáveis. Separar estado persistido de candidato e snapshot público; não inferir ausência no banco a partir de ausência na publicação.
4. Diagnóstico detalhado privado e evidência sanitizada: cobertura por período/tipo, razões de elegibilidade/supressão, recursos necessários e baseline. Não publicar inventário que permita identificar fontes privadas.

## Consolidar pelo Store existente

O SQLite atual implementa StateFs sobre documentos internos. Preservar arquitetura transacional, manifestos, journal, gerações e fencing. Não executar INSERT/UNION de contadores ou chaves KV diretamente como migração; usar o mecanismo de persistência validado do projeto.

- Base inicial = cópia do remoto mais recente; importar eventos locais válidos após normalização e validação. Não substituir remoto nem sobrescrever estado/publicação, autorização, selo, locks, checkpoints ou cache com versão local.
- Identidade canônica RN02 e prova privada de origem; correlacionar IDs legados (especialmente issue fechamento por objeto versus evento da timeline). Classificar duplicados, enriquecimentos e conflitos. Regras de precedência determinísticas por campo; revogação/tombstone comprovado não pode ressurgir por importação antiga. Conflito não resolvido não entra duas vezes no agregado.
- Preservar proveniência suficiente para revalidar transferências, visibilidade, acesso e consentimento. Preferir referências opacas estáveis; nomes/metadados estritamente necessários só no ambiente privado autorizado. Não ampliar coleta/divulgação.
- Não copiar marca de completude histórica entre fontes sem prova. Gerar novamente caches e índices derivados. Importação em lotes transacionais com checkpoint, rollback e auditoria privada.
- Provar idempotência: mesmo lote duas vezes = zero novo evento/alteração semântica na segunda; ordenação distinta = mesmo resultado; evento novo = +1; atualização antiga = sem duplicar criação; migração entre partições e revogação corretas. Comparar hash de conteúdo/identidades e valores (não carimbos de execução).

## Preencher lacunas, não repetir o histórico

Prioridade: evidências já existentes, Git local verificável, API autenticada para faltantes. Descobrir fontes acessíveis respeitando escopo, usar IDs e consultas agrupadas quando possível, paginação real; Search é descoberta, não inventário absoluto. Particionar por intervalos adaptativos abaixo do limite de resultados; tratar páginas incompletas, secondary limits, erros e acesso. Complementar commits em branches remotas comprovadas, atribuição por identidade e histórico Git; não contar trabalho nunca enviado. PR/issue lifecycle e ações por mim requerem objeto/timeline; revisões paginadas por ID e data de submissão. Calendário público sem token, consultar anos desde 2021 e conferir todas as datas retornadas; não comparar/somar calendário autenticado legado.

Fila privada de trabalho por coletor/fonte/intervalo, âncora e versão de política imutáveis na campanha, evidência de intervalos completos, gaps distintos e motivo/retry/backoff. Checkpoint registra cursor e progresso comprovado; falha não avança cobertura. Se uma banda tem lacuna persistente, continuar outras sem perder a fila da falha. Retentar especificamente os trechos, não reiniciar tudo; cursor estagnado divide janela ou registra bloqueio real. Campanha esgotada com gaps não é completa. Guardar prova de reclassificação; eventos opacos sem correspondência ficam pendentes/restritos, não elegíveis por suposição.

## Estatísticas e métricas

- Enriquecer por SHA única, primeiro diffs locais de objetos verificados, depois lacunas por API. cf2 consistente, sem misturar cf1, respeitar orçamento/limites; preservar bruto quando verificável, diff incompleto explícito. Fila de enriquecimento independente da reobservação recente.
- Recalcular base agregada integralmente a partir dos eventos canônicos elegíveis (motor existente). Equivalência integral/incremental obrigatória. Corrigir dias ativos, coortes, streaks, médias, linhas, linguagens e recordes em todos os períodos.
- Comparar candidato isolado contra amostras independentes reais do mesmo escopo, período e metodologia, explicar diferenças; não usar números anteriores como meta artificial.
- Pela revisão aprovada em 10/12/2026 ([#250](https://github.com/byetevinn/byetevinn/issues/250)), séries diárias agregadas autorais elegíveis e métricas de produtividade própria são integralmente publicáveis (sem supressão por quantidade mínima, delta pequeno ou sobreposição), mantendo todos os gates de segurança, allowlist, autorização/revogação e proteção de identidade privada.
- **Reclassificação histórica direcionada (F02)**: para eventos históricos persistidos como `third-party`/`unknown` antes da classificação atual, usar `reclassifyPersistedEvents` (`apps/collector/src/pipeline/reclassify-legacy.ts`) exclusivamente em cópia isolada (`VACUUM INTO`), com prova explícita de proveniência (`ProvenanceProbe`) e autorização vigente — nunca inferindo allowlist dos eventos no banco, preservando IDs, datas, tombstones, estatísticas de código e checkpoints, e mantendo `third-party` privados/revogados fail-closed.

## Migração de produção

Gate: integridade da candidata, cobertura verificável, lacunas justificadas, idempotência, testes e CI. Antes do cutover, obter ref/geração remota atual; preservar eventos/alterações desde a captura (incluindo pós-corte); reconciliar em staging com o mesmo algoritmo. Serializar escritor, usar CAS/fencing do estado privado e normal fast-forward, nunca force push; se ref mudou, reler e reconciliar. Backup consistente e restauração ensaiada. Manter autorização original e adicional existentes; não substituir secrets, selo ou baseline de publicação.

Dry-run com o mesmo contrato, autorização e evidência de produção, sem escrita ou publicação. Gate fail-closed. Publicação controlada via fluxo confiável existente: persistir estado, intenção, publicar ApprovedDataset, registrar divulgação. Verificar manifesto e hashes/bytes, snapshot/geração, métricas e status, flags de automação e rollback. Não tratar código de saída parcial como coleta completa. Se risco ou falha material, preservar publicação anterior; se já houve persistência/publicação parcial, aplicar runbook seguro sem apagar dados nem tentar recolher histórico público. Restaurar automação/manual bloqueada ao final.

Encerrar campanha só com as lacunas recuperáveis resolvidas e limitações externas justificadas e aceitas. Operação normal segue [incremental](incremental-sync.md); critérios completos em [aceite](v1-acceptance.md).
