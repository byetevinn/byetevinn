# Mapeamento dos quatro READMEs (Issue #23)

Os quatro documentos bilíngues foram **promovidos** à raiz em 06/12/2026, após a publicação real da branch `generated` e do GitHub Pages (#22, #29–#31), com conteúdo profissional aprovado em #20 (LinkedIn omitido até confirmação da URL).

| Documento                   | Idioma | Dashboard vinculado                                 |
| --------------------------- | ------ | --------------------------------------------------- |
| `README.md`                 | EN     | `https://byetevinn.github.io/byetevinn/?lang=en`    |
| `README.pt-BR.md`           | PT-BR  | `https://byetevinn.github.io/byetevinn/?lang=pt-BR` |
| `analytics/README.md`       | EN     | `…/?area=activity&lang=en`                          |
| `analytics/README.pt-BR.md` | PT-BR  | `…/?area=activity&lang=pt-BR`                       |

- Os 24 SVGs são servidos de `https://raw.githubusercontent.com/byetevinn/byetevinn/generated/svg/` (`<picture>`, claro/escuro; `banner-static` para movimento reduzido, pois `prefers-reduced-motion` dentro do SVG não vale quando carregado como `<img>`).
- O dashboard liga de volta ao perfil e ao analytics no idioma da interface (rodapé).
- Escopo exibido: agregados públicos dos repositórios públicos do próprio autor; atividade privada não é publicada; indisponível nunca vira zero.

Para gerar SVGs sintéticos localmente (apenas desenvolvimento; nunca versionados): `pnpm render --preview` (saída em `generated/preview/svg/`, ignorada pelo Git).

## Prévia visual histórica (`preview/design-review`)

A branch `preview/design-review` guardou a revisão sintética anterior à publicação real e não representa dados de produção.

## Identidade Engineering Premium (B18.2/B18.3)

Os quatro READMEs passaram a ser gerados por `pnpm render:profile` (`scripts/render/profile/`), com assets em `assets/` (hero, bandeiras, links, chips, glifos, logos vendorizados com licença em `assets/logos/manifest.json`). Ver [engineering-premium.md](../design/engineering-premium.md). A verificação visual local é `node scripts/diagnostics/profile-preview.mjs` (saída fora do repositório).
