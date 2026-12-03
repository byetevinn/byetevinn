# Privacidade

O repositório é público; privacidade por padrão. Permissão técnica de leitura **não** implica autorização de divulgação.

## Contrato público (`packages/contracts`)

- Catálogo **fechado** de métricas (`METRICS`) com tipo por métrica (contagem, com sinal, decimal, percentual, duração). Métrica fora do catálogo é rejeitada; adicionar uma é uma mudança de contrato revisada.
- Status, valor e supressão formam uma união discriminada: `observed`, `zero`, `partial`, `incomplete`, `unavailable`, `future`, `suppressed`. Indisponível e suprimido nunca equivalem a zero; período futuro exige status futuro.
- Períodos: dia, mês, ano, móveis (30/365), personalizado e histórico, com datas reais validadas.
- Recordes com data, cobertura por fonte, estado de sincronização e linguagens (lista fechada).
- `schemaVersion` semver; consumidores rejeitam outra versão maior.

## Gate (`packages/privacy`)

`publishDataset` é a **única** rota para um `ApprovedDataset` (tipo marcado): autorização → varredura de conteúdo sensível → validação estrita → **supressão obrigatória** → revalidação e nova varredura. A API do pacote não exporta a supressão isolada, então ela não pode ser contornada. Publicadores futuros (JSON, CSV, SVG, Pages) devem aceitar somente `ApprovedDataset`; essa integração **não** está implementada ainda (#19, #22, #30).

### Erros e logs

Erros carregam apenas **código** e **caminho sanitizado** (chaves fora do contrato viram `*`); nunca chaves arbitrárias, valores rejeitados, mensagens do Zod ou respostas de APIs.

### Política de supressão

1. Contagens não nulas abaixo de `minCount` (padrão 5; mínimo configurável 2) são suprimidas; zero real permanece.
2. Relações aritméticas exatas (`linesModified = added + removed`; `netGrowth = added − removed`): suprimir um membro suprime todos.
3. Hierarquia dia → mês → ano: um total não pode ficar público ao lado de uma parte suprimida.
4. Persistência entre snapshots: célula suprimida no snapshot anterior permanece suprimida (impede inferência por diferença).

### Limitações conhecidas

- Janelas móveis e períodos personalizados não participam da propagação hierárquica; diferenças entre janelas sobrepostas ainda podem revelar contagens pequenas.
- A varredura de strings é defesa em profundidade; a barreira principal é o catálogo fechado.
- Não há garantia formal de privacidade diferencial.

## Autorizações

| Item                                     | Estado                                           |
| ---------------------------------------- | ------------------------------------------------ |
| Coleta de fontes públicas                | permitida                                        |
| Coleta de fontes privadas                | **não autorizada** — pendente do mantenedor (#7) |
| Divulgação agregada de métricas privadas | **não autorizada** — pendente do mantenedor      |
