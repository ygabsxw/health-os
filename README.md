# Health OS — pacote de implementação

Base privada em Next.js e PostgreSQL. Fases 1 a 3 testadas localmente com dados sintéticos. A validação da conta Neon segue pendente. Mantenha o repositório privado.

O Health OS é um projeto pessoal, com acesso exclusivo do titular. A experiência é pensada para que qualquer pessoa consiga entender e usar o site.

## Aplicação

Siga o [guia da fase 1](docs/PHASE1.md) para ambiente, banco, login, ingestão e recuperação. Em checkout novo, com Node 24.12+ e npm, execute uma vez `npm ci --ignore-scripts --no-fund` e `npm run setup`. Depois use `npm run build && npm start` e abra [localhost](http://localhost:3000). Conexões externas desligadas por padrão. Nunca compartilhe `.env.local` ou a pasta `.private`.

## Painel privado e PWA

Após o login, abra **Hoje**, **Sono**, **Check-in**, **Histórico** e **Fontes**. O [guia da fase 3](docs/PHASE3.md) descreve a demonstração, a persistência do diário e a instalação no iPhone. Com dados remotos bloqueados o check-in fica na memória da página.

## Treinos

Abra **Treinos** para registrar musculação e Jiu-Jitsu, reutilizar templates, consultar recordes e reconciliar atividades do Garmin e Apple Saúde. [Guia da fase 4](docs/PHASE4.md).

## Algorithm Lab

Após entrar, abra [o Lab](http://localhost:3000/lab) para comparar Recovery, sono e carga. O [guia da fase 2](docs/PHASE2.md) explica a simulação local, a migração incremental e o histórico.

## Fase 0

Veja o [estado do projeto](docs/STATUS.md), o [roteiro de testes](docs/PHASE0.md), a [matriz de capacidades](docs/CAPABILITIES.md) e o [ADR de infraestrutura](docs/ADR-0001.md). Os testes usam dados sintéticos. Não salve dados pessoais, chaves ou exportações no repositório.

O PDF original e as decisões posteriores foram consolidados nos documentos. As fórmulas são hipóteses iniciais para uso pessoal, não modelos clínicos validados. APIs, licenças e planos gratuitos precisam ser verificados no momento da implementação.
