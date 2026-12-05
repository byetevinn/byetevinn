---
name: byetevinn-design
description: Padrão obrigatório de engenharia visual do dashboard, SVGs e READMEs do byetevinn.
---

# byetevinn-design

Leia [DESIGN.md](../../../DESIGN.md), [Design System](../../../docs/design/design-system.md) e [AGENTS.md](../../../AGENTS.md). As regras do projeto prevalecem sobre skills externas.

## Fluxo de trabalho

1. Inspecione o estado atual e as telas com fixture sintética. Defina objetivo, hierarquia, estados, navegação e riscos.
2. Use as skills locais de UX, refinamento, movimento, acessibilidade e React conforme o impacto. Leia apenas as referências pertinentes, sem comandos externos.
3. Reutilize tokens e componentes existentes (`@byetevinn/design`, `METRIC_VISUAL_CATALOG`, `DateRangePicker`, `ListboxSelect`/`MetricSelect`). O mapeamento de cores por métrica é o aprovado em DESIGN.md e travado por `metric-visuals.test.ts`; selects usam ícone + texto, nunca só cor. Preserve contratos, métricas, privacidade e comportamento.
4. Teste navegação, foco, temas, idioma, redução de movimento, estabilidade de layout (`.ui-container`, `scrollbar-gutter`, dimensões fixas de cabeçalho entre idiomas, zero deslocamento `<= 1 px`) e responsividade. Compare screenshots antes/depois; não aceite apenas lint ou a aparência no desktop.
5. Registre evidências reais no PR. Aplique os gates existentes e não repita validações sem alteração de estado.

Tech Glass (`tech-glass-20261204`): vidro só em `.ui-kpi`, com tokens de `glass.css`, tinta de `METRIC_VISUAL_CATALOG`, fallback sólido (sem `backdrop-filter`, `forced-colors`, movimento reduzido) e sem affordance de clique em card não interativo. Gráficos e tabelas ficam opacos; nada de blur em massa, loops ou tilt 3D.

Sem instalação de dependências ou serviços por iniciativa própria. Sem alteração de produção, dados privados ou publicação sem autorização.
