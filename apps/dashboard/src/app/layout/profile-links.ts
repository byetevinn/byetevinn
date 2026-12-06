import type { Lang } from '../../shared/i18n/i18n.js';

const REPO = 'https://github.com/byetevinn/byetevinn';

/** README links in the interface language (EN = repository default view, PT-BR = explicit file). */
export function profileLinks(lang: Lang): { profile: string; analytics: string } {
  return lang === 'pt-BR'
    ? {
        profile: `${REPO}/blob/main/README.pt-BR.md`,
        analytics: `${REPO}/blob/main/analytics/README.pt-BR.md`,
      }
    : { profile: `${REPO}#readme`, analytics: `${REPO}/blob/main/analytics/README.md` };
}
