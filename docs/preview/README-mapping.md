# Mapeamento de staging dos quatro READMEs (Issue #23)

Os quatro documentos bilíngues da Wave 03 foram preparados em `docs/preview/` para preservar o perfil público atual (`README.md`) enquanto a publicação definitiva aguarda:

1. ~~Confirmação profissional de cargos, competências e links institucionais (#20)~~ — aprovada em 05/12/2026; LinkedIn omitido até o mantenedor confirmar a URL.
2. Coleta e publicação de métricas reais na branch `generated` (Wave 04).
3. Configuração do GitHub Pages para o dashboard (Wave 04).

| Arquivo de staging (Wave 03)                             | Destino definitivo (Wave 04/05) |
| -------------------------------------------------------- | ------------------------------- |
| [`README.md`](README.md)                                 | `README.md` (raiz)              |
| [`README.pt-BR.md`](README.pt-BR.md)                     | `README.pt-BR.md` (raiz)        |
| [`analytics/README.md`](analytics/README.md)             | `analytics/README.md`           |
| [`analytics/README.pt-BR.md`](analytics/README.pt-BR.md) | `analytics/README.pt-BR.md`     |

Para gerar os assets SVG de preview localmente antes da inspeção:

```bash
pnpm render --preview
```

(A saída padrão é `generated/preview/svg/`, exatamente o caminho referenciado pelos READMEs de preview; o diretório `generated/` é ignorado pelo Git. Os SVGs de preview não são versionados na `main` para evitar confusão com métricas reais.)

## Prévia visual isolada no GitHub (`preview/design-review`)

Para revisar os quatro READMEs com os 24 SVGs sintéticos renderizados diretamente no GitHub (sem alterar o `README.md` raiz nem criar a branch `generated` definitiva):

- Branch: `preview/design-review`
- [Profile (EN)](https://github.com/byetevinn/byetevinn/blob/preview/design-review/README.md)
- [Perfil (PT-BR)](https://github.com/byetevinn/byetevinn/blob/preview/design-review/README.pt-BR.md)
- [Engineering Analytics (EN)](https://github.com/byetevinn/byetevinn/blob/preview/design-review/analytics/README.md)
- [Engineering Analytics (PT-BR)](https://github.com/byetevinn/byetevinn/blob/preview/design-review/analytics/README.pt-BR.md)
