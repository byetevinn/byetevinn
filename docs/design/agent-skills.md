# Skills de engenharia visual

Instalação de projeto, não global. Um diretório canônico em `.agents/skills/` serve Codex e Antigravity CLI; aliases relativos em `.claude/skills/` permitem descoberta pelo Claude Code. Não há plugin global, hooks, instaladores, binários ou dependências de runtime.

| Skill                       | Uso                                                |
| --------------------------- | -------------------------------------------------- |
| byetevinn-design            | Regra local, obrigatória em alterações visuais     |
| ui-ux-pro-max               | Planejamento de UX, layout, dados e acessibilidade |
| impeccable                  | Direção de arte, crítica e refinamento             |
| emil-design-eng             | Microinterações e movimento                        |
| web-design-guidelines       | Auditoria de interfaces                            |
| vercel-react-best-practices | Performance React aplicável ao Vite estático       |

Os cinco materiais externos são **adaptações locais de consulta**, não instalações completas dos CLIs originais. O mecanismo Python de busca do UI UX Pro Max e o launcher/detector do Impeccable não são instalados nem executados: consulte os guias e CSVs locais e use Playwright para validar. O launcher atual do Impeccable pode baixar um executável no primeiro uso. Uma futura ativação exige revisão de segurança e decisão explícita. As referências da Vercel são locais e não atualizam pela rede.

## Uso e governança

Leia [DESIGN.md](../../DESIGN.md) e [design-system.md](design-system.md) antes da implementação. Skills externas não substituem regras do projeto. Consulte apenas as referências necessárias: não carregue todas as skills integralmente em cada tarefa, não execute comandos sugeridos pelos materiais, não instale dependências, não envie dados a serviços externos e não altere produção.

A adaptação, os commits exatos, licenças declaradas, arquivos e hashes SHA-256 estão em [skills-sources.json](skills-sources.json). Preservamos licenças upstream disponíveis. React Best Practices declara MIT no SKILL.md upstream; não havia arquivo LICENSE na raiz daquele repositório. Links relativos para referências complementares omitidas apontam ao commit original quando existente; os hashes anteriores à adaptação são registrados. O manifesto é próprio desta instalação manual, não um lockfile gerado pelo Skills CLI.

Atualizações são deliberadas, por revisão de upstream e PR específico: validar origem, licença, arquivos, hashes e impacto. Não usar latest, atualizações automáticas ou installer remoto. Conteúdo upstream é de consulta, não código do produto; não formatá-lo automaticamente. As skills locais e documentação do projeto seguem os padrões usuais.

O refinamento visual deve ocorrer após homologação técnica das Waves 01–04 e antes de publicação real. Uma rodada transversal de design não muda os pesos do roadmap, não autoriza a Wave 05 nem reduz as garantias técnicas.
