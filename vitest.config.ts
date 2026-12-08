import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

const src = (p: string): string => fileURLToPath(new URL(p, import.meta.url));

// Tests run against sources (fast, no build needed); `pnpm verify:build` validates the
// real dist artifacts and cross-workspace resolution separately.
export default defineConfig({
  resolve: {
    alias: [
      {
        find: '@byetevinn/contracts/fixtures',
        replacement: src('packages/contracts/src/fixtures/index.ts'),
      },
      {
        find: /^@byetevinn\/(contracts|core|privacy|github-client|collection|storage|metrics|i18n|design|svg-renderer)$/,
        replacement: src('packages/$1/src/index.ts'),
      },
    ],
  },
  test: {
    include: ['{apps,packages,scripts}/**/*.test.{ts,tsx}'],
    maxWorkers: process.env['CI'] ? 2 : 4,
  },
});
