# ADR 0009 — Agregados autorais públicos e privados (A19.2)

> **Nota histórica (revisão normativa em 10/12/2026 — [#250](https://github.com/byetevinn/byetevinn/issues/250)):** este documento registra o diagnóstico e a execução da A19.2/A19.3 (07/12/2026). As restrições antigas de quantidade mínima (`minCount`), divulgação adiada, sobreposição e proibição de granularidade diária agregada da produtividade própria autorizada foram substituídas pela revisão aprovada em 10/12/2026 em [RN04/RN08/RN09/RN12](../product/v1-business-rules.md). O histórico abaixo é preservado como registro de auditoria.

- **Status**: Aceito para a parte segura (07/12/2026); a parte dependente de consentimento por fonte aguarda ação do mantenedor (ver "Bloqueios"). Execução A19.3 registrada no final.
- **Escopo**: decisão, auditoria e reconciliação. Nenhum código de gate, coletor, flag, workflow, `generated` ou estado remoto foi alterado.

## Decisão do mantenedor (registrada em 07/12/2026)

O mantenedor quer refletir **toda a sua produtividade autoral histórica**, incluindo atividade privada **própria** (commits, PRs, issues criadas etc.), sem mostrar repositórios privados nem dados identificadores. A autorização vale para **indicadores agregados da própria atividade**. Ela **não** autoriza divulgar dados ou confidências de organizações, clientes ou terceiros, nem ampliar permissões sobre fontes não autorizadas, nem publicar eventos brutos, IDs, títulos, código, e-mails, nomes, URLs ou caminhos. O gate de privacidade não é desabilitado; o contrato evolui de forma minimizada e fail-closed.

## Auditoria (somente leitura, sem chamadas à API de coleta)

- **Duas classes de evento no histórico** (contagens sanitizadas):
  - **Fontes pessoais** (`repo:*`): 41 repositórios do próprio titular (dono = a própria conta, tipo pessoal, permissão admin): 26 públicos e 15 privados. Eventos atribuíveis a uma fonte autorizada individualmente. Commits desta classe têm estatística de linhas (399 públicos, 100 privados).
  - **Atividade de conta** (`account:*`): buscas `author:<login>` em todo o GitHub que o credencial enxerga (commits, PRs, issues, revisões). Os IDs são opacos e **não registram o repositório**. Os coletores de PR/issue/revisão **pulam** os repositórios pessoais já coletados; logo, essa classe é, por construção, atividade em repositórios **fora** dos 41 pessoais (organizações, colaborações, terceiros). Commits não têm essa exclusão, mas têm o mesmo ID (`commit.authored:global:<sha>`), então não duplicam por construção. Sem linhas de código (2.677 commits sem estatística).
- **Escopo do código atual**: a atividade de conta é _local-only_ por desenho: o runtime só a aceita com `purpose = local-only` (`account-activity-requires-local-only`) e o gate recusa publicá-la (`NOT_AUTHORIZED`). O contrato já tem `dataScope` `public-sources`, `private-aggregates`, `mixed`, e agregados privados só em mês/ano (diário privado proibido).
- **Calendário oficial** (`contribution.official`): contagem diária total do GitHub, de origem mista não delimitada, rotulada `official-scope-unverified`, retida por padrão (`officialAggregate`). É uma métrica própria: **nunca** é commits/PRs/issues/revisões e nunca é somada a eles. O coletor atual lê só o calendário diário; totais por tipo e contribuições privadas anonimizadas do GitHub **não** são usados e **não** foram validados contra a API (nenhuma chamada foi feita). Nada disso é inferido como contagem por tipo.
- **Estado remoto**: já contém 100% do histórico local (A19.1). O remoto coleta somente os 26 repositórios públicos; os 15 privados e a atividade de conta (parada em 05/12 01:42 UTC) estão no estado como histórico, mas fora da coleta e da divulgação remotas.

## Reconciliação dos 5 commits/PRs (janela idêntica)

Janela de 30 dias com fim em 04/12/2026, dias em `America/Sao_Paulo`, definição autoral e ID único:

| Fonte do cálculo                                         | Commits | PRs criados | Issues criadas |
| -------------------------------------------------------- | ------- | ----------- | -------------- |
| Snapshot da 5189 (`private-aggregates`, 05/12 01:42 UTC) | 1.361   | 661         | 432            |
| Eventos locais recalculados (mesma janela, mesmo dia SP) | 1.361   | 661         | 432            |
| Estado remoto (mesma janela)                             | 1.366   | 666         | 432            |

A diferença **não** é dedup, fuso ou definição: são **5 commits e 5 PRs** (criados e integrados) do dia 04/12 (SP) com `occurredAt` **após** a última coleta local (05/12 01:42 UTC = 04/12 22:42 SP), coletados depois pelo remoto. Em UTC a mesma janela daria 1.353/654, por isso o dia precisa ser o de São Paulo (já é).

## Cobertura inicial real e métricas elegíveis

| Classe                        | Primeiro evento | Último evento       | Linhas de código |
| ----------------------------- | --------------- | ------------------- | ---------------- |
| Fontes pessoais públicas (26) | 2022-12         | contínuo (remoto)   | sim (commits)    |
| Fontes pessoais privadas (15) | 2022-04         | 2026-04-29          | sim (commits)    |
| Atividade de conta            | 2022-04         | 2026-12-04 (parada) | **indisponível** |

- **Elegíveis hoje (agregado autoral, fontes pessoais com consentimento por fonte)**: commits, PRs criados/integrados/fechados, issues criadas/fechadas e revisões das fontes pessoais, mais linhas adicionadas/removidas/líquidas **apenas** de commits com estatística. Granularidade: mês e ano.
- **Não elegíveis**: qualquer total derivado da atividade de conta (origem organizacional/terceiros não separável); linhas de código para ela (nunca inferir linhas de contribuições); calendário oficial como contagem por tipo; qualquer série diária privada.
- Os 15 repositórios privados não têm eventos nos últimos 30 dias (último em abril/2026): incluí-los **completa o histórico**, mas não altera os números recentes.

## Caminho seguro (executável pelo mantenedor, sem mudança de código)

O consentimento por fonte já existe e é verificável: os 15 repositórios privados pessoais constam em `collect[]` e `disclose[]` do `authorization.json` local do mantenedor. O remoto os exclui porque a autorização efetiva dele (secret `BYETEVINN_AUTHORIZATION_JSON`, ilegível por agentes) não os lista. Para ativá-los:

1. Adicionar, na autorização **remota**, as 15 chaves `repo:<id>` pessoais privadas (e suas `baselines`) a `collect[]` e `disclose[]`. **Não** adicionar `account:*` nem `officialAggregate: acknowledged` e **manter** `dailyGranularity` desligada para dados privados. Nenhuma fonte de organização ou terceiro entra.
2. A mudança de autorização invalida o snapshot anterior (política vigente) e o próximo ciclo recoleta **somente** as 15 fontes novas, de forma incremental, com os checkpoints já presentes (seed de 05/12) e o orçamento/teto/cooldown/concurrency existentes; sem novo job.
3. O dataset passa a `mixed`, com mês/ano apenas, supressão `minCount`, supressão de sobreposição e regras de divulgação adiada já testadas no gate. Antes de ativar, rodar `pnpm publish:dry-run` na cópia privada e conferir que nenhum identificador de fonte aparece em JSON/SVG.
4. **Risco de inferência**: snapshots públicos antigos mostram só as fontes públicas; o total misto, por diferença, revela o agregado privado inteiro (15 fontes somadas), nunca por fonte. É um efeito inerente e aceito pela decisão do mantenedor; não se publica o diário nem filtro por repositório.

## Bloqueios e o que NÃO foi feito

- **Atividade de conta (≈ 5,9 mil eventos, ≈ 1,3 mil commits/30 dias)**: bloqueada. Não é atribuível a fontes pessoais (provado acima), provavelmente inclui organizações/terceiros, e os IDs históricos não guardam o repositório, então não é possível separar sem reconsultar a API (fora do escopo). Opções futuras, todas dependentes de nova aprovação: (a) novo coletor que, na resposta de busca, classifique cada item por dono (conta pessoal x organização) e grave só um rótulo de classe, e publique apenas a classe "própria pessoal" (exige mudança de contrato, testes adversariais e recoleta incremental limitada); (b) manter local-only e atualizar a 5189 com delta incremental sob demanda.
- Não houve seed, escrita no remoto, alteração de política/flags/segredos, publicação nova, nem chamadas à API de coleta.
- Mudanças de contrato/gate para agregados autorais **não** foram implementadas: sem uma classe publicável de atividade de conta, o caminho seguro acima já usa o contrato existente (`mixed`, mês/ano).

## Testes necessários antes de qualquer evolução de código (opção a)

Negativos de vazamento (ID/URL/nome/e-mail/caminho em JSON, SVG, HTML, logs, snapshots), regressão `unavailable ≠ 0`, dedup entre classes, janelas pequenas/rolling com supressão, diferença entre snapshots, e fail-closed para rótulo de classe ausente ou desconhecido.

## Execução A19.3 (07/12/2026)

**Fase A — fontes pessoais privadas.** O secret remoto é write-only: não há como provar que a autorização local é equivalente à remota (a local é `local-only`, tem `account:*`, `officialAggregate: acknowledged`; a remota é `public` e retém o oficial). Por isso o secret **não foi alterado**. Foi entregue `scripts/ops/derive-remote-authorization.ts` (testado, fail-closed): deriva do arquivo local uma autorização remota com `purpose: public`, sem `account:*`, sem caminhos locais, sem diário, oficial retido (salvo `--ack-official`) e `discloseOwnPrivateAggregates: true` só se todo repositório privado tiver baseline privado e dono = login. Imprime apenas contagens (42 fontes em `collect`/`disclose`, 15 privadas, 1 conta descartada). Procedimento em `docs/guides/runbook.md` §15. Evidência que falta ao agente: o conteúdo atual do secret (para provar preservação de campos). Essas 15 fontes têm último evento em 29/04/2026: **completam o histórico, não resolvem os 30 dias**.

**Fase B — agregado oficial.** A série `contribution.official` (calendário do GitHub, um evento por dia com contribuição) já está coletada e completa de 29/11/2021 a 07/12/2026. É o único agregado de conta que cobre também repositórios fora dos pessoais sem listar fonte alguma. Mantém-se como métrica **independente** (`officialContributions`, limite `official-scope-unverified`), nunca somada a commits/PRs/issues/revisões, sem linhas de código e sem granularidade diária. Publicá-la exige apenas `officialAggregate: acknowledged` na autorização remota (decisão do mantenedor; recomenda-se conferir antes que o calendário público do perfil mostra contribuições privadas, para o total não revelar mais que o perfil). Totais por tipo e contribuições restritas do GitHub **não** foram usados nem validados. Sem mudança de contrato: o caminho existente já separa as classes. Atividade de conta por evento segue local-only (não atribuível a dono).

**Fase C — coleta incremental local-only.** Backup transacional (`VACUUM INTO`) do estado local antes de escrever; dry-run (137 requisições, +181 eventos) e execução real pelo CLI `metrics:sync` sobre o estado local, retomando dos checkpoints de 04/12 (sem replay): 4 execuções, orçamento por execução 500/500/500/1500 (o último concluiu os quatro coletores de conta), integridade do SQLite ok, 7.698 eventos, IDs únicos, 0 lacunas. Nenhuma flag, workflow, porta ou o processo da 5189 foi alterado; o remoto não foi escrito.

**Fase D — mesma janela (30 dias até 07/12, America/Sao_Paulo; contagens sanitizadas, classes nunca somadas).**

| Classe                                             | Commits | PRs criados | PRs integrados | Issues criadas | Issues fechadas |
| -------------------------------------------------- | ------- | ----------- | -------------- | -------------- | --------------- |
| Pessoal público (26 fontes, publicável)            | 180     | 180         | 180            | 41             | 45              |
| Pessoal privado (15 fontes, elegível, não ativada) | 0       | 0           | 0              | 0              | 0               |
| Atividade de conta (local-only, não atribuível)    | 1.148   | 450         | 441            | 342            | 290             |
| Calendário oficial (independente, contribuições)   | 2.322   |             |                |                |                 |

Revisões: 0 em todas as classes da janela. Linhas de código: só existem para commits de fontes pessoais; indisponíveis para a atividade de conta e para o oficial. Cobertura: pessoal privado de 2022-04 a 2026-04-29; conta (coleta atual) até 07/12; oficial de 2021-11-29 a 07/12/2026. O publicado até 07/12 13:46 UTC (176) era anterior aos 4 commits/PRs coletados depois.
