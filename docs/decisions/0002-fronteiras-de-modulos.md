# ADR 0002 — Fronteiras de módulos e contratos

- Status: aceito
- Fluxo: `collector` (fontes) → `storage` (privado) → `metrics` (agregação) → `privacy` (gate) → `rendering` (SVG) / `dashboard` (dados públicos).
- Regras:
  - Somente `privacy` produz o dataset público; `rendering` e `dashboard` consomem **exclusivamente** a saída validada.
  - Contratos são schemas Zod em `packages/*`; módulos não importam internals uns dos outros.
  - Pacotes são criados quando o módulo é implementado (sem estrutura antecipada).
- Falhas: etapa reprovada interrompe o pipeline e preserva o último snapshot válido.
