# Autenticação e permissões (issue #7)

Nenhum token é criado em nome do mantenedor; valores de secrets nunca entram no repositório, issues, PRs ou logs.

## Identidades (separadas por responsabilidade)

| Secret (nome)                         | Finalidade                     | Permissões mínimas                                                                                                                                       | Rotação   |
| ------------------------------------- | ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `METRICS_READ_TOKEN`                  | Leitura das fontes autorizadas | Fine-grained PAT ou GitHub App: `Metadata`, `Contents: read`, `Pull requests: read`, `Issues: read` apenas nos repositórios autorizados; nenhuma escrita | ≤ 90 dias |
| `METRICS_STATE_TOKEN`                 | Ler/gravar estado privado      | `Contents: write` somente no repositório privado de estado                                                                                               | ≤ 90 dias |
| `GITHUB_TOKEN` (do job de publicação) | Publicar na `generated`        | `contents: write` somente nesse job                                                                                                                      | efêmero   |

Restrições de organização (aprovação de PAT/App, SSO) são mapeadas por proprietário antes da ativação; o que a organização bloquear fica registrado como cobertura indisponível, não contornado.

## Regras

1. **Modo público (padrão):** sem credenciais, apenas dados públicos. A coleta privada só é ativada após autorização explícita do mantenedor de **coleta** e de **divulgação agregada** (registrada em `docs/privacy.md`).
2. Credenciais de leitura nunca têm escrita nas fontes.
3. Sincronização é o único workflow com secrets e nunca roda código de PR não confiável (ADR 0005).
4. **Revogação:** revogar o token no GitHub → próxima execução falha (401/403) → pipeline preserva o último snapshot válido e marca `status: degraded`; substituir o secret e reexecutar.
5. Expiração: o `doctor` (futuro) alerta quando o token está perto de expirar sem expor o valor.

## Configuração manual (mantenedor)

Criar os secrets em _Settings → Secrets and variables → Actions_ com os nomes acima, após aprovar o escopo de cada fonte. Nada disso foi ativado.

## Pendente

- [ ] Autorização explícita de coleta/divulgação (bloqueio do mantenedor).
- [ ] Validação com permissões insuficientes/expiração/revogação (precisa do cliente de #10).
