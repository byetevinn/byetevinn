# ADR 0001 — Monorepo pnpm e ferramentas base

- Status: aceito (parcial; ADRs de persistência e privacidade seguem em #4)
- Contexto: perfil público com coletor, motor de métricas e dashboard.
- Decisão: pnpm Workspaces (`apps/*`, `packages/*`); TypeScript strict (5.9 inicialmente; 6.0 após validação do PR #38; 7.x não suportada pelo typescript-eslint); Vitest; ESLint flat config; Prettier; Husky + Commitlint; scripts de verificação em TypeScript (`tsx`).
- Consequências: pacotes compartilhados só por necessidade; `pnpm check` é a CI local obrigatória.
