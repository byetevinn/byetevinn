# Inspeção visual da interface e smoke com dados reais

Procedimento reproduzível para evidência de UI. Somente fixture sintética em porta efêmera própria; nunca as portas 5188/5189 nem coleta real.

## Evidência permanente (não repetir manualmente)

| Critério                                                        | Teste                                                   |
| --------------------------------------------------------------- | ------------------------------------------------------- |
| 8 KPIs × 8 viewports × EN/PT × claro/escuro (14–16/20–24/≥30px) | `tests/e2e/acceptance.spec.ts`                          |
| Pixels do header nas bordas, antes/depois de rolar              | `tests/e2e/acceptance.spec.ts`                          |
| Hover de barras/linhas sem `#ccc`; paridade tabela↔CSV; URLs    | `tests/e2e/acceptance.spec.ts`, `export.spec.ts`        |
| Header/main/footer ≤1px, full-bleed, cursor e alvos             | `geometry.spec.ts`, `controls.spec.ts`                  |
| Calendário: cores por token, posição dentro do viewport         | `date-picker.spec.ts`, `popover-placement.test.ts`      |
| Pickers com ícone (trigger e opções), teclado, URL, 32/44px     | `pickers.spec.ts`, `metric-select.test.tsx`             |
| SVGs sintéticos (24): XML seguro, a11y, selo PREVIEW/PRÉVIA     | `packages/svg-renderer` testes, `readme-assets.test.ts` |

## Gerar screenshots sintéticas sob demanda

1. `pnpm -r --filter '!@byetevinn/dashboard' build` e `VITE_PREVIEW_FIXTURE=true pnpm --filter @byetevinn/dashboard build` (o `pnpm check` sobrescreve o `dist` sem fixture: reconstruir depois).
2. Verificar porta livre (`ss -ltn`) e subir `pnpm exec vite preview --host 127.0.0.1 --port 5191 --strictPort` em `apps/dashboard`; encerrar só o próprio processo ao terminar.
3. Capturar com Playwright (`ignoreDefaultArgs: ['--hide-scrollbars']`, `--disable-features=OverlayScrollbar` para scrollbar clássica; `colorScheme` emula o tema, pois o tema não é parâmetro de URL).
4. Não versionar PNGs; descrever caminho, viewport, tema, idioma e medidas no PR/issue.

Após renderizar SVGs, reconstruir `@byetevinn/svg-renderer` antes de `pnpm render --preview` (a CLI usa o `dist`).

## Limitação: scrollbar overlay real

O Chromium headless no Linux não emula overlay: com `--hide-scrollbars` a faixa de 15px do gutter fica na cor da página, o que é artefato do modo. **Overlay real (Windows/macOS) não está comprovado por teste automatizado.** Inspeção manual: Windows com "Mostrar barras de rolagem sempre" desligado, Chrome/Edge em 1440px, conferir que o header cobre toda a largura útil, sem faixa lateral, antes e depois de rolar, nos dois temas.

## Prova mínima na UI real (header, hover, overlay)

Somente leitura, sem coleta, sem abrir dados privados: o script mede geometria e cores de interface e não lê valores de métricas. Substitua a URL pela do build real do responsável. Evidência a anexar (sanitizada): saída do script, SO/navegador e commit/snapshot do build.

```js
// node medir-ui.mjs  (usa o Playwright do repositório; Chromium com scrollbar clássica)
import { chromium } from '@playwright/test';
const URL = process.argv[2]; // ex.: http://127.0.0.1:<porta>/byetevinn/?area=activity&lang=en
const b = await chromium.launch({
  ignoreDefaultArgs: ['--hide-scrollbars'],
  args: ['--disable-features=OverlayScrollbar'],
});
const p = await b.newPage({ viewport: { width: 1440, height: 900 } });
await p.goto(URL);
await p.locator('main').waitFor();
await p.waitForTimeout(1500);
const m = await p.evaluate(() => {
  const h = document.querySelector('header').getBoundingClientRect();
  const c = document.querySelector('.recharts-tooltip-cursor');
  return {
    headerLeft: h.left,
    headerRight: h.right,
    clientWidth: document.documentElement.clientWidth,
    overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    scrollPadding: getComputedStyle(document.documentElement).scrollPaddingTop,
  };
});
console.log(JSON.stringify(m)); // esperado: headerLeft 0, headerRight == clientWidth, sem overflow
const box = await p.locator('.recharts-surface').first().boundingBox();
await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await p.waitForTimeout(300);
console.log(
  await p.evaluate(() => {
    const e = document.querySelector('.recharts-tooltip-cursor');
    return e ? { fill: getComputedStyle(e).fill, stroke: getComputedStyle(e).stroke } : null;
  }),
); // esperado: nunca rgb(204, 204, 204)
await b.close();
```

### Overlay nativo (manual, Windows)

1. Windows 11: Configurações → Acessibilidade → Efeitos visuais → ligar "Barras de rolagem sempre visíveis" **desligado** (overlay); Chrome/Edge atual.
2. Abrir o build real em 1440×900, áreas Visão geral e Atividade, tema claro e escuro.
3. Rolar a página: o fundo e a borda inferior do header devem cobrir toda a largura, sem faixa lateral nem recorte, antes e depois de rolar.
4. Passar o mouse sobre barras e linhas do gráfico: destaque discreto (nunca uma faixa clara opaca) e tooltip legível.
5. Registrar capturas sanitizadas (sem valores privados) e a versão do navegador.

## Smoke de UI real (executar pelo responsável do build real)

Ambiente real somente leitura, sem expor dados em PR/issue (evidência sanitizada: medidas e descrições, sem valores ou nomes privados).

- [ ] Seis áreas carregam sem erro de console; sem overflow horizontal em 360/768/1440.
- [ ] Oito KPIs: `n/d`, parcial e suprimido distintos de zero; valores longos sem quebrar o card nem truncar o título.
- [ ] Cobertura histórica parcial aparece como parcial/indisponível, nunca como zero ou total.
- [ ] Calendário: abrir em Overview, Atividade (principal, A e B), Histórico e Código nos cantos; limites mín./máx. do dataset; diário indisponível sinalizado.
- [ ] Atividade: seletores com ícones, comparação A/B sem inventar dados, gráfico/tabela com os mesmos valores.
- [ ] Export CSV/JSON apenas do permitido; arquivo sem campos privados; valores iguais à tabela.
- [ ] Header com scrollbar clássica e overlay (ver limitação), EN/PT, claro/escuro, teclado e foco.

Referências: #131, #134.
