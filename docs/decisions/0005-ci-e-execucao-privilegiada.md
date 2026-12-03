# ADR 0005 — CI sem secrets x execução privilegiada

- CI de PR (`pull_request`): sem secrets, permissões `contents: read`, executa `pnpm check`.
- Sincronização (`schedule`/`workflow_dispatch`): única com secrets; roda somente da `main`; nunca executa código de PR de forks ou não confiável (proibido `pull_request_target` com checkout do PR).
- Permissões mínimas por job; Actions de terceiros fixadas por SHA; credenciais separadas para leitura, estado privado e publicação (ver `docs/security/auth.md`).
