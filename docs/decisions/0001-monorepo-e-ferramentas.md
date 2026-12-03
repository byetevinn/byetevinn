# ADR 0001 — Monorepo pnpm e ferramentas base

- Status: aceito (parcial; ADRs de persistência e privacidade seguem em #4)
- Contexto: perfil público com coletor, motor de métricas e dashboard.
- Decisão: pnpm Workspaces (`apps/*`, `packages/*`); TypeScript 5.9 strict (limite do typescript-eslint, que ainda não suporta TS 7); Vitest; ESLint flat config; Prettier; Husky + Commitlint; scripts de verificação em TypeScript (`tsx`).
- Consequências: pacotes compartilhados só por necessidade; `pnpm check` é a CI local obrigatória.
