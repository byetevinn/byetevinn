# Privacidade

O repositório é público; privacidade por padrão. Permissão técnica de leitura **não** implica autorização de divulgação.

## Camada implementada (`packages/privacy`, issue #8)

- **Allowlist estrita** (Zod `.strict()`): campos desconhecidos são rejeitados em qualquer nível.
- **Varredura de strings** (valores e chaves, aninhados): tokens, URLs, URLs Git, SHAs, e-mails, caminhos absolutos e chaves privadas.
- **Supressão** de contagens pequenas não nulas (`suppressSmallCounts`) contra inferência por granularidade; zero observado permanece visível.
- **Gate fail-closed** (`assertPublishable`): sem autorização explícita, schema inválido ou conteúdo sensível ⇒ erro e nada é publicado. Mensagens de erro não reproduzem o valor sensível.
- `escapeXml` para SVG/XML.
- Testes com canários sintéticos (nunca credenciais reais).

## Autorizações

| Item                                     | Estado                                           |
| ---------------------------------------- | ------------------------------------------------ |
| Coleta de fontes públicas                | permitida                                        |
| Coleta de fontes privadas                | **não autorizada** — pendente do mantenedor (#7) |
| Divulgação agregada de métricas privadas | **não autorizada** — pendente do mantenedor      |

## Limitações

A varredura é uma defesa em profundidade, não substitui a allowlist: o dataset público só contém campos numéricos agregados e rótulos de período. Integração do gate aos formatos CSV/SVG/logs ocorre com #19, #22 e #30.
