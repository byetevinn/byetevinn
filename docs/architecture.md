# Arquitetura

```
GitHub APIs ─► collector ─► storage (privado) ─► metrics ─► privacy (gate fail-closed)
                                                               ├─► rendering (SVG) ─► branch generated
                                                               └─► dataset público (JSON) ─► dashboard (Pages)
```

Decisões em `docs/decisions/`. Módulos são criados com a issue correspondente; o frontend lê somente o dataset público validado.
