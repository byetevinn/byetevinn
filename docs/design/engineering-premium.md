# Engineering Premium — identidade visual (B18.2)

Identidade única dos READMEs do perfil e, como alinhamento visual, do dashboard analítico (Command Center). **Estende** o design system existente; não o substitui. Promovida à raiz do repositório (`README*.md`, `analytics/`, `assets/`).

## Inventário de partida (real)

- **Tokens** (`packages/design`, `tokens.css`): grafite GitHub (`#0d1117`/`#161b22`, claro `#ffffff`/`#f6f8fa`), `institutional` aço `#456579`, acento verde (`#3fb950`/`#1a7f37`) e séries `#58a6ff`/`#3fb950`; tipografia do sistema, mono do sistema.
- **Dashboard:** tema claro/escuro/sistema, `.ui-container`, KPI de vidro seletivo, ícones Lucide, cores semânticas por métrica (`METRIC_VISUAL_CATALOG`).
- **24 SVGs da `generated`:** mesmas cores (`#0d1117`, `#161b22`, `#30363d`, `#456579`, verde, violeta, azul).

## Derivação

Mantidos: grafite, aço `institutional`, acento verde e toda a paleta funcional dos gráficos (séries e catálogo de métricas **não mudam**). Adicionados, em `packages/design/src/premium.ts` (testado em `premium.test.ts`):

| Token       | Escuro    | Claro     | Uso                                                           | Contraste mínimo medido       |
| ----------- | --------- | --------- | ------------------------------------------------------------- | ----------------------------- |
| `steel`     | `#8db3cc` | `#3f6178` | rótulos/ornamentos aço derivados de `institutional`           | 7,8:1 (escuro), 6,2:1 (claro) |
| `signature` | `#3cc6d4` | `#0a6c7a` | ciano/teal discreto: régua, estado ativo, links de identidade | 8,4:1 / 5,7:1                 |
| `glyph`     | `#168fa0` | `#168fa0` | glifos de uma só cor, válidos nos dois temas                  | ≥ 3,6:1 (não textual, ≥ 3:1)  |

## Regras compactas

1. **Tamanho natural:** imagem que carrega texto (chips, pills, botões) é exibida em tamanho natural (≤ 350 px) e nunca é reduzida; só o hero escala, com variante compacta (600×240, tipografia maior em relação à imagem) escolhida por `max-width: 600px` em celulares; título e cargo também existem como texto Markdown. Teste de render: nenhum ativo pequeno reduzido em 390/768/1280 px.
2. **Sem CSS/HTML não suportado:** só `<picture>`/`<source media="(prefers-color-scheme: dark)">`/`<img alt>`/`<a>`, `<div align>`, `<br>`, `<sub>`. Tema por `picture`; o hero é estático (sem animação, portanto seguro com `prefers-reduced-motion`; o `banner` animado da `generated` não é usado no perfil novo).
3. **Estado nunca só por cor:** idioma ativo = check, negrito, tinta e barra; não clicável.
4. **Texto real em Markdown** para título, cargo, descrições; SVG apenas para marca, bandeiras, logos e glifos.
5. **Dados:** só os SVGs aprovados da `generated` (overview e status no perfil; detalhes no analytics). Escopo e "indisponível ≠ zero" declarados; sem números no texto estático; nenhum dado local-only.
6. Sem badges de vaidade, contador, snake, GIF, estatísticas de terceiros.

## Componentes (`scripts/render/profile/`, `pnpm render:profile`)

| Componente                                           | Arquivos gerados                                    |
| ---------------------------------------------------- | --------------------------------------------------- |
| Hero (contornos GIS + rede)                          | `assets/hero/hero.{en,pt-BR}.{light,dark}.svg`      |
| Troca de idioma com bandeira                         | `assets/lang/lang-{lang}-{active,idle}.{theme}.svg` |
| Três links (LinkedIn, GitHub, Engineering Analytics) | `assets/links/*.{theme}.svg`                        |
| Chips da stack (23)                                  | `assets/chips/{id}.{theme}.svg`                     |
| Glifos semânticos (Lucide)                           | `assets/glyphs/*.svg`                               |
| Cabeçalho Command Center                             | `assets/strip/analytics-strip.{lang}.{theme}.svg`   |

`content.ts` e `analytics-copy.ts` são a fonte única de texto EN/PT; o gerador é determinístico (`scripts/tests/profile-preview.test.ts`: READMEs idênticos à saída, XML seguro, proveniência, estrutura, links).

## Fontes e licenças

- **Devicon v2.18.0** (MIT, © 2015 konpa): logos de linguagens/ferramentas, cópias sem modificação em `assets/logos/` com SHA-256 em `manifest.json`; as linguagens já vendorizadas no dashboard são reaproveitadas de lá (sem duplicar).
- **Simple Icons 15.0.0** (CC0-1.0): Prettier, Zod e Linux (monocromáticos; cor da marca aplicada pelo gerador). LinkedIn e GitHub vêm do Devicon (o LinkedIn foi removido do Simple Icons).
- **Lucide 0.475.0** (ISC), já dependência do dashboard: glifos de especialidades. **Bandeiras:** geometria própria simplificada (MIT do projeto); Brasil/EUA são convenção visual de idioma, sem implicar nacionalidade.
- Logotipos são marcas de seus titulares; não são ativos oficiais. Ver `docs/governance/third-party-assets.md`.

## Decisões e limites

- **Links do topo (perfil):** LinkedIn (URL fornecida pelo mantenedor; o destino responde com redirecionamento e não pode ser conferido sem login, então a identidade não é verificada automaticamente), GitHub e Engineering Analytics (`?lang=`), exatamente três; sem outros contatos.
- **Engineering Profile** (MIT) aparece junto ao SH Toolkit, sem prometer instalação universal.
- **Fora do escopo desta rodada:** landing/portfólio no Pages (decisão do mantenedor); o Pages segue exclusivamente Engineering Analytics. Distribuição reutilizável do perfil fica apenas como backlog conceitual.
- **Alinhamento do dashboard (proposta, não implementada):** adotar `signature`/`steel` apenas em elementos de identidade (foco, links de navegação, régua do cabeçalho) mantendo a paleta funcional dos gráficos; sem mudar filtros, URLs, exportações ou acessibilidade.
- **Limitação (próxima rodada):** os SVGs `overview`/`status` da `generated` (800 px) ficam pequenos em celulares (≈ 0,44×); ajuste pertence à família de renderizadores, fora desta prévia.
