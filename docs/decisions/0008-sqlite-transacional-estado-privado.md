# ADR 0008 — SQLite transacional para estado privado local (F49)

- **Status**: Aceito (05/12/2026)
- **Contexto**: A persistência POSIX via arquivos JSON (`createNodeFs`) garante atomicidade por arquivo (`rename`), mas não consegue condicionar `rename()` à ausência de `lock/<gen+1>.json` no mesmo syscall (`atomicCrossKeyFencing: false`), deixando uma janela residual pós-`precommit` (F49).
- **Decisão**: Adotar `node:sqlite` (`DatabaseSync`, nativo em Node 22 e 24, sem dependências externas) em modo `WAL` (`synchronous = FULL`) como backend transacional opcional/padrão para estado privado local (`state.sqlite`), implementando a mesma interface `StateFs` com `atomicCrossKeyFencing: true`.
- **Invariantes**:
  1. Toda mutação sob `fenceFs` verifica `lock/<gen>.json` (token válido, não liberado) e ausência de `lock/<gen+1>.json` **dentro da mesma transação SQLite `BEGIN IMMEDIATE ... COMMIT`** que grava os dados.
  2. O arquivo `state.sqlite`, sidecars (`-wal`, `-shm`), `backups/` e `authorization.json` permanecem exclusivamente em diretório privado protegido (`0700`/`0600`) fora do repositório Git e fora de artefatos/bundle públicos.
  3. O dataset público continua sendo construído separadamente do zero via catálogo fechado e gate de privacidade (`publishDataset`); o banco interno nunca é copiado nem publicado.
  4. Adaptadores remotos (`ObjectStore`) permanecem `atomicCrossKeyFencing: false` até a Wave 04 (`#29`/`#30`).
