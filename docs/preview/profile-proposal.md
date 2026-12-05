# Proposta de conteúdo do perfil para aceite (Issue #20)

Documento de staging. **Não substitui** `README.md` nem `README.pt-BR.md` da raiz e **não publica** nada. Evidência apenas pública (API/páginas públicas do GitHub e npm, consultadas em 04/12/2026), sem inventário privado, sem estado real. Nenhum cargo, vínculo, link ou competência foi inventado.

## 1. Evidência pública verificada

| Item                                                                                                                 | Fonte pública                                              | Estado                                                  |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- | ------------------------------------------------------- |
| Nome "Stevan Padilha", usuário `byetevinn`, 26 repositórios públicos                                                 | Perfil GitHub                                              | Verificado                                              |
| `byetevinn/shtoolkit` público, MIT, `@byetevinn/shtoolkit` 1.3.0 (npm)                                               | Repositório e npm                                          | Verificado                                              |
| SH Toolkit: CLI para árvore do projeto com estimativa de tokens, cópia de conteúdo, seleção via Git, saída JSON/YAML | README e `package.json` do repositório                     | Verificado                                              |
| Linguagens: TypeScript, JavaScript, Python, CSS/HTML                                                                 | Linguagens dos repositórios públicos                       | Verificado                                              |
| Frontend: React, Vite, Sass (Angular em projetos antigos, fora do destaque)                                          | `package.json` de repositórios públicos                    | Verificado                                              |
| Backend/dados: Node.js + Express, Django, PostgreSQL (`pg`, `psycopg2`), pandas                                      | `package.json` e `requirements.txt` públicos               | Verificado                                              |
| Qualidade: Jest, Vitest, Zod, ESLint, Prettier, TypeScript estrito                                                   | Repositório `byetevinn/byetevinn` e `my-contacts-back-end` | Verificado                                              |
| Tailwind CSS, GitHub Actions, Git                                                                                    | Este repositório (dashboard e workflows)                   | Verificado                                              |
| Fluxos multiagente/contexto (AGENTS.md, worktrees, skills locais)                                                    | Este repositório                                           | Verificado (como prática de engenharia; não como cargo) |
| Docker, Linux                                                                                                        | Nenhum arquivo público encontrado                          | **Não confirmado**                                      |
| GIS e geoprocessamento                                                                                               | Nenhum repositório público                                 | **Não confirmado**                                      |
| Título "Software Engineer & Tech Entrepreneur"                                                                       | Perfil sem bio/empresa                                     | **Não confirmado**                                      |
| HIGGN (cofundador) e Added Today (desenvolvimento)                                                                   | Perfil sem empresa                                         | **Não confirmado**                                      |
| LinkedIn `linkedin.com/in/stevansantos`                                                                              | Retorna bloqueio anti-bot (HTTP 999), sem validação        | **Não confirmado**                                      |
| Treino de modelos de IA                                                                                              | Nenhuma evidência pública                                  | Não incluir; texto descreve só IA aplicada              |

## 2. Texto recomendado (EN / PT-BR), pronto para aprovar

**EN — headline:** Software engineer building full-stack products and applied-AI engineering workflows. _[title, GIS and company lines only after confirmation]_

**PT-BR — headline:** Engenheiro de software que constrói produtos full-stack e fluxos de engenharia com IA aplicada. _[cargo, GIS e empresas somente após confirmação]_

**Áreas (recorrente):** Software e arquitetura · Full-stack · IA aplicada (orquestração multiagente, engenharia de contexto) · Automação/DevOps. **Experimental:** ferramentas de contexto e agentes. **Condicional (após confirmação):** GIS/geoprocessamento, Docker/Linux.

**Stack por relevância (somente verificada):** TypeScript, JavaScript, Python, SQL · React, Vite, Tailwind CSS, Sass · Node.js, Express, Django · PostgreSQL · Vitest, Jest, Zod, ESLint, Prettier · Git, GitHub Actions.

**Open source (único destaque):** `byetevinn/shtoolkit` — CLI para explorar a árvore de projetos, estimar tokens e copiar conteúdo com seleção via Git (MIT).

## 3. Decisão mínima do mantenedor (responder na #20)

Responder "aprovo tudo" ou ajustar linha a linha:

1. **Título/cargo:** manter "Software Engineer & Tech Entrepreneur"? (sim / texto alternativo)
2. **Vínculos:** HIGGN (cofundador) e Added Today (desenvolvimento de software) corretos para exibir? (sim / ajustar / omitir)
3. **GIS/geoprocessamento e Docker/Linux:** incluir no perfil? (sim, com a fonte autorizada / omitir)
4. **LinkedIn:** URL oficial (confirmar ou informar outra)?
5. **Texto da seção 2** aprovado para o staging (sem promoção à raiz)?

Com as respostas, os READMEs de preview são ajustados em PR único; a promoção à raiz continua dependendo de Wave 04/#31.

## 4. Decisão do mantenedor registrada (05/12/2026)

Fonte: roadmap #1, marcador `maintainer-decisions-20261205`. Aprovados para **staging**: título "Software Engineer & Tech Entrepreneur"; "Co-Founder at HIGGN"; "Software Development at Added Today"; competências GIS/geoprocessamento, Docker/Linux, DevOps, IA aplicada e full-stack; textos EN/PT-BR da seção 2; SH Toolkit como único destaque open-source. **LinkedIn omitido** até URL confirmada. Sem clientes ou projetos privados. A promoção ao README raiz fica para a fase #23/#31; nada foi publicado.
