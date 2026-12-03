import { PALETTES, type Palette, type Theme } from '@byetevinn/design';

export interface Ctx {
  p: Palette;
  theme: Theme;
}

export const ctxOf = (theme: Theme): Ctx => ({ p: PALETTES[theme], theme });
