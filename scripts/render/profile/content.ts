import type { GlyphName } from './glyphs.js';
import type { Group } from './techs.js';
import type { Lang } from './svg-kit.js';

/** Single content source for the READMEs and the Pages portfolio prototype (no copy drift between them). */
export const PAGES_URL = 'https://byetevinn.github.io/byetevinn/';
/** Confirmed expressly by the maintainer (B18.5); not verified by an automated login. */
export const LINKEDIN_URL = 'https://www.linkedin.com/in/stevansantos/';
/** Company sites confirmed by the maintainer (same HIGGN /pt/ page in both languages). */
export const HIGGN_URL = 'https://higgn.com/pt/';
export const ADDED_TODAY_URL = 'https://www.added.today/';
export const REPO_URL = 'https://github.com/byetevinn/byetevinn';
export const RAW_SVG = 'https://raw.githubusercontent.com/byetevinn/byetevinn/generated/svg/';

export const CTA_LABEL: Record<Lang, { dashboard: string; analytics: string }> = {
  en: { dashboard: 'Open the dashboard', analytics: 'Detailed analytics' },
  'pt-BR': { dashboard: 'Abrir o dashboard', analytics: 'Analytics detalhado' },
};

interface Copy {
  role: string;
  intro: string;
  workH: string;
  work: { role: string; org: string; href: string }[];
  extLink: string;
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
    role: 'Software Engineer & Tech Entrepreneur',
    intro:
      'I build resilient software architectures, full-stack products, geospatial platforms and applied-AI engineering workflows.',
    workH: 'Current work',
    work: [
      { role: 'Co-Founder & Tech Lead', org: 'HIGGN', href: HIGGN_URL },
      { role: 'Software & Product Engineer', org: 'Added Today', href: ADDED_TODAY_URL },
    ],
    extLink: 'external link',
    specH: 'Focus areas',
    spec: [
      {
        glyph: 'architecture',
        title: 'Software Engineering & Architecture',
        text: 'Modular, testable systems: explicit contracts, monorepos, distributed systems, security, scalability and maintainability.',
      },
      {
        glyph: 'fullstack',
        title: 'Full-Stack Development',
        text: 'Interfaces, APIs, authentication, business rules and persistence for SaaS products and dashboards.',
      },
      {
        glyph: 'ai',
        title: 'AI Engineering',
        text: 'LLMs, multi-agent workflows and MCP, with context engineering, automation and validation.',
      },
      {
        glyph: 'gis',
        title: 'GIS & Geospatial Engineering',
        text: 'Maps, territorial and environmental analysis, processing and integration of georeferenced data.',
      },
      {
        glyph: 'data',
        title: 'Data Engineering & Integrations',
        text: 'Data modelling, pipelines, ingestion, transformation and external APIs.',
      },
      {
        glyph: 'devops',
        title: 'DevOps & Automation',
        text: 'Containers, CI/CD, testing, environments and governance.',
      },
      {
        glyph: 'product',
        title: 'Product Engineering & Entrepreneurship',
        text: 'Concept, prototyping, MVPs and product evolution.',
      },
    ],
    stackH: 'Technology Stack & Tools',
    groups: {
      languages: 'Languages',
      frontend: 'Frontend',
      backend: 'Backend, data & integrations',
      gis: 'GIS & geospatial',
      ai: 'AI & agentic workflows',
      devops: 'DevOps & quality',
    },
    stackNote:
      'Technologies, tools and practices I work with, self-declared and grouped by area; no proficiency level is implied. Logos belong to their owners.',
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
    role: 'Engenheiro de Software e Empreendedor de Tecnologia',
    intro:
      'Construo arquiteturas de software resilientes, produtos full-stack, plataformas geoespaciais e workflows de engenharia com IA aplicada.',
    workH: 'Atuação profissional',
    work: [
      { role: 'Cofundador e Tech Lead', org: 'HIGGN', href: HIGGN_URL },
      { role: 'Engenharia de Software e Produto', org: 'Added Today', href: ADDED_TODAY_URL },
    ],
    extLink: 'link externo',
    specH: 'Especialidades',
    spec: [
      {
        glyph: 'architecture',
        title: 'Engenharia e arquitetura de software',
        text: 'Sistemas modulares e testáveis: contratos explícitos, monorepos, sistemas distribuídos, segurança, escalabilidade e manutenção.',
      },
      {
        glyph: 'fullstack',
        title: 'Desenvolvimento full-stack',
        text: 'Interfaces, APIs, autenticação, regras de negócio e persistência para produtos SaaS e dashboards.',
      },
      {
        glyph: 'ai',
        title: 'Engenharia de IA',
        text: 'LLMs, workflows multiagentes e MCP, com engenharia de contexto, automação e validação.',
      },
      {
        glyph: 'gis',
        title: 'GIS e engenharia geoespacial',
        text: 'Mapas, análise territorial e ambiental, processamento e integração de bases georreferenciadas.',
      },
      {
        glyph: 'data',
        title: 'Engenharia de dados e integrações',
        text: 'Modelagem de dados, pipelines, ingestão, transformação e APIs externas.',
      },
      {
        glyph: 'devops',
        title: 'DevOps e automação',
        text: 'Contêineres, CI/CD, testes, ambientes e governança.',
      },
      {
        glyph: 'product',
        title: 'Engenharia de produtos e empreendedorismo',
        text: 'Concepção, prototipagem, MVPs e evolução de produtos.',
      },
    ],
    stackH: 'Tecnologias e ferramentas',
    groups: {
      languages: 'Linguagens',
      frontend: 'Frontend',
      backend: 'Backend, dados e integrações',
      gis: 'GIS e geoespacial',
      ai: 'IA e agentic workflows',
      devops: 'DevOps e qualidade',
    },
    stackNote:
      'Tecnologias, ferramentas e práticas com as quais trabalho, autodeclaradas e agrupadas por área; nenhum nível de proficiência é implícito. Os logotipos pertencem aos seus titulares.',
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
