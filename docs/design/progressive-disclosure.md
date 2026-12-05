# Divulgação progressiva e redução de ruído

Refinamento aprovado em 04/12/2026 (critérios `progressive-disclosure-20261204` nas #131, #25, #26 e #28).
Nenhum cálculo, contrato ou dataset muda: só a apresentação.

## Três eixos independentes

| Eixo                            | Pergunta                                 | Onde aparece                                                                          |
| ------------------------------- | ---------------------------------------- | ------------------------------------------------------------------------------------- |
| Período civil                   | O período ainda está aberto?             | Um selo "Em andamento / Period in progress" ao lado do seletor que governa o conjunto |
| Cobertura e proveniência        | Os dados publicados cobrem o período?    | Aviso curto visível só se houver divergência; detalhe em "Detalhes do período"        |
| Frescor/integridade do snapshot | Quando e como o snapshot foi atualizado? | Status compacto junto ao refresh; popover com cada timestamp e seu significado        |

Período fechado não exibe selo de normalidade. Período aberto não é falha nem cobertura incompleta.

## O que sai da tela (e para onde vai)

- Selo de estado repetido em cada cartão (observado, zero, parcial por período aberto): o valor basta; zero continua
  explícito como `0`; o sinal `≥` é preservado.
- Linhas de timestamp no topo da Visão geral: movidas para o popover de sincronização do header.
- Blocos "período solicitado / representado / cobertura": movidos para o popover "Detalhes do período".
- Motivo de comparação indisponível repetido por cartão: dito uma vez quando a causa é comum.

## O que permanece visível

Individuais: `n/d`, suprimido, futuro, parcial que não seja período aberto (limite individual). Materiais: período
representado diferente do solicitado, cobertura parcial/insuficiente, fontes incompletas, sync `partial`/`stale`/
`failed`/`never`, erro, bloqueio, revogação e dados em cache (sempre fail-closed; o banner de stale não muda).
Uma tentativa nunca é apresentada como atualização bem-sucedida.

## Infraestrutura

`InfoTip` (popover acessível: hover/foco = dica, clique/Enter = diálogo, Escape/clique fora fecha e devolve o foco)
generaliza o `HelpTip`, que passa a ser um invólucro com textos estáticos. Chaves novas em
`shared/i18n/disclosure-keys.ts` (um bloco por idioma, pronto para ES na #175 sem traduzir agora).

## Validação

`tests/e2e/disclosure.spec.ts` (8 viewports × 6 áreas × EN/PT × claro/escuro, movimento reduzido, popover dentro da
viewport, alvos 44px em mobile, Escape e foco), testes unitários de `MetricCard`, `SyncStatus` e `SelectionSummary`.
Smoke real somente leitura (build próprio, GET no snapshot local): sem overflow, sem chaves cruas, um selo por escopo.
