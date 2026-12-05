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

1. **Modo público (padrão):** sem credenciais, apenas dados públicos. A coleta privada só é ativada após autorização explícita do mantenedor de **coleta** e de **divulgação agregada** (registrada em `docs/security/privacy.md`).
2. Credenciais de leitura nunca têm escrita nas fontes.
3. Sincronização é o único workflow com secrets e nunca roda código de PR não confiável (ADR 0005).
4. **Revogação:** revogar o token no GitHub → próxima execução falha (401/403) → pipeline preserva o último snapshot válido e marca `status: degraded`; substituir o secret e reexecutar.
5. Expiração: o `doctor` (futuro) alerta quando o token está perto de expirar sem expor o valor.

## Configuração manual (mantenedor)

Criar os secrets em _Settings → Secrets and variables → Actions_ com os nomes acima, após aprovar o escopo de cada fonte. Nada disso foi ativado.

## Pendente

- [x] Autorização explícita de coleta própria e divulgação agregada registrada pelo mantenedor em 05/12/2026 (ver `docs/security/privacy.md` e `#7`).
- [x] Validação com permissões insuficientes/expiração/revogação (PRs #44, #46).
- [ ] Configuração manual dos secrets de produção (`METRICS_READ_TOKEN`, `METRICS_STATE_TOKEN`) e ativação de cron/Pages na Wave 04 (#29/#30).

## Identidade-alvo x identidade autenticada

- A **identidade-alvo** (`byetevinn` por padrão, configurável) define de quem são as métricas. A **identidade autenticada** é só a dona da credencial e nunca substitui a alvo: se o usuário-alvo não existir ou divergir, a coleta falha (`IdentityError`) em vez de usar `viewer`.
- Credencial do próprio alvo (`accessMode: self`): contagem restrita anônima disponível. Credencial de outra identidade (`other`): somente dados públicos do alvo; a contagem restrita fica **indisponível** (`null`, nunca zero).
- A API GraphQL exige credencial: sem token (modo público) as contribuições oficiais ficam indisponíveis e a cobertura registra isso. A coleta REST pública segue possível.
- Um token fine-grained não herda acesso a organizações sem aprovação; fontes bloqueadas aparecem como lacuna de cobertura, não como zero.

## Modo ao vivo do pipeline

`pnpm metrics:sync` sem `--fixtures` lê `authorization.json` no estado privado (`.private-state/`, git-ignored). A ferramenta **nunca o cria**: é do mantenedor. Campos: `login`, `emails`, `excludedLogins`, `authorized` (autorização explícita de divulgação), `officialAggregate` (`withheld` por padrão; `acknowledged` reconhece que o calendário oficial pode incluir fontes cuja origem a API não delimita — sem isso `official:<login>` nunca é divulgado), `collect[]` e `disclose[]` (`repo:<id>` e `official:<login>`), `baselines` (visibilidade e dono sob os quais cada divulgação foi autorizada). Token de leitura via `GITHUB_TOKEN`/`METRICS_READ_TOKEN`. Ausência de arquivo, de token ou de autorização bloqueia a execução (código 3). Mudança de visibilidade ou de dono suspende a divulgação da fonte até nova autorização; uma fonte nova acessível nunca é coletada nem divulgada automaticamente. Nenhuma credencial é pedida em issues/PRs/logs.

### Campos opcionais do `authorization.json` (F19/#12)

- `gitPaths`: `{ "repo:<id>": "/caminho/absoluto/do/clone" }`. Clones locais **autorizados** usados como fallback para diffs que a API não lista por completo (truncados/acima de 3000 arquivos). Só vale para fontes em `collect`; execução sem shell, SHA validado, tempo e saída limitados, sem rede; caminhos nunca são registrados ou publicados.
- `branches`: branches adicionais autorizadas além da padrão (deduplicadas por SHA). Sem esta lista a cobertura de commits é **somente a branch padrão** e deve ser lida assim.
