import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const rootPkg = JSON.parse(
  readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8'),
) as { version?: string };
const appVersion = typeof rootPkg.version === 'string' ? rootPkg.version : '0.0.0';
const rawSha = process.env['VITE_APP_BUILD_SHA'] ?? process.env['GITHUB_SHA'] ?? '';
const appBuildSha = /^[0-9a-f]{7,40}$/i.test(rawSha) ? rawSha.slice(0, 7) : '';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  base: process.env['VITE_BASE_PATH'] ?? '/byetevinn/',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
    __APP_BUILD_SHA__: JSON.stringify(appBuildSha),
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom'],
          charts: ['recharts'],
          i18n: ['i18next', 'react-i18next'],
        },
      },
    },
  },
});
