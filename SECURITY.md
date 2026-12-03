# Política de segurança

## Reportar vulnerabilidades

Use o **reporte privado de vulnerabilidades** do GitHub: aba _Security → Report a vulnerability_ deste repositório. Não abra issues públicas nem publique tokens, dados privados ou provas de conceito com dados reais.

## Escopo

Vazamento de dados privados no dataset público, exposição de secrets, workflows com permissões excessivas, execução de código não confiável com credenciais.

## Práticas

Permissões mínimas por job, Actions de terceiros fixadas por SHA, gate de privacidade fail-closed e separação entre CI sem secrets e sincronização privilegiada (`docs/decisions/0005-ci-e-execucao-privilegiada.md`, `docs/security/auth.md`).

## Suporte

Mantido por uma pessoa, em regime de melhor esforço. Somente a `main` é suportada.
