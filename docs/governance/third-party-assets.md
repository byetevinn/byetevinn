# Ativos de terceiros e escopo da licença MIT (#9)

A licença MIT (`LICENSE`, Copyright (c) 2026 Stevan Padilha, decisão do mantenedor em 05/12/2026) cobre **somente o código-fonte e a documentação originais** deste repositório.

## Não licenciados pela MIT do projeto

- **Marcas e logotipos de linguagens** em `apps/dashboard/src/features/languages/logos/`: cópias sem modificação do [Devicon](https://github.com/devicons/devicon) `v2.18.0` (MIT, © 2015 konpa). Os logotipos são marcas de seus titulares; a licença MIT do Devicon cobre o catálogo, não concede direito de marca. Proveniência e SHA-256 por arquivo em `manifest.json`.
- **Dependências npm**: mantêm suas próprias licenças (verificáveis em `pnpm-lock.yaml` e nos pacotes). Ícones de interface vêm do Lucide (ISC).
- **Dados privados, dados de terceiros e identificadores** nunca fazem parte do repositório nem são licenciados por este arquivo. Dados reais de atividade não são publicados (ver `docs/security/`).
- **Nome, imagem e conteúdo profissional** do perfil (`docs/preview/`) não são concedidos para reuso por este arquivo.

- **Prévia do perfil (`docs/preview/profile/assets/logos/`, B18.2):** logos Devicon v2.18.0 (MIT) e Simple Icons 15.0.0 (CC0-1.0; Prettier, Zod, Linux) sem modificação, com proveniência e SHA-256 em `manifest.json`. LinkedIn e GitHub são marcas dos titulares; uso apenas como link de identificação, sem endosso. Glifos Lucide (ISC). Bandeiras do seletor de idioma: geometria própria, sem ativo de terceiros.

## Verificação

Conferido em 05/12/2026: sem fontes embutidas (`@font-face`) nem assets binários de terceiros fora do catálogo acima; `check:privacy` e `check:links` cobrem referências privadas e links.
