# Arquitetura

```
GitHub APIs ─► github-client ─► collection ─► storage (privado, JSON mensal) ─► metrics ─► privacy.publishDataset
                                                                                              │ ApprovedDataset
                                                                                              ├─► rendering (SVG) ─► branch generated
                                                                                              └─► JSON público ─► dashboard (Pages)
```

- Módulos e responsabilidades: `docs/decisions/0002-fronteiras-de-modulos.md`.
- Persistência, publicação, concorrência e recuperação: `docs/decisions/0003-persistencia-e-publicacao.md` e `docs/benchmarks.md`.
- Tempo e schema público: ADR 0004. CI e execução privilegiada: ADR 0005. Frequências: ADR 0006.
- Privacidade: `docs/privacy.md`. Autenticação: `docs/auth.md`.

Implementado até aqui: contratos, gate de privacidade, cliente GitHub, modelo de coleta e CI. Storage, metrics, rendering, dashboard e sync estão nas Waves 02–04.
