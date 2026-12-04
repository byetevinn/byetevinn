# Duplicação de código (jscpd, máximo global de 3%)

Gate obrigatório dentro de `pnpm check` (`pnpm check:duplication`), portanto já coberto pela CI Node 22/24 existente; não há job adicional nem execução por commit.

## Ferramenta e configuração

- `jscpd` 5.4.3 (devDependency da raiz, versão fixada; sem serviço externo, credenciais ou custo). Configuração versionada em `.jscpd.json`: `mode: mild`, `minLines: 5`, `minTokens: 50`, formatos TypeScript/TSX/JavaScript/JSX/CSS.
- **Escopo**: `apps/**`, `packages/**` e `scripts/**` (código de produção escrito à mão) em **uma única execução**, o que detecta clones entre workspaces.
- **Exclusões (somente estas)**: `node_modules`, `dist`, `coverage`, caches do Vite/Playwright, `*.d.ts` (artefatos gerados); `tests/`, `*.test.*`, `*.spec.*` (testes não entram no gate de produção); `fixtures/` (dados sintéticos de teste/preview). Lockfiles e YAML/JSON/Markdown não são código analisado. Nenhum módulo manual é excluído e **não há ignores inline**.
- **Métrica**: percentual de **linhas duplicadas** = `duplicatedLines / lines × 100` (campo `statistics.total` do relatório JSON). O console arredonda para 2 casas; o gate **não** usa o valor arredondado: compara `duplicadas × 100 ≤ 3 × linhas` em inteiros. Exatamente 3,00% passa; 3,01% (e 3,0001%) bloqueia.
- **Escopo protegido**: `check-duplication.ts` exige que `.jscpd.json` declare exatamente `PRODUCTION_SCOPE` (pattern, formatos, `gitignore` e a lista de exclusões); qualquer redução do escopo, exclusão nova ou sensibilidade menor é rejeitada. O relatório precisa ser coerente (inteiros ≥ 0, duplicadas ≤ linhas, percentual compatível) e cobrir ≥ 90% dos arquivos elegíveis contados no disco (arquivos minúsculos abaixo de `minTokens` são ignorados pelo jscpd). **Mudança legítima** (novo formato/diretório ou exclusão justificada): PR próprio que altera juntos `PRODUCTION_SCOPE`, `.jscpd.json` e este documento, com ADR quando mudar a regra.
- **Falha fechada**: relatório ausente/ilegível, análise vazia (nenhum arquivo), status de erro do jscpd ou configuração enfraquecida (modo ≠ `mild`, `minLines` > 5, `minTokens` > 50) resultam em erro (saída 2), nunca em sucesso. O relatório é gravado em diretório temporário e removido (nada versionado).
- Verificação do gate com projetos sintéticos isolados em `scripts/tests/check-duplication.test.ts` (aprovado, bloqueado, limite exato, vazio, erro de ferramenta); sem duplicação proposital no código de produção.

## Regra

Máximo **3%** de linhas duplicadas no código de produção. Antes de implementar, procurar e reutilizar o que já existe; extrair função/componente compartilhado só quando responsabilidades e contratos justificarem (sem acoplar domínios nem criar abstração artificial). Acima de 3%, refatorar; **proibido** manipular a métrica (afrouxar sensibilidade, excluir módulos, ignores inline, inflar o denominador). Mudar limite ou configuração exige PR próprio com justificativa técnica e ADR.

## Medição (2026-12-04)

| Item                                      | Valor                                                                       |
| ----------------------------------------- | --------------------------------------------------------------------------- |
| Baseline (main, antes de qualquer ajuste) | **0,88%** · 136 / 15.520 linhas · 14 blocos · 177 arquivos                  |
| Após consolidar a canonicalização JSON    | **0,76%** · 119 / 15.619 linhas · 13 blocos · 178 arquivos (−0,12 p.p.)     |
| Duração da análise                        | ≈ 0,4–0,6 s (jscpd 5.x); `pnpm check` completo ≈ 57 s (impacto desprezível) |

Por formato (baseline): TypeScript 0,90% (157 arquivos), TSX 0,74% (19), CSS 0% (1).

Maiores clones restantes (todos abaixo de 20 linhas, aceitos): agregação/células de métricas (`metrics/aggregation/buckets.ts` × `indicators/cells.ts`, 20 linhas), `collectors/github/issues.ts` × `prs.ts`, `pipeline/reconcile.ts` × `runner.ts`, renderers SVG mensal × visão geral, benchmarks `cycle` × `publication`. Corrigido: `canonicalJson` duplicado entre `@byetevinn/metrics` e `@byetevinn/privacy` (a primeira passa a reutilizar a de `privacy`; a cópia de `@byetevinn/storage` permanece porque esse pacote não depende de outros workspaces).

Limitações: a métrica mede cópia textual/tokenizada (modo `mild`), não duplicação semântica ou estrutural com nomes diferentes; testes são excluídos do gate (podem ser diagnosticados à parte com `jscpd` sem `ignore` de `tests/`); o denominador exclui o que está fora do escopo acima.
