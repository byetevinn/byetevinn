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
