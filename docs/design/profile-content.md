# Conteúdo Profissional e Tecnologias (Issue #20, refinado em B18.4)

> [!IMPORTANT]
> Este documento consolida o conteúdo profissional e as tecnologias para os READMEs bilíngues em regime de **preview/staging**. Conteúdo **aprovado pelo mantenedor em 05/12/2026** (roadmap #1, `maintainer-decisions-20261205`) para staging; a promoção ao README raiz ocorre somente na fase #23/#31. LinkedIn: URL confirmada expressamente pelo mantenedor em B18.5 (sem verificação automatizada por login).

## Identidade e posicionamento

- **Nome**: Stevan Padilha (`byetevinn`)
- **Posicionamento**: Software Engineer & Tech Entrepreneur (EN) / Engenheiro de Software e Empreendedor de Tecnologia (PT-BR); assinatura literal `Build. Ship. Repeat.` e nome `Engineering Analytics` permanecem em inglês nos dois idiomas
- **Links confirmados**:
  - GitHub: `https://github.com/byetevinn`
  - Open Source destacado: SH Toolkit — `https://github.com/byetevinn/shtoolkit` (`@byetevinn/shtoolkit`)

## Atuação profissional (aprovada em B18.5)

- **Co-Founder & Tech Lead** (PT: Cofundador e Tech Lead) — [HIGGN](https://higgn.com/pt/) (mesma página `/pt/` nos dois idiomas).
- **Software & Product Engineer** (PT: Engenharia de Software e Produto) — [Added Today](https://www.added.today/). Posicionamento profissional; não é alegação de título contratual formal.

Cada nome é link com ícone discreto de link externo (dentro da âncora, com texto alternativo). **Limitação:** o GitHub remove `target="_blank"` dos READMEs, então os links abrem na mesma aba; não há workaround. LinkedIn: https://www.linkedin.com/in/stevansantos/.

## Especialidades (7)

Engenharia e arquitetura de software; desenvolvimento full-stack; engenharia de IA; GIS e engenharia geoespacial; engenharia de dados e integrações; DevOps e automação; engenharia de produtos e empreendedorismo. Textos curtos e bilíngues em `scripts/render/profile/content.ts`, sem clientes, projetos ou credenciais inventados.

## Technology Stack & Tools / Tecnologias e ferramentas

Lista **autodeclarada** e aprovada pelo mantenedor (B18.4), agrupada por área. Não indica nível de proficiência, tempo de uso ou certificação, nem é uma auditoria de dependências; manifests e nomes privados não são divulgados. Fonte única: `scripts/render/profile/techs.ts`.

| Grupo                        | Itens                                                                                                                                                     |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Linguagens                   | TypeScript, JavaScript, Python, SQL, Bash, PowerShell, HTML5, CSS3                                                                                        |
| Frontend                     | React, Next.js, Vite, Tailwind CSS, Motion, Base UI, Radix UI, TanStack Query, React Hook Form, Storybook, Recharts                                       |
| Backend, dados e integrações | Node.js, Express, Fastify, Django, FastAPI, PostgreSQL, SQLite, Redis, Drizzle ORM, Prisma, SQLAlchemy, BullMQ, Better Auth, Socket.IO, REST API, OpenAPI |
| GIS e geoespacial            | ArcGIS, QGIS, PostGIS, MapLibre, Leaflet, GDAL, GeoPandas, Shapely, Proj4, GeoJSON                                                                        |
| IA e agentic workflows       | OpenAI API, Claude Code, Codex, Gemini, MCP, orquestração multiagentes, context engineering, prompt engineering, agentic workflows                        |
| DevOps e qualidade           | Docker, Docker Compose, Linux, WSL2, Git/GitHub, GitHub Actions, pnpm, Vitest, Jest, Playwright, Pytest, ESLint, Prettier, Zod, Pydantic                  |

**Candidatos pendentes (fora do README até haver evidência/confirmação):** Railway, Caddy, GeoServer e GraphQL (a varredura somente leitura dos manifests locais não encontrou GraphQL).

## Iconografia individual da stack (B18.5)

Cada chip tem marca própria ou um ícone Lucide (ISC) **distinto** (testado: nenhum ícone repetido, nem por categoria). Fallback semântico não é marca.

- **Marcas (20 chips, 19 arquivos de marca distintos):** Devicon v2.18.0 (MIT) para o catálogo anterior e Motion; Simple Icons 16.40.0 (arquivos CC0; a marca segue sendo do titular) para Base UI, Radix UI, TanStack (marca TanStack para o chip Query), React Hook Form, Drizzle, Better Auth, ArcGIS, QGIS, MapLibre, Leaflet, GDAL, GeoPandas, MCP, Pydantic e Gemini; `@lobehub/icons-static-svg` 1.107.0 (pacote MIT; marca da OpenAI) para OpenAI API e, como fallback explícito aprovado pelo mantenedor, também para Codex (não há ativo redistribuível específico do Codex verificado; a página da OpenAI só serve ilustrações). **PostGIS:** globo oficial do _logo suite_ do projeto (`download.osgeo.org/postgis/logo_suite`, cuja README diz "created for public use, and may be distributed freely"), GIF oficial 118×122 embutido sem modificação (elefante inteiro ilegível a 16 px; o `brand.svg` do site é vetorização do globo e não tem licença explícita, não usado). **Proj4:** símbolo Ø do logo oficial do PROJ (`OSGeo/PROJ/media/logo.svg`, CC0 nos metadados do arquivo), arquivo intacto e recorte só por `viewBox`. Origem e SHA-256 em `assets/logos/manifest.json`. Cores muito claras (Base UI, Better Auth, Drizzle, TanStack, Prettier, Linux, React Hook Form) foram trocadas por tons escuros/saturados por legibilidade sobre a placa branca.
- **Fallbacks Lucide (12):** SQL `database`, REST `arrow-left-right`, Recharts `chart-no-axes-combined`, BullMQ `list-ordered`, Shapely `shapes`, GeoJSON `braces`, Docker Compose `boxes`, Multi-agent `network`, Context `brain`, Prompt `message-square-code`, Agentic `workflow`, WSL2 `terminal`.
- **Reauditoria de fallbacks (tentativas):** Recharts (`www/public/logo.svg` é wordmark com `<style>` e fonte, sem ícone seguro), BullMQ e Shapely (repositórios oficiais sem logo próprio), GeoJSON (a especificação não tem logo), Docker Compose (sem logo próprio redistribuível; Devicon e Simple Icons não têm), WSL2 (arquivo Microsoft sem licença de redistribuição). Os SVGs oficiais de QGIS, MapLibre, Leaflet, GDAL, GeoPandas, MCP e Pydantic não foram usados: o repositório tem licença de código, não do arquivo do logo; usou-se a versão Simple Icons (CC0). Fallback não é marca e permanece pendente de ativo oficial.

## Open Source destacado — SH Toolkit

- **Repositório**: `https://github.com/byetevinn/shtoolkit` (`@byetevinn/shtoolkit`)
- **Finalidade**:
  - Inspeção de árvores de arquivos
  - Extração de conteúdo
  - Estimativa de tokens
  - Ferramentas de contexto para desenvolvimento e integração com workflows Git quando aplicável
