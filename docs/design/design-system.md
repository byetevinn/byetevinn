# Design System — Engineering Analytics (`byetevinn`)

Identidade visual compartilhada entre os quatro READMEs, os assets SVG (`packages/svg-renderer`) e o dashboard (`apps/dashboard`). Fonte de tokens: [`packages/design/src/index.ts`](../../packages/design/src/index.ts).

## Princípios

- Linguagem sóbria, minimalista e técnica, inspirada no vocabulário visual do GitHub.
- Tokens semânticos para tema claro e escuro, com contraste mínimo WCAG 2.2 AA para texto e indicadores.
- Numerais tabulares (`tabular-nums`) em métricas, tabelas e gráficos.
- Ausência de poluição visual: sem excesso de badges, gradientes exagerados, efeitos de digitação ou elementos piscantes.
- Estados de dados (`observed`, `zero`, `partial`, `unavailable`, `suppressed`, `future`) nunca são diferenciados apenas por cor.

## Paleta e tokens

| Token           | Tema escuro           | Tema claro            | Uso                                               |
| --------------- | --------------------- | --------------------- | ------------------------------------------------- |
| `background`    | `#0d1117`             | `#ffffff`             | Fundo principal                                   |
| `surface`       | `#161b22`             | `#f6f8fa`             | Cartões, superfícies e blocos                     |
| `border`        | `#30363d`             | `#d0d7de`             | Bordas e divisores                                |
| `text`          | `#f0f6fc`             | `#1f2328`             | Texto principal e valores                         |
| `textMuted`     | `#8b949e`             | `#59636e`             | Rótulos secundários e legendas                    |
| `accent`        | `#3fb950`             | `#1a7f37`             | Destaque positivo e série principal               |
| `accentMuted`   | `#238636`             | `#2da44e`             | Realces sutis e barras secundárias                |
| `institutional` | `#456579`             | `#456579`             | Acento institucional discreto                     |
| `warning`       | `#d29922`             | `#9a6700`             | Estados parciais, prévia e avisos                 |
| `danger`        | `#f85149`             | `#cf222e`             | Falhas de sincronização e alertas críticos        |
| `series`        | `#58a6ff` / `#3fb950` | `#0969da` / `#1a7f37` | Séries comparativas (ex.: criados vs. integrados) |

## Superfícies Tech Glass (tech-glass-20261204)

Tokens em `apps/dashboard/src/shared/styles/glass.css`, derivados de `--surface`/`--border` e da cor semântica de `METRIC_VISUAL_CATALOG`:

| Token              | Escuro                  | Claro                   | Uso                                          |
| ------------------ | ----------------------- | ----------------------- | -------------------------------------------- |
| `--glass-alpha`    | `78%`                   | `82%`                   | Mistura de `--surface` no KPI (translucidez) |
| `--glass-blur`     | `10px`                  | `10px`                  | Blur do fundo (só KPI)                       |
| `--glass-hairline` | `rgba(255,255,255,.07)` | `rgba(255,255,255,.9)`  | Borda óptica superior interna                |
| `--glass-halo`     | `11%`                   | `9%`                    | Halo semântico perto do ícone (`--kpi-tint`) |
| `--glass-sheen`    | `rgba(255,255,255,.05)` | `rgba(255,255,255,.55)` | Reflexo local (180 ms, só mouse)             |
| `--glass-shadow`   | sombra curta            | sombra curta            | Profundidade discreta                        |

`MetricCard` usa `.ui-kpi` e o microcontainer `.ui-kpi-icon` (26 px, tinta 12% + anel 24%). Gráficos e tabelas continuam sólidos. Ver [DESIGN.md](../../DESIGN.md).

## Logotipos de linguagens (language-icons-20261204)

Área Linguagens: logotipo colorido autêntico à esquerda do nome (18 px, `aria-hidden`), sobre chip neutro (`--logo-bg`/`--logo-ring`) para contraste nos dois temas. Catálogo local versionado em `apps/dashboard/src/features/languages/logos/` (`manifest.json` com origem, versão `v2.18.0`, licença e SHA-256 por arquivo), gerado offline por `scripts/diagnostics/sync-language-logos.ts` a partir da variante _original_ do [Devicon](https://github.com/devicons/devicon) (MIT, © konpa), sem modificar geometria ou cores e sanitizado (sem script, evento, imagem ou recurso externo). Marcas pertencem a seus titulares; Devicon é reprodução de terceiros, não asset oficial de cada linguagem. Resolução determinística por nome canônico/alias Linguist (`resolveLanguage`); cada SVG é um módulo carregado sob demanda (sem CDN, sem download em runtime). Shell genérico = terminal colorido (só `Bash` usa o logo do Bash); Outros/Other = camadas; sem logotipo reconhecido = ícone neutro. Catálogo atual: 70 logotipos. Vue usa a variante _original_; GraphQL e Objective-C só têm a variante colorida _plain_ e Less só _plain-wordmark_ no Devicon (cores embutidas, geometria inalterada, campo `source` do manifesto registra a variante). Lacunas conhecidas: linguagens sem nenhuma variante colorida no Devicon usam o fallback neutro. Logotipos monocromáticos na forma original (Rust, Crystal, Handlebars, Solidity, TeX) permanecem assim.

## Tipografia e espaçamento

- **Sans**: `-apple-system, BlinkMacSystemFont, 'Segoe UI', 'Noto Sans', Helvetica, Arial, sans-serif`
- **Mono**: `ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, monospace`
- **Espaçamento (`SPACING`)**: `xs: 4`, `sm: 8`, `md: 16`, `lg: 24`, `xl: 32` (px)
- **Raios (`RADIUS`)**: `sm: 4`, `md: 6`, `lg: 12` (px)

## Banner profissional

- Conceito: sistemas conectados, orquestração multiagentes e elementos geoespaciais abstratos.
- Frase de referência: **Build. Ship. Repeat.**
- **Versões geradas**: `banner.{en,pt-BR}.{light,dark}.svg` (animação discreta com suporte a `prefers-reduced-motion: reduce`) e `banner-static.{en,pt-BR}.{light,dark}.svg` (fallback estático).
- **Nota de compatibilidade**: animações CSS inline em SVGs dependem do sanitizer do GitHub; a validação real no perfil público permanece pendente da etapa de publicação (Wave 04/05). O fallback estático garante leitura íntegra em qualquer contexto.

## Ícones e atribuição

- **Dashboard**: ícones de UI via `lucide-react` (licença ISC, atribuída via lockfile/dependência declarada em `apps/dashboard/package.json`); todos os ícones decorativos usam `aria-hidden="true"`.
- **SVGs estáticos e animados**: geometria e marcações vetoriais próprias geradas em `packages/svg-renderer`, sem fontes remotas nem assets de terceiros.
