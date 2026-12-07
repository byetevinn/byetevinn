import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { buildAssets, OUT } from './build-assets.js';
import { analyticsReadme, profileReadme } from './readmes.js';

/** `pnpm render:profile` — regenerates the Engineering Premium preview (assets, 4 READMEs, Pages prototype). */
const write = (rel: string, s: string) => {
  const f = resolve(OUT, rel);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, s, 'utf8');
};
const assets = buildAssets();
write('README.md', profileReadme('en'));
write('README.pt-BR.md', profileReadme('pt-BR'));
write('analytics/README.md', analyticsReadme('en'));
write('analytics/README.pt-BR.md', analyticsReadme('pt-BR'));
console.log(`profile preview: ${assets} assets, 4 READMEs -> ${OUT}`);
