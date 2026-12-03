# Metodologia de métricas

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
