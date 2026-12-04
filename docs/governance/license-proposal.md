# Proposta de licença (aguardando decisão do mantenedor)

Nenhum arquivo `LICENSE` foi adicionado: a escolha de licença é decisão exclusiva e irreversível na prática do mantenedor (`#9`, label `needs:maintainer`).

## Comparativo (Prós e Contras)

| Opção                           | Prós                                                                                                        | Contras                                                                                                       |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **MIT** _(recomendada)_         | Permissiva, simples e amplamente adotada no ecossistema TypeScript/React; facilita reuso como template.     | Não inclui concessão explícita de patentes nem proteção contra uso comercial sem reciprocidade.               |
| **Apache-2.0**                  | Permissiva com cláusula explícita de concessão/retaliação de patentes e registro de modificações.           | Texto mais extenso; incompatível com GPLv2 pura; exige aviso de alterações em arquivos redistribuídos.        |
| **All rights reserved** (atual) | Código visível para portfólio sem conceder direito automático de redistribuição ou derivação por terceiros. | Impede reuso legal por terceiros e limita adoção comunitária; não é considerada licença open-source pela OSI. |

## Pendência / Ação necessária

- **Bloqueio (`#9`, `needs:maintainer`)**: aguarda aprovação explícita do mantenedor escolhendo **MIT**, **Apache-2.0** ou **manutenção sem licença**.
- **Recomendação**: **MIT**, caso o objetivo inclua permitir reuso do motor de métricas e do template de perfil.
- Somente após decisão registrada aqui criar `LICENSE` na raiz em PR dedicado.
