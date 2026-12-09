# Política de versionamento e releases

Aprovada em 08/12/2026. SemVer: MAJOR incompatibilidade pública, MINOR funcionalidade compatível, PATCH correção compatível. Em 0.x.y ainda não há contrato estável; avançar minor em marcos significativos, patch para correções. Não criar tag a cada commit/PR nem inventar versões retroativas. 0.11.0 sucede 0.9.0; números não são frações.

Fonte canônica de versão do produto: package.json raiz, injetada no build real do dashboard e identificada em local discreto e acessível (EN/PT). Não confundir versão de software, schema, metodologia, SHA de deploy e atualização de dados. Pacotes internos privados não são releases independentes; não aumentar versão de cada pacote sem necessidade. Changelog raiz (Unreleased até marco), histórico real por versão e links para issues/PRs, sem dados privados. Release notes em português, compatível com README EN/PT.

| Versão      | Milestone | Escopo                                        |
| ----------- | --------- | --------------------------------------------- |
| v0.7.0      | #2        | DEVOPS #253–#260; engenharia eficiente        |
| v0.7.1      | #7        | Hardening DEVOPS #270–#274 (findings F01–F09) |
| v0.8.0      | #3        | A20 #243–#245; histórico e consolidação       |
| v0.9.0      | #4        | A20 #246–#249; indicadores e operação         |
| v1.0.0-rc.1 | #5        | A20 #250–#251; homologação                    |
| v1.0.0      | #1        | Epic #1, #32, #33; primeira estável           |
| v1.1.0      | #6        | #175 espanhol; pós-MVP, sem prazo artificial  |

Issues fechadas anteriormente mantêm histórico. V1 é escopo cumulativo e não contagem da milestone isolada. 221 SP/37 entregas preservados; 29 SP DEVOPS estimados separadamente, não incorporados ao denominador. Configuração versionada do roadmap é fonte única de planejamento por versão; sincronizar estados pelo GitHub, gerar visão por versão e burnup/burndown. Milestone GitHub representa escopo, não tag publicada; não fechar enquanto critérios pendentes.

## Ciclo de release

1. Entregas e dependências aceitas; PRs integrados com gates verdes, main limpa, checklist e limitações explícitas.
2. PR de preparação: versão raiz, changelog, versão real no build, documentação e validação de coerência. FULL Node22/24, E2E integral e checks de segurança no candidato final (a CI da `main` deve aprovar `FULL` no SHA/árvore da release **antes** de publicar a release); verificar versão/tag/SHA, sem tag preexistente conflitante.
3. Após homologação e autorização do mantenedor (missão pode autorizar condicionalmente v0.7.0/v0.9.0; #32/#33 exigem aceite explícito), criar tag anotada no SHA integrado comprovado na `main` e publicar a GitHub Release (`release: published`), inclusive patch/minor/major e pré-releases/RC (`0.x` e RC como prerelease, sem promover `latest`; `v1.0.0` estável). Nunca mover tag publicada; correção por nova versão.
4. A publicação da GitHub Release (`release: published`) aciona o CD do GitHub Pages (`deploy-pages.yml`) sobre o SHA exato da tag anotada (nunca por merge, commit, tag isolada, draft ou atualização de dados). Reexecução usa `workflow_dispatch` com tag explícita ou rerun; sem rollback implícito. Após o deploy, conferir tag, release, `provenance.json`/artefato no Pages, changelog e smoke, registrar evidência e fechar milestone. Não fechar issue de release antes de sua publicação comprovada. #1 por último após V1. Atualizações de dados em `generated/` não criam versão nem disparam deploy de software, mantendo compatibilidade de schema com a versão servida. Rollback para artefato/código validado ocorre por nova versão ou reexecução explícita autorizada, sem reescrever tag nem estado privado.
