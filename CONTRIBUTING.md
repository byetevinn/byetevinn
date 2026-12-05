# Contribuindo

Leia `AGENTS.md` antes de qualquer alteração: ele define idiomas, commits, branches, limites de linhas, privacidade e Definition of Done.

## Setup

Node 22.16+ (`.nvmrc`), pnpm 10. Detalhes em `docs/guides/setup.md`.

```
pnpm install --frozen-lockfile
pnpm check
```

## Fluxo

1. Escolha ou abra uma issue (template em `.github/ISSUE_TEMPLATE/`).
2. Crie uma branch em inglês (`feat/…`, `fix/…`, `docs/…`).
3. Commits no formato `tipo(escopo): descrição em português` (Commitlint valida).
4. Rode `pnpm check`. Abra o PR com o template preenchido; marque apenas o que foi comprovado.
5. Integração por squash após checks aprovados.

## Regras

- Código ≤ 300 linhas por arquivo (testes ≤ 400), TypeScript strict, sem `any` injustificado.
- Nunca inclua tokens, dados privados, nomes de repositórios privados ou respostas brutas de APIs em código, issues, PRs, logs ou fixtures.
- Dependências novas só com justificativa (ADR).

## Métricas e limitações

As métricas são indicadores de atividade agregados e não medem qualidade ou esforço humano. Detalhes de metodologia em `docs/data/metrics.md` (em construção).

## Manutenção e suporte

Projeto mantido por uma pessoa, em regime de melhor esforço, com agentes automatizados autorizados a integrar PRs que passem em `pnpm check` e na CI. Issues e PRs são respondidos sem prazo garantido. Somente a `main` é suportada. Dependências são atualizadas semanalmente pelo Dependabot, com revisão de compatibilidade (`AGENTS.md`, seção 15).

## Divulgação de métricas

O dashboard e os READMEs publicam apenas agregados autorizados. Métricas de atividade não medem qualidade nem esforço humano. Fontes privadas só entram com autorização explícita de coleta e de divulgação (`docs/security/privacy.md`).

## Licença

O código e a documentação originais são licenciados sob [MIT](LICENSE). Marcas, logotipos de terceiros, dependências e dados não são licenciados por esse arquivo; veja [ativos de terceiros](docs/governance/third-party-assets.md). Ao contribuir, você concorda que sua contribuição seja licenciada sob a MIT.
