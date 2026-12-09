# Cutover controlado e operação N3 — v0.9.0 (#249)

> Documento preparatório da A20.07 (#249). **Nenhuma etapa N3 é executada automaticamente**: habilitação de escritor de produção, push na branch `generated`, ativação do timer WSL e publicação da release `v0.9.0` exigem autorização explícita da orquestração/mantenedor.

## 1. Pré-condições (antes do gate N3)

1. PR `#300` (`#247`) e PR `#301` (`#248`) integrados na `main` com CI obrigatória verde.
2. Validação combinada `#247 + #248` aprovada e execução privada isolada real com credenciais autorizadas concluída.
3. Ambiente privado do mantenedor provisionado fora do repositório público:
   - `authorization.json` válido (escopo mínimo autorizado).
   - `GITHUB_TOKEN` / `METRICS_READ_TOKEN` (leitura mínima) e `BYETEVINN_SEAL_KEY` (≥ 32 caracteres).
   - Diretório privado de estado com clone do repositório privado auxiliar (`main`).

## 2. Separação de provas: pré-N3 vs pós-N3

| Escopo                       | Comprovado pré-N3 (isolado/sintético)                                                                             | Pendente de gate N3 (produção real)                                                |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Integridade e filas duráveis | Snapshot `VACUUM INTO` G3 (`488` arquivos, `code-enrichment.json` + `recovery/*`), `createBackup`/`restoreBackup` | Backup pré-cutover do estado privado remoto real                                   |
| Privacidade acumulada        | `disclosure-history.json`, cenário A→B→C, fallback `complete: false`, `ApprovedDataset` + HMAC                    | Reconciliação com `disclosed.json` remoto real e `publish:run` na `generated`      |
| Sincronização incremental    | Overlap `48h`, reconciliação `7d` por par `(coletor, fonte)`, cursor estagnado, retomada                          | Execução real autenticada 5 min + medição de latência, cotas e recuperação         |
| Escritor único global        | `flock` WSL, `acquireLock` (geraçoes/TTL), `git push` fast-forward CAS, `runPublisher` `stale-base`               | Alternância real WSL ↔ Actions (`private-collect-publish.yml`)                     |
| Software e CD                | CD `#298` integrado (`deploy-pages.yml` release-driven), `check:version` OK                                       | PR de bump `0.9.0`, CI `FULL` (Node 22/24 + E2E), tag anotada e release prerelease |

## 3. Ordem exata do cutover N3 (somente após autorização)

1. **Snapshot e backup do estado remoto atual** (responsável: orquestração/mantenedor):
   - Clonar o estado privado remoto atual e gerar backup verificado por hash (`createBackup`) antes de qualquer escrita.
   - Registrar SHA inicial da `main` privada, `generated` pública e versão servida (`v0.8.0`).
2. **Dry-run sem escrita**:
   - `BYETEVINN_STATE_SERIALIZED=1 pnpm metrics:sync --state-dir <STATE_DIR> --dry-run --json`
   - `pnpm publish:dry-run --state <STATE_DIR> --repo <GENERATED_DIR>`
   - Critério de parada: qualquer erro de contrato, privacidade (`exit 3`), perda de baseline ou divergência inesperada aborta imediatamente sem escrita.
3. **Reconciliação pós-corte (08/12/2026 00:00 BRT / 03:00 UTC)**:
   - Executar `BYETEVINN_STATE_SERIALIZED=1 pnpm metrics:sync --state-dir <STATE_DIR> --budget 500 --json` + `BYETEVINN_STATE_SERIALIZED=1 pnpm metrics:reconcile --state-dir <STATE_DIR> --days 7` na base consolidada isolada e validar paridade e manifesto.
4. **Publicação controlada e confirmação**:
   - `BYETEVINN_STATE_SERIALIZED=1 BYETEVINN_PUBLISH_ENABLED=1 BYETEVINN_PUBLIC_REPO=<owner/repo> pnpm publish:run --state <STATE_DIR> --repo <GENERATED_DIR> --phase begin`
   - Persistir intenção no remoto privado (`git push` fast-forward CAS) e só então executar `--phase push`, seguido de novo `git push` CAS da confirmação (`published/disclosed.json`).
   - Verificar hash, manifesto, compatibilidade com `v0.8.0` servida e ausência de identificadores privados.
5. **Transferência de autoridade e ativação da automação leve WSL (5 min best effort)**:
   - Transferir autoridade global para `wsl` via quiescência em duas fases (`draining` → `active`) e CAS: `./ops/wsl/transfer-authority.sh wsl <STATE_DIR>` (recusa transferência se houver `published/pending.json` em aberto ou lock local ativo).
   - Configurar `~/.config/byetevinn/sync.env` (`chmod 0600`) com `BYETEVINN_WSL_SYNC_ENABLED=1`, `BYETEVINN_STATE_DIR`, `BYETEVINN_PUBLIC_DIR`, `BYETEVINN_PUBLIC_REPO`, `BYETEVINN_PUBLISH_ENABLED=1`, `BYETEVINN_SEAL_KEY`, `BYETEVINN_ANCHOR_FILE` e `GITHUB_TOKEN`/`METRICS_READ_TOKEN`.
   - Executar `./ops/wsl/install-systemd.sh --repo-dir <CHECKOUT_OPERACIONAL_PINADO_LIMPO> --env-file ~/.config/byetevinn/sync.env` (falha se checkout sujo, sem build `dist/`, sem `sync.env` ou se `systemd-analyze verify` / `daemon-reload` falhar) e `systemctl --user enable --now byetevinn-sync.timer`.
   - Para devolver autoridade ao fallback Actions (`ops/workflows/private-collect-publish.yml`): `./ops/wsl/uninstall-systemd.sh && ./ops/wsl/transfer-authority.sh actions <STATE_DIR>`.

## 4. Rollback e restauração

- **Desativar automação WSL e devolver autoridade**: `./ops/wsl/uninstall-systemd.sh` e `./ops/wsl/transfer-authority.sh actions <STATE_DIR>` (ou `BYETEVINN_WSL_SYNC_ENABLED=0` em `sync.env`).
- **Restaurar estado privado**: `restoreBackup` a partir do backup pré-cutover (preservando monotonicidade de `published/disclosure-history.json` e invalidando caches derivados).
- **Retirada pública (se necessário)**: `BYETEVINN_PUBLISH_ENABLED=1 BYETEVINN_PUBLIC_REPO=<owner/repo> pnpm publish:invalidate --state <STATE_DIR> --repo <GENERATED_DIR>`.

## 5. Preparação da pré-release `v0.9.0` (após integração `#247`, `#248`, `#249`)

1. Abrir PR de versão: atualizar `package.json` raiz para `0.9.0` e `CHANGELOG.md` (`## v0.9.0 - <data>`).
2. Executar CI `FULL` na `main` (Node 22/24 + E2E) sobre o SHA candidato exato.
3. Criar tag anotada `v0.9.0` sobre o SHA integrado na `main` e publicar GitHub Release marcada como **prerelease** (não `latest`), acionando `deploy-pages.yml` (`release: published`).
4. Confirmar `provenance.json`/SHA/versão em produção e só então encerrar `#249` e a milestone `v0.9.0`.
