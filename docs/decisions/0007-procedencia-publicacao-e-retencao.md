# ADR 0007 — Procedência, publicação consistente e retenção

Status: aceito (implementado; **ativação real pendente de autorização do mantenedor**).

## Contexto

O dataset aprovado precisa chegar a README, SVGs e dashboard sem que (a) um objeto não aprovado ou alterado seja tratado como aprovado, (b) a ausência de arquivos autorize uma primeira publicação, (c) o leitor veja uma mistura de snapshots, ou (d) a branch pública cresça sem controle.

## Decisões

1. **Integridade, procedência, autorização e confidencialidade são coisas diferentes.**
   - Integridade: digest SHA-256 do JSON canônico. Detecta alteração; **não prova origem**.
   - Procedência: selo HMAC-SHA256 do digest com chave que só existe na fronteira confiável (job de publicação). Sem a chave não se produz nem se verifica o selo; hash informado por chamador nunca é aceito.
   - Autorização: o gate de privacidade (`publishDataset`) e o arquivo `authorization.json` privado.
   - Confidencialidade: dados privados ficam no estado privado; nada disso vai ao repositório público.
2. **Aprovação ligada ao conteúdo.** `isApprovedDataset` exige a instância registrada pelo gate **e** o digest recalculado igual ao do momento da aprovação; o objeto é congelado em profundidade. Clones e cópias persistidas voltam a ser aprovados apenas via `loadSealedDataset` (schema + varredura + digest + selo).
3. **Primeira publicação é explícita.** Estado publicado vazio bloqueia (`bootstrap-required`); uma âncora durável fora do diretório de estado detecta perda e _rollback_ (`previous-state-lost`, `previous-state-rollback`). Sem âncora e sem bootstrap, falha segura.
4. **Publicação em conjunto.** O publicador gera dataset, SVGs, status e manifesto de um único snapshot, valida o conjunto e faz **um commit** na branch `generated` (sem force push, `main` recusada, base movida → recusa, sem commit sem mudança real). O dashboard exige dataset = manifesto = status (por hash) e refaz a leitura por URL endereçada por conteúdo quando houver divergência de cache.
5. **Revogação.** `status.invalidated = true` (e HTTP 401/403/410) bloqueia o uso do snapshot anterior; falhas transitórias (timeout, rede, 429, 5xx) preservam o último snapshot **já validado** como desatualizado. Revogar protege publicações futuras e o uso do snapshot atual; **não apaga cópias já públicas** (histórico Git, caches, terceiros).
6. **Identidade de publicação.** Commits da `generated` usam a identidade dedicada `byetevinn-publisher` (identificáveis e excluídos das métricas do próprio projeto).

## Retenção da branch `generated`

- O histórico é **somente de acréscimo**: nenhuma reescrita destrutiva sem aprovação do mantenedor.
- Só há commit quando o conteúdo muda. O status só muda `lastPublicationAt` quando o conteúdo muda; execuções sem alteração não geram commits (evita crescimento por frequência de 5 minutos).
- Tamanho de referência (sintético): dataset ≈ dezenas de KB e 24 SVGs ≈ poucos KB cada; mesmo com uma mudança de conteúdo por hora, o crescimento anual fica na ordem de dezenas de MB (estimativa, não medição em produção).
- Remover um arquivo do último commit **não** o remove do histórico público; por isso nada sensível pode chegar ao commit (gate antes de tudo).
- Se o histórico crescer demais, a opção documentada é recriar a branch como _orphan_ com o snapshot atual (decisão irreversível: exige aprovação do mantenedor e não apaga cópias já divulgadas).
- Séries históricas redundantes de snapshots não são publicadas (reduz risco de inferência); rollback usa o histórico Git e **nunca** republica um snapshot cuja autorização foi revogada.

## Consequências

- Quem possui a chave de selo pode selar qualquer conteúdo: a chave deve ficar restrita ao job de publicação (secret do ambiente `production`) e ser rotacionada em caso de suspeita.
- A integridade do manifesto público protege contra mistura acidental, não contra um atacante com escrita na `generated`.
