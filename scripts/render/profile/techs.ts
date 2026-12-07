import type { ChipGlyph } from './glyphs.js';

export type Group = 'languages' | 'frontend' | 'backend' | 'gis' | 'ai' | 'devops';

export interface Tech {
  id: string;
  label: string;
  group: Group;
  /** Logo file; `dash:` = the dashboard's vendored Devicon catalogue, otherwise the profile's own vendored folder. */
  logo?: string;
  /** Single-colour Simple Icons logos have no fill of their own: the brand colour is applied here. */
  brand?: string;
  /** Semantic icon for chips without an authorised logo (never an invented logotype). */
  glyph?: ChipGlyph;
}

type Row = [id: string, label: string, logo?: string, brand?: string];
const rows = (group: Group, list: Row[]): Tech[] =>
  list.map(([id, label, logo, brand]) => ({
    id,
    label,
    group,
    ...(logo ? { logo } : {}),
    ...(brand ? { brand } : {}),
  }));
const withGlyph = (techs: Tech[], glyph: ChipGlyph): Tech[] =>
  techs.map((t) => (t.logo ? t : { ...t, glyph }));

/** Self-declared technologies and tools, grouped by area. Candidates without evidence stay out (see docs). */
export const TECHS: readonly Tech[] = [
  ...withGlyph(
    rows('languages', [
      ['typescript', 'TypeScript', 'dash:typescript'],
      ['javascript', 'JavaScript', 'dash:javascript'],
      ['python', 'Python', 'dash:python'],
      ['sql', 'SQL'],
      ['bash', 'Bash', 'dash:bash'],
      ['powershell', 'PowerShell', 'dash:powershell'],
      ['html', 'HTML5', 'dash:html'],
      ['css', 'CSS3', 'dash:css'],
    ]),
    'data',
  ),
  ...withGlyph(
    rows('frontend', [
      ['react', 'React', 'react-original'],
      ['nextjs', 'Next.js', 'nextjs-original'],
      ['vite', 'Vite', 'vitejs-original'],
      ['tailwind', 'Tailwind CSS', 'tailwindcss-original'],
      ['motion', 'Motion'],
      ['baseui', 'Base UI'],
      ['radix', 'Radix UI'],
      ['tanstack', 'TanStack Query'],
      ['hookform', 'React Hook Form'],
      ['storybook', 'Storybook', 'storybook-original'],
      ['recharts', 'Recharts'],
    ]),
    'component',
  ),
  ...withGlyph(
    rows('backend', [
      ['node', 'Node.js', 'nodejs-original'],
      ['express', 'Express', 'express-original'],
      ['fastify', 'Fastify', 'fastify-original'],
      ['django', 'Django', 'django-plain'],
      ['fastapi', 'FastAPI', 'fastapi-original'],
      ['postgres', 'PostgreSQL', 'postgresql-original'],
      ['sqlite', 'SQLite', 'sqlite-original'],
      ['redis', 'Redis', 'redis-original'],
      ['drizzle', 'Drizzle ORM'],
      ['prisma', 'Prisma', 'prisma-original'],
      ['sqlalchemy', 'SQLAlchemy', 'sqlalchemy-original'],
      ['bullmq', 'BullMQ'],
      ['betterauth', 'Better Auth'],
      ['socketio', 'Socket.IO', 'socketio-original'],
      ['rest', 'REST API'],
      ['openapi', 'OpenAPI', 'openapi-original'],
    ]),
    'plug',
  ),
  ...withGlyph(
    rows('gis', [
      ['arcgis', 'ArcGIS'],
      ['qgis', 'QGIS'],
      ['postgis', 'PostGIS'],
      ['maplibre', 'MapLibre'],
      ['leaflet', 'Leaflet'],
      ['gdal', 'GDAL'],
      ['geopandas', 'GeoPandas'],
      ['shapely', 'Shapely'],
      ['proj4', 'Proj4'],
      ['geojson', 'GeoJSON'],
    ]),
    'globe',
  ),
  ...withGlyph(
    rows('ai', [
      ['openai', 'OpenAI API'],
      ['claudecode', 'Claude Code', 'claude-original'],
      ['codex', 'Codex'],
      ['gemini', 'Gemini'],
      ['mcp', 'MCP'],
      ['multiagent', 'Multi-agent orchestration'],
      ['context', 'Context engineering'],
      ['prompt', 'Prompt engineering'],
      ['agentic', 'Agentic workflows'],
    ]),
    'sparkles',
  ),
  ...withGlyph(
    rows('devops', [
      ['docker', 'Docker', 'docker-original'],
      ['compose', 'Docker Compose'],
      ['linux', 'Linux', 'linux', '#FCC624'],
      ['wsl2', 'WSL2'],
      ['git', 'Git/GitHub', 'git-original'],
      ['actions', 'GitHub Actions', 'githubactions-original'],
      ['pnpm', 'pnpm', 'pnpm-original'],
      ['vitest', 'Vitest', 'vitest-original'],
      ['jest', 'Jest', 'jest-plain'],
      ['playwright', 'Playwright', 'playwright-original'],
      ['pytest', 'Pytest', 'pytest-original'],
      ['eslint', 'ESLint', 'eslint-original'],
      ['prettier', 'Prettier', 'prettier', '#F7B93E'],
      ['zod', 'Zod', 'zod', '#3E67B1'],
      ['pydantic', 'Pydantic'],
    ]),
    'terminal',
  ),
];
