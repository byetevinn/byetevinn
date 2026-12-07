import type { GlyphName } from './glyphs.js';
import type { Group } from './chips.js';
import type { Lang } from './svg-kit.js';

/** Single content source for the READMEs and the Pages portfolio prototype (no copy drift between them). */
export const PAGES_URL = 'https://byetevinn.github.io/byetevinn/';
/** Supplied explicitly by the owner; its destination is not verifiable without a LinkedIn login. */
export const LINKEDIN_URL = 'https://www.linkedin.com/in/stevan-santos-510851235/';
export const REPO_URL = 'https://github.com/byetevinn/byetevinn';
export const RAW_SVG = 'https://raw.githubusercontent.com/byetevinn/byetevinn/generated/svg/';

export const CTA_LABEL: Record<Lang, { dashboard: string; analytics: string }> = {
  en: { dashboard: 'Open the dashboard', analytics: 'Detailed analytics' },
  'pt-BR': { dashboard: 'Abrir o dashboard', analytics: 'Analytics detalhado' },
};

interface Copy {
  navLabel: string;
  intro: string;
  workH: string;
  work: [string, string, string][];
  specH: string;
  spec: { glyph: GlyphName; title: string; text: string }[];
  stackH: string;
  groups: Record<Group, string>;
  stackNote: string;
  ossH: string;
  oss: { glyph: GlyphName; name: string; href: string; text: string }[];
  anH: string;
  anNote: string;
  scope: string;
  linksH: string;
  altOverview: string;
  altStatus: string;
  altOther: string;
}

export const COPY: Record<Lang, Copy> = {
  en: {
    navLabel: 'Language',
    intro:
      'I build resilient software architectures, full-stack products, geospatial platforms and applied-AI engineering workflows.',
    workH: 'Current work',
    work: [
      ['Co-Founder', 'HIGGN', 'Co-founder'],
      ['Software Development', 'Added Today', 'Software development'],
    ],
    specH: 'Focus areas',
    spec: [
      {
        glyph: 'architecture',
        title: 'Software Engineering & Architecture',
        text: 'Modular, testable systems with explicit contracts and decisions on record.',
      },
      {
        glyph: 'fullstack',
        title: 'Full-Stack Development',
        text: 'Products from interface to data layer, with accessibility and performance in mind.',
      },
      {
        glyph: 'ai',
        title: 'Applied AI Engineering',
        text: 'Multi-agent orchestration, context engineering and agentic workflows for software delivery.',
      },
      { glyph: 'gis', title: 'GIS & Geoprocessing', text: 'Geospatial processing and platforms.' },
      {
        glyph: 'devops',
        title: 'DevOps & Automation',
        text: 'Containers, pipelines and repeatable delivery.',
      },
    ],
    stackH: 'Audited stack',
    groups: {
      languages: 'Languages',
      frontend: 'Frontend',
      backend: 'Backend & data',
      engineering: 'Engineering quality',
      devops: 'DevOps',
    },
    stackNote:
      'Technologies used in the repositories audited for this profile; logos belong to their owners.',
    ossH: 'Open source',
    oss: [
      {
        glyph: 'toolkit',
        name: 'SH Toolkit',
        href: 'https://github.com/byetevinn/shtoolkit',
        text: 'File-tree inspection, content extraction, token estimation and context utilities for development and Git workflows.',
      },
      {
        glyph: 'profile',
        name: 'Engineering Profile',
        href: 'https://github.com/byetevinn/byetevinn',
        text: 'This profile: collects aggregate public activity behind a privacy gate and renders the dashboard and SVGs you see here. MIT-licensed code you may read and reuse under the license; not packaged as an installable product.',
      },
    ],
    anH: 'Engineering Analytics',
    anNote: 'Compact view of recent activity, generated from approved public aggregates.',
    scope:
      'Scope: aggregates of the author’s own public repositories authorized for publication. Private activity is withheld, unavailable data is shown as unavailable, never as zero, and daily granularity is not published (monthly and yearly are).',
    linksH: 'Links',
    altOverview: 'Engineering activity indicators for the last 30 days',
    altStatus: 'Synchronization status',
    altOther: 'Português (BR): open the Portuguese version',
  },
  'pt-BR': {
    navLabel: 'Idioma',
    intro:
      'Construo arquiteturas de software resilientes, produtos full-stack, plataformas geoespaciais e workflows de engenharia com IA aplicada.',
    workH: 'Atuação profissional',
    work: [
      ['Co-Founder', 'HIGGN', 'Cofundador'],
      ['Desenvolvimento de software', 'Added Today', 'Desenvolvimento de software'],
    ],
    specH: 'Especialidades',
    spec: [
      {
        glyph: 'architecture',
        title: 'Engenharia e arquitetura de software',
        text: 'Sistemas modulares e testáveis, com contratos explícitos e decisões registradas.',
      },
      {
        glyph: 'fullstack',
        title: 'Desenvolvimento full-stack',
        text: 'Produtos da interface à camada de dados, com acessibilidade e desempenho.',
      },
      {
        glyph: 'ai',
        title: 'IA aplicada à engenharia',
        text: 'Orquestração multiagentes, engenharia de contexto e agentic workflows na entrega de software.',
      },
      {
        glyph: 'gis',
        title: 'GIS e geoprocessamento',
        text: 'Processamento e plataformas geoespaciais.',
      },
      {
        glyph: 'devops',
        title: 'DevOps e automação',
        text: 'Contêineres, pipelines e entrega repetível.',
      },
    ],
    stackH: 'Stack auditada',
    groups: {
      languages: 'Linguagens',
      frontend: 'Frontend',
      backend: 'Backend e dados',
      engineering: 'Qualidade de engenharia',
      devops: 'DevOps',
    },
    stackNote:
      'Tecnologias usadas nos repositórios auditados para este perfil; os logotipos pertencem aos seus titulares.',
    ossH: 'Open source',
    oss: [
      {
        glyph: 'toolkit',
        name: 'SH Toolkit',
        href: 'https://github.com/byetevinn/shtoolkit',
        text: 'Inspeção de árvores de arquivos, extração de conteúdo, estimativa de tokens e utilitários de contexto para desenvolvimento e workflows Git.',
      },
      {
        glyph: 'profile',
        name: 'Engineering Profile',
        href: 'https://github.com/byetevinn/byetevinn',
        text: 'Este perfil: coleta agregados da atividade pública atrás de um gate de privacidade e gera o dashboard e os SVGs exibidos aqui. Código sob licença MIT que pode ser lido e reutilizado conforme a licença; não é um produto instalável.',
      },
    ],
    anH: 'Engineering Analytics',
    anNote: 'Visão compacta da atividade recente, gerada a partir de agregados públicos aprovados.',
    scope:
      'Escopo: agregados dos repositórios públicos do próprio autor autorizados para publicação. A atividade privada não é publicada, dado indisponível aparece como indisponível, nunca como zero, e a granularidade diária não é publicada (mensal e anual são).',
    linksH: 'Links',
    altOverview: 'Indicadores de atividade de engenharia dos últimos 30 dias',
    altStatus: 'Estado da sincronização',
    altOther: 'English: abrir a versão em inglês',
  },
};
