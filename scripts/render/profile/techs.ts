export type Group = 'languages' | 'frontend' | 'backend' | 'gis' | 'ai' | 'devops';

export interface Tech {
  id: string;
  label: string;
  group: Group;
  /** Logo file; `dash:` = the dashboard's vendored Devicon catalogue, otherwise the profile's own vendored folder. */
  logo?: string;
  /** Single-colour Simple Icons logos have no fill of their own: the brand colour is applied here. */
  brand?: string;
  /** Crop of the official logo (viewBox only; the file stays unmodified), e.g. the symbol of a wordmark. */
  viewBox?: string;
  /** Lucide (ISC) icon for chips with no logo whose licence/source was verified: a semantic fallback, never a brand. */
  glyph?: string;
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

/** One distinct Lucide icon per logo-less chip (no per-category repetition; asserted by tests). */
export const FALLBACK_ICONS: Record<string, string> = {
  sql: 'database',
  recharts: 'chart-no-axes-combined',
  bullmq: 'list-ordered',
  rest: 'arrow-left-right',
  shapely: 'shapes',
  geojson: 'braces',
  compose: 'boxes',
  multiagent: 'network',
  context: 'brain',
  prompt: 'message-square-code',
  agentic: 'workflow',
  wsl2: 'terminal',
};

/** Self-declared technologies and tools, grouped by area. Candidates without evidence stay out (see docs). */
/** Crops (viewBox) for logos whose official file is a wordmark; the symbol alone stays legible at 16 px. */
const CROPS: Record<string, string> = { proj4: '71 6.1 37.3 31.3' };

const BASE: Tech[] = [
  ...rows('languages', [
    ['typescript', 'TypeScript', 'dash:typescript'],
    ['javascript', 'JavaScript', 'dash:javascript'],
    ['python', 'Python', 'dash:python'],
    ['sql', 'SQL'],
    ['bash', 'Bash', 'dash:bash'],
    ['powershell', 'PowerShell', 'dash:powershell'],
    ['html', 'HTML5', 'dash:html'],
    ['css', 'CSS3', 'dash:css'],
  ]),
  ...rows('frontend', [
    ['react', 'React', 'react-original'],
    ['nextjs', 'Next.js', 'nextjs-original'],
    ['vite', 'Vite', 'vitejs-original'],
    ['tailwind', 'Tailwind CSS', 'tailwindcss-original'],
    ['motion', 'Motion', 'motion-original'],
    ['baseui', 'Base UI', 'si-baseui', '#1a1a1a'],
    ['radix', 'Radix UI', 'si-radixui', '#161618'],
    ['tanstack', 'TanStack Query', 'si-tanstack', '#44403c'],
    ['hookform', 'React Hook Form', 'si-reacthookform', '#B0245B'],
    ['storybook', 'Storybook', 'storybook-original'],
    ['recharts', 'Recharts'],
  ]),
  ...rows('backend', [
    ['node', 'Node.js', 'nodejs-original'],
    ['express', 'Express', 'express-original'],
    ['fastify', 'Fastify', 'fastify-original'],
    ['django', 'Django', 'django-plain'],
    ['fastapi', 'FastAPI', 'fastapi-original'],
    ['postgres', 'PostgreSQL', 'postgresql-original'],
    ['sqlite', 'SQLite', 'sqlite-original'],
    ['redis', 'Redis', 'redis-original'],
    ['drizzle', 'Drizzle ORM', 'si-drizzle', '#1b1f0c'],
    ['prisma', 'Prisma', 'prisma-original'],
    ['sqlalchemy', 'SQLAlchemy', 'sqlalchemy-original'],
    ['bullmq', 'BullMQ'],
    ['betterauth', 'Better Auth', 'si-betterauth', '#111111'],
    ['socketio', 'Socket.IO', 'socketio-original'],
    ['rest', 'REST API'],
    ['openapi', 'OpenAPI', 'openapi-original'],
  ]),
  ...rows('gis', [
    ['arcgis', 'ArcGIS', 'si-arcgis', '#2C7AC3'],
    ['qgis', 'QGIS', 'si-qgis', '#589632'],
    ['postgis', 'PostGIS', 'postgis-stock-globe-120.gif'],
    ['maplibre', 'MapLibre', 'si-maplibre', '#396CB2'],
    ['leaflet', 'Leaflet', 'si-leaflet', '#199900'],
    ['gdal', 'GDAL', 'si-gdal', '#3f8a3b'],
    ['geopandas', 'GeoPandas', 'si-geopandas', '#139C5A'],
    ['shapely', 'Shapely'],
    ['proj4', 'Proj4', 'proj-logo'],
    ['geojson', 'GeoJSON'],
  ]),
  ...rows('ai', [
    ['openai', 'OpenAI API', 'openai-lobehub', '#000000'],
    ['claudecode', 'Claude Code', 'claude-original'],
    ['codex', 'Codex', 'openai-lobehub', '#000000'],
    ['gemini', 'Gemini', 'si-googlegemini', '#8E75B2'],
    ['mcp', 'MCP', 'si-modelcontextprotocol', '#000000'],
    ['multiagent', 'Multi-agent orchestration'],
    ['context', 'Context engineering'],
    ['prompt', 'Prompt engineering'],
    ['agentic', 'Agentic workflows'],
  ]),
  ...rows('devops', [
    ['docker', 'Docker', 'docker-original'],
    ['compose', 'Docker Compose'],
    ['linux', 'Linux', 'linux', '#2b2b2b'],
    ['wsl2', 'WSL2'],
    ['git', 'Git/GitHub', 'git-original'],
    ['actions', 'GitHub Actions', 'githubactions-original'],
    ['pnpm', 'pnpm', 'pnpm-original'],
    ['vitest', 'Vitest', 'vitest-original'],
    ['jest', 'Jest', 'jest-plain'],
    ['playwright', 'Playwright', 'playwright-original'],
    ['pytest', 'Pytest', 'pytest-original'],
    ['eslint', 'ESLint', 'eslint-original'],
    ['prettier', 'Prettier', 'prettier', '#B7791F'],
    ['zod', 'Zod', 'zod', '#3E67B1'],
    ['pydantic', 'Pydantic', 'si-pydantic', '#E92063'],
  ]),
];

export const TECHS: readonly Tech[] = BASE.map((t) => {
  const glyph = t.logo ? undefined : FALLBACK_ICONS[t.id];
  const viewBox = CROPS[t.id];
  return { ...t, ...(glyph && { glyph }), ...(viewBox && { viewBox }) };
});
