# Avaliação do advisory GHSA-6jcc-5g8w-32mx (i18next)

- Data: 04/12/2026. Caminho: `apps__dashboard>i18next` (instalado 24.2.3; corrigido em `>=26.3.4`). Severidade moderada (DoS).
- Vetor: `deepExtend` recorre em protótipos herdados quando recebe objetos controlados por um atacante.
- Uso no projeto: `i18n.use(initReactI18next).init({...})` com recursos estáticos empacotados (`DASHBOARD_KEYS`,
  `SERIES_KEYS`, `@byetevinn/i18n`); sem `addResourceBundle`, sem carregamento remoto de traduções, sem plugin de backend.
  O idioma vem da URL, validada por enum Zod (`en` | `pt-BR`). Nenhuma entrada externa chega ao `deepExtend`.
- Conclusão: **não explorável neste uso**; sem impacto em dados ou publicação.
- Ação: não fazer upgrade indiscriminado (salto de duas majors, compatibilidade com `react-i18next` 15 não verificada).
  Reavaliar em PR de dependência dedicado (AGENTS §15: `pnpm check` + CI Node 22/24, compatibilidade verificada)
  ou ao introduzir carregamento dinâmico de recursos.
