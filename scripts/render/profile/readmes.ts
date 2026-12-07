import { LINKS } from './chips.js';
import { TECHS, type Group } from './techs.js';
import { HERO_ALT } from './hero-alt.js';
import { ANALYTICS } from './analytics-copy.js';
import { COPY, LINKEDIN_URL, PAGES_URL, RAW_SVG, REPO_URL, CTA_LABEL } from './content.js';
import { LANG_LABEL } from './pills.js';
import type { Lang } from './svg-kit.js';

const FILE: Record<Lang, string> = { en: 'README.md', 'pt-BR': 'README.pt-BR.md' };
const GROUP_ORDER: Group[] = ['languages', 'frontend', 'backend', 'gis', 'ai', 'devops'];

interface Pic {
  src: (theme: 'light' | 'dark') => string;
  alt: string;
  width?: number | string;
}

/** `<picture>` with a dark source and a light default: the only theme mechanism GitHub honours. */
const pic = ({ src, alt, width }: Pic): string =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="${src('dark')}"><img alt="${alt}" src="${src('light')}"${width ? ` width="${width}"` : ''}></picture>`;

const themed = (dir: string, name: string) => (t: 'light' | 'dark') =>
  `${dir}/${name.replace('{t}', t)}`;

/**
 * Language switch: two adjacent, separately clickable segments (flag + label) aligned right above the hero. The
 * current one is marked by check, weight and tint (not colour alone) and is not a link; the other is a real link.
 */
function langNav(lang: Lang, assets: string): string {
  const seg = (l: Lang): string => {
    const active = l === lang;
    const img = pic({
      src: themed(`${assets}/lang`, `lang-${l}-${active ? 'active' : 'idle'}.{t}.svg`),
      alt: active
        ? `${LANG_LABEL[l]} (${lang === 'en' ? 'current language' : 'idioma atual'})`
        : COPY[lang].altOther,
    });
    return active ? img : `<a href="${FILE[l]}">${img}</a>`;
  };
  return `<div align="right">${seg('en')}${seg('pt-BR')}</div>`;
}

/** Company name as a link with a discreet external-link icon (inside the anchor). GitHub strips `target`: no new tab. */
const extLink = (label: string, href: string, alt: string, assets: string): string =>
  `<a href="${href}"><strong>${label}</strong>&nbsp;${pic({ src: themed(`${assets}/icons`, 'external-link.{t}.svg'), alt, width: 14 })}</a>`;

function chips(group: Group, assets: string): string {
  return TECHS.filter((t) => t.group === group)
    .map((t) => pic({ src: themed(`${assets}/chips`, `${t.id}.{t}.svg`), alt: t.label }))
    .join(' ');
}

const glyph = (assets: string, name: string): string =>
  `<img src="${assets}/glyphs/${name}.svg" width="24" height="24" alt="">`;

/** Hero: wide on desktop, compact (larger type) on phones; dark/light by `prefers-color-scheme`. */
function heroPicture(lang: Lang, assets: string): string {
  const f = (name: string, t: string) => `${assets}/hero/${name}.${lang}.${t}.svg`;
  return (
    `<picture>` +
    `<source media="(max-width: 600px) and (prefers-color-scheme: dark)" srcset="${f('hero-compact', 'dark')}">` +
    `<source media="(max-width: 600px)" srcset="${f('hero-compact', 'light')}">` +
    `<source media="(prefers-color-scheme: dark)" srcset="${f('hero', 'dark')}">` +
    `<img alt="${HERO_ALT[lang]}" src="${f('hero', 'light')}" width="100%"></picture>`
  );
}

export function profileReadme(lang: Lang): string {
  const c = COPY[lang];
  const assets = 'assets';
  const dash = `${PAGES_URL}?lang=${lang}`;
  const raw = (n: string) => (t: 'light' | 'dark') => `${RAW_SVG}${n}.${lang}.${t}.svg`;
  const href: Record<(typeof LINKS)[number]['id'], string> = {
    linkedin: LINKEDIN_URL,
    github: 'https://github.com/byetevinn',
    analytics: dash,
  };
  const links = LINKS.map(
    (l) =>
      `<a href="${href[l.id]}">${pic({ src: themed(`${assets}/links`, `${l.id}.{t}.svg`), alt: l.label })}</a>`,
  ).join('&ensp;');
  return (
    [
      langNav(lang, assets),
      heroPicture(lang, assets),
      `**${c.role}** · ${c.intro}`,
      `<div align="center">${links}</div>`,
      `## ${c.workH}\n\n${c.work.map((w) => `- **${w.role}** · ${extLink(w.org, w.href, c.extLink, assets)}`).join('\n')}`,
      `## ${c.specH}\n\n${c.spec.map((s) => `${glyph(assets, s.glyph)}&nbsp;**${s.title}**<br>${s.text}`).join('\n\n')}`,
      `## ${c.stackH}\n\n${GROUP_ORDER.map((g) => `**${c.groups[g]}**\n\n${chips(g, assets)}`).join('\n\n')}\n\n<sub>${c.stackNote}</sub>`,
      `## ${c.ossH}\n\n${c.oss.map((o) => `${glyph(assets, o.glyph)}&nbsp;**[${o.name}](${o.href})**<br>${o.text}`).join('\n\n')}`,
      `## ${c.anH}\n\n${c.anNote}\n\n${pic({ src: raw('overview'), alt: c.altOverview })}\n\n${pic({ src: raw('status'), alt: c.altStatus })}\n\n<sub>${c.scope}</sub>`,
    ].join('\n\n') + '\n'
  );
}

export function analyticsReadme(lang: Lang): string {
  const a = ANALYTICS[lang];
  const c = COPY[lang];
  const assets = '../assets';
  const raw = (n: string) => (t: 'light' | 'dark') => `${RAW_SVG}${n}.${lang}.${t}.svg`;
  const dash = `${PAGES_URL}?area=activity&lang=${lang}`;
  const cta = `<a href="${dash}">${pic({ src: themed(`${assets}/cta`, `dashboard.${lang}.{t}.svg`), alt: CTA_LABEL[lang].dashboard })}</a>`;
  return (
    [
      langNav(lang, assets),
      pic({
        src: themed(`${assets}/strip`, `analytics-strip.${lang}.{t}.svg`),
        alt: ANALYTICS[lang].title,
        width: '100%',
      }),
      `# ${a.title}`,
      `[← ${a.back}](../${FILE[lang]}) · ${cta}`,
      `## ${a.contextH}\n\n${a.context}`,
      `## ${a.scopeH}\n\n| | |\n|---|---|\n${a.scopeRows.map(([k, v]) => `| **${k}** | ${v} |`).join('\n')}`,
      `## ${a.recentH}\n\n${pic({ src: raw('overview'), alt: c.altOverview })}`,
      `## ${a.monthlyH}\n\n${pic({ src: raw('monthly'), alt: a.altMonthly })}`,
      `## ${a.detailH}\n\n${a.detailIntro}\n\n${a.detail.map((d) => `- ${d}`).join('\n')}\n\n${pic({ src: raw('analytics'), alt: a.altDetail })}`,
      `## ${a.methodH}\n\n${a.method.map((m) => `- ${m}`).join('\n')}\n\n${pic({ src: raw('status'), alt: c.altStatus })}`,
      `<sub>${lang === 'en' ? 'Repository' : 'Repositório'}: [${REPO_URL.replace('https://', '')}](${REPO_URL})</sub>`,
    ].join('\n\n') + '\n'
  );
}
