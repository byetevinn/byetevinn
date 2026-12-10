# V1 — Critérios de aceite e release

Checklist normativo da A20, complementa #32 e #33. [Regras de negócio](v1-business-rules.md) e [plano](a20-execution-plan.md). Nenhum checkbox é evidência por si só. A formalização não representa aceite de implementação, produção ou release.

## Dados e integridade (#243–#245)

- [ ] Conta e data de criação comprovadas; snapshots local/remoto consistentes, inventário comparativo e matriz privada de cobertura.
- [ ] Base consolidada por evento canônico: exclusivo, compartilhado, enriquecido, conflitante, restrito e pendente contabilizados; autoria e proveniência revalidadas.
- [ ] Importação e sincronização repetidas sem duplicar; mesmo conjunto gera mesmo conteúdo lógico; atualização/revogação e eventos atrasados corretos; sem exclusão por mera ausência Search.
- [ ] Histórico desde a criação investigado; todos os intervalos recuperáveis processados, gaps recuperáveis resolvidos, exceções externas irrecuperáveis individualmente justificadas para aceite.
- [ ] Integridade/manifesto, backup/restore, testes de falha/retomada, checkpoint consistente; estado e dados recentes preservados.

## Indicadores (#246–#247)

- [ ] Contagens de commits, PRs criados/integrados/fechados, issues e revisões conferidas por amostras reais independentes, mesmo escopo e período; ações por mim distintas da autoria.
- [ ] Calendário oficial público direto, histórico verificável e sem soma com atividade autoral; dias ativos, streaks e médias coerentes com RN04.
- [ ] Estatísticas cf2 verificáveis, bruto/ajustado/excluído, linhas adicionadas/removidas/modificadas/saldo, linguagens, coortes, medianas, recordes; lacunas explícitas, sem zeros falsos.
- [ ] Janelas móveis 7/30/90/365, todos os meses/anos históricos elegíveis e histórico completo do escopo verificável; intervalos suportados e estados correto/partial/incomplete/unavailable/suppressed/future.
- [ ] Equivalência agregação integral/incremental, invariantes e baseline de divulgação; supressões justificadas por política e evidência, sem contornar proteção ou inventar valores.

## Operação e publicação (#248–#249)

- [ ] Campanha histórica distinta do sync normal; checkpoints individuais, 48h overlap, reconciliação diária 7d, fila antiga e linguagens 6h. Não recoletar histórico completo a cada execução.
- [ ] Verificação autenticada alvo 5 min melhor esforço, independente de atividade pública; medir intervalos reais, consumo, latência e recuperação. Prova de fallback, interrupção e catch-up; sem novas despesas/permissões.
- [ ] Escritor único entre WSL/Actions e CAS/lease/geração; backup, dry-run sem escrita, publicação real, validação da persistência/intent/divulgação e rollback seguro.
- [ ] Autorização vigente, segredo original preservado, nenhum identificador privado em logs/artefatos/refs públicas; HMAC, anti-replay, revogação e projeção fail-closed.
- [ ] Hashes e manifesto completos, SHA implantado, snapshot real correto, automação ativa e publicação manual bloqueada. Exit code parcial não equivale a coleta completa; limites residuais documentados.

## Produto (#250)

- [ ] Pages e quatro READMEs (EN/PT-BR) com conteúdo/links/SVGs válidos e snapshot compatível; sem fixtures no público.
- [ ] Seis áreas, desktop/mobile, temas claro/escuro/sistema, idioma/persistência, acessibilidade/teclado, movimento reduzido, ícones/seletores/tooltip e navegação.
- [ ] Presets 7/30/90/365, mês/ano/histórico, intervalos realmente suportados, seleção individual/múltipla, gráficos linha/barra, comparação e agrupamento/separação, URL/export e estados de cobertura; permitir séries diárias agregadas autorais elegíveis (revisão 10/12/2026), sem eventos brutos, identidade privada ou segregação público/privado.
- [ ] Comparar números renderizados ao mesmo ApprovedDataset; logs/console/rede/links sem falhas materiais; evidência visual real e regressões bloqueantes corrigidas.
- [ ] pnpm check, CI obrigatória no SHA correto, testes de segurança e privacidade, manifesto/hash/bytes; PRs integrados, main limpa.

## Governança e lançamento (#251, #32, #33, #1)

- [ ] Aceitar cada subtarefa A20 por critérios comprovados, registrar evidência sanitizada e PRs; manter limitações e pendências visíveis.
- [ ] Reconciliar #23/#28/#162 e demais pontos por estado e evidência; roadmap-config, docs/roadmap, burnup/burndown e pnpm roadmap:validate; sem peso extra para subtarefas.
- [ ] Homologação explícita do mantenedor para #32; nenhuma limitação recuperável ou finding crítico pendente. Se a API não disponibiliza dado, registrar escopo e aceite da limitação, não afirmar completude absoluta.
- [ ] Fechar #32 após aceite (218/221 SP se demais entregas aceitas). Autorização explícita do mantenedor para release v1.0.0; tag/release e changelog, documentação final de setup/operação/privacidade, runbook e smoke pós-release.
- [ ] Só após tag, publicação e smoke comprovados fechar #33; sincronizar e validar 221/221 SP, 37/37 entregas; fechar epic #1 por último e milestone v1.0.0 sem issues abertas. #175 não pertence à v1 e não é encerrada artificialmente.

## Evidências mínimas do relatório final

Referências de PRs/SHAs/CI e execuções, resumo de diferenças entre fontes e eventos recuperados sem expor fontes privadas, contagens reais por janela, indicadores e razões de lacunas/supressão, prova de idempotência e atualização incremental, frequências/limites medidos, integridade, matriz visual, limitações definitivas e decisões de aceite. Uma entrega implementada não é necessariamente implantada, e uma implantação não é necessariamente homologada. Nenhum percentual estimado substitui a evidência de aceite.
