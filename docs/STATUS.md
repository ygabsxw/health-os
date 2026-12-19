# Estado do Health OS

## V3 no workspace

O painel usa dados privados quando há sessão e mantém a demonstração sintética separada. A validação local usa dados sintéticos. A publicação e as migrações no Neon de produção ainda estão pendentes.

| Módulo | Estado anterior | Entrega V3 |
| --- | --- | --- |
| Energia | Referência Garmin e calibração experimental | Curvas Garmin e Health OS, eventos, cobertura, histórico e seleção da fonte principal |
| Diário | Anotações e check-in simples | Hábitos configuráveis, tipos de resposta, períodos de check-in, revisões, linha do tempo e comparação de hábitos |
| Treinos | Registro manual e conciliação básica | Calendário, rascunho, cronômetro, templates, progressão, rounds, mapa muscular interativo e comparação de modelos de prontidão |
| Recuperação, sono e Strain | Cards e modelos da V2 | Tendências por fonte, fatores, Sleep Planner, correções e cochilos, zonas, referência de TRIMP, carga por sessão e comparações de carga |
| Nutrição | Refeições, catálogo e registro rápido | Diário semanal, edição, remoção com histórico, receitas, favoritos, porções, fibras, micronutrientes, suplementos e taxa de suor |
| Lab e relatórios | Comparação básica e anotações | Reprocessamento versionado, simulação de pesos, evolução corporal com medidas customizadas, relatórios semanais e mensais, CSV, JSON e impressão |
| Coach | Consultas e briefing da V2 | Nove ferramentas somente leitura, respostas locais, conversa temporária em memória e consentimento revogável por categoria |
| Importações e privacidade | Atalho e arquivos Apple XML | Apple Saúde ZIP/XML, FIT e GPX, conciliação reversível, exportação ampliada e backup v12 |

### Decisões e limites

- O monitor mantém séries separadas por fonte e mostra lacunas. A comparação de FC entre metades exige confirmação de esforço contínuo e cobertura suficiente. O cálculo usa FC e duração.
- A importação de atividades lê o arquivo no navegador e envia resumos. Os limites são 512 MiB para o XML Apple descompactado, 8 MiB para FIT/GPX e 500 atividades por seleção. O importador de métricas em Configurações valida o ZIP e envia lotes de até 200 amostras.
- A V3 mantém o Coach e o briefing determinísticos disponíveis sem provedor. O Gemini para dados pessoais exige ambiente de processamento adequado, chave no servidor, `AI_GEMINI_PRIVATE_CONTRACT=true` e consentimento no aplicativo. A conversa atual é descartada ao sair da aba.
- Séries de potência, ritmo, cadência e percurso em arquivos manuais, fotos de progresso, exames, notificações do sistema, catálogos TACO/TBCA em lote e narrativa por IA nos relatórios ficaram fora desta entrega. Lembretes de suplementos aparecem no diário. Temperatura da pele e outras métricas sem fonte validada dependem de dados compatíveis.
- A validação de login, ingestão, alertas de erro e restauração em produção depende do Worker, do Neon e dos dispositivos reais. Calibração e associações pessoais exigem histórico real.

### Verificação local

Passaram lint, checagem de tipos, builds Next.js e Cloudflare, 92 testes de lógica e integração e 12 testes de navegador. A validação inclui todas as 15 migrações em PostgreSQL isolado, restauração do backup v12, isolamento entre titulares e importação Apple de 10.001 amostras em lotes de até 200. O build Cloudflare emitiu um aviso de classificação estática para algumas rotas dinâmicas.

### Publicação

O backup criptografado dos dados do Health OS no Neon foi criado no Mac e o manifesto foi conferido por descriptografia. A conexão configurada usa a role `health_app`. As migrações 011–015 aguardam acesso administrativo e a publicação aguarda as migrações.

1. Fazer backup do Neon e aplicar as migrações pendentes com `zsh -f scripts/admin.zsh migrate`. O script pede a URL direta administrativa em entrada oculta. O Worker usa a role `health_app`.
2. Publicar a revisão no Worker existente. Conferir login, abrir uma data com dados, sincronizar Garmin e executar o Atalho Apple Saúde.
3. Se houver histórico para carregar, importar métricas em **Configurações → Fontes e Apple Saúde** e atividades em **Treinos → Reconciliar**.

## Histórico da V2

- **AI Coach e briefing com IA:** gateway server-only com adapters Gemini, Groq, OpenRouter, Qwen e Ollama local, 5 ferramentas tipadas somente leitura, consentimento granular revogável em `migrations/009_ai.sql`, auditoria sem prompts em `health.ai_events`, cota diária, circuit breaker, backup v8/v9 e UI em `Hoje` + `Diário e insights → AI Coach` (zero egress por padrão até autorização).
- **Nutrição multimodal:** fluxo rápido em **Nutrição** com ditado/texto em pt-BR (`Web Speech API` + parser determinístico), busca por código de barras via Open Food Facts com atribuição ODbL, e sugestão por foto via provedor multimodal consentido com descarte imediato da imagem e confirmação humana obrigatória antes de salvar.
- **Configurações pessoais (`/configuracoes`) e exportação:** área dedicada reunindo perfil, unidades, metas (incluindo FC máxima usada no Strain), registro de composição corporal (`migrations/010_settings.sql`), status de tokens sem expor hashes, exportação JSON/CSV (`/api/export`) e backup v9.
- **Importação de histórico integral de métricas do Apple Saúde:** parser streaming `SaxesParser` de `export.xml` no navegador enviando lotes idempotentes de até 200 amostras (`heartRate`, `restingHeartRate`, `hrvSDNN`, `steps`, `activeEnergy`, `spo2`) para `/api/ingest/apple-health/import` autenticado por sessão.

### Pendências registradas ao fim da V2

- **Validação longitudinal da Fase 7:** acumular histórico real suficiente para calibração pessoal de energia e execução de experimento N-of-1 com pares completos.
- **Migrações em produção:** aplicar `migrations/009_ai.sql` e `migrations/010_settings.sql` via `zsh -f scripts/admin.zsh migrate` antes de habilitar persistência de consentimento de IA e configurações no Neon (sem elas, o app opera normalmente no modo determinístico/leitura).

## Revisão de 18/12/2026

- Consulta somente leitura ao Neon (`health_app` com RLS) confirmou: **Apple Saúde** com 16 envios `done` (49 registros aceitos e 197 duplicatas idempotentes, último `0/20`, cobrindo `heartRate`, `restingHeartRate`, `hrvSDNN`, `steps`, `activeEnergy` e `spo2`); **Garmin** com 6 execuções `done` (incluindo o Cron Trigger em `18/12 15:23 UTC`, 51 aceitos, 27 duplicatas), sono de `11/12` a `18/12`, `Strain` calculado em `15/12` (`18.5`), `16/12` (`12.0`) e `17/12` (`20.4` com série de FC do `.FIT` de 1.086 pontos em Futebol). **Recuperação** segue em `"Base de HRV em formação"` porque o Neon tem 2 dias de `hrv` Garmin (`17/12` e `18/12`), aguardando o 3º dia ou execução de **Importar últimos 7 dias / 30 dias** em **Fontes**.
- Ajustes técnicos concluídos: `package-lock.json` alinhado com `@garmin/fitsdk` em `dependencies` e formatação/imports de `vite.config.ts` corrigidos. Após os ajustes, passaram `npm run lint` (132 arquivos, 0 erros), `npx next typegen && npm run typecheck`, `npm run build` (com checagens de privacidade), `npm run build:vinext` (com permissão de porta local) e `npm test` (11 arquivos, 67/67 testes, com permissão de porta local). A suíte `e2e` de navegador não foi executada nesta revisão.

## Preparação para hospedagem e ingestão

- Worker publicado e login HTTPS validado pelo titular. As variáveis públicas de produção ficaram no arquivo de configuração do Worker e as credenciais ficam nos segredos do Cloudflare. [Guia de hospedagem e ingestão](CLOUDFLARE.md).
- Garmin devolveu 503 na etapa de conexão com o Neon, antes da consulta à Personal API. A conexão no Mac e a presença da tabela de sincronização foram verificadas. O ajuste local usa conexões por requisição no Worker e mantém TLS com o adaptador do Cloudflare.
- Após o ajuste do Neon, `/api/sync/garmin` em produção passou a gravar `sync_jobs` (`failed`/`upstream`) e retornar HTTP 502 porque `src/integrations/garmin.ts` usava `fetch(..., { redirect: "error" })`, opção rejeitada pelo runtime do Cloudflare Workers (`workerd` sem a flag `fetch_redirect_error`). Corrigido para `redirect: "manual"` com bloqueio explícito de respostas 3xx (`unexpected_redirect`), remoção de espaços/quebras de linha acidentais ao ler `GARMIN_API_KEY`, logs redigidos para `invalid_response` e novos testes locais.
- Sincronização Garmin automática e sob demanda implementadas: Cron Trigger no Cloudflare Workers (`src/worker.ts` e `cloudflare.config.ts`, 4x/dia em 07:17, 11:17, 16:17 e 22:17 BRT), botão **Sincronizar agora** (2 dias) e **Importar últimos 7 dias** em **Fontes** via `POST /api/sync/garmin/run` autenticado por sessão, tratamento de HTTP 204 sem falha/cooldown, normalização de `restingHeartRate` (`summary`/`heart`) em `health.samples`, exibição retroativa de dias sincronizados no Painel/Insights preservando o corte estrito do Algorithm Lab, e troca automática do gráfico semanal para Sono quando Recuperação ainda está indisponível.
- Telas dedicadas de **Recuperação** e **Strain** adicionadas ao clicar nos cards do painel, junto com a inclusão de `hrv`, `oxygen`, `vo2` e download/decodificação automática de arquivos `.FIT`/ZIP (`/download-service/files/activity/{activityId}` via `@garmin/fitsdk` e `DecompressionStream`) na sincronização em lote (`src/integrations/garmin-fit.ts` e `src/server/garmin.ts`).
- Painel e Insights passam a calcular **Recuperação** provisória a partir de 3 dias usando HRV noturna Garmin + FC de repouso + respiração + sono + check-in (preservando os 14 dias estritos no Algorithm Lab), e **Strain** com série contínua do `.FIT` (ou estimativa pela FC média da atividade Garmin na ausência de `.FIT`) e descanso confirmado do diário, além de **Importar histórico (30 dias)** em blocos paginados por `offset`. Faltam publicar o Worker atualizado e validar a importação em produção.
- A importação de atividades do Apple Saúde foi confirmada pelo titular. O histórico completo de métricas ainda depende de um importador. A confirmação do primeiro envio do Atalho pelo iPhone e a automação seguem pendentes.

## Fase 7

- [Guia de calibração pessoal](PHASE7.md). A sessão do laboratório pode ler até 60 dias de sono e energia já normalizados. O candidato usa sono para estimar energia percebida no dia seguinte e compara o erro com a média histórica. Os últimos 30 dias encerrados ficam reservados para avaliação. A aprovação é explícita e preserva parâmetros e impressão digital, com estimativas restritas ao intervalo observado no ajuste.
- Experimento N-of-1 em blocos A/B com randomização por pares, intervalo configurável, desfecho previamente definido, observações manuais, pares completos e análise de sensibilidade. Medidas e exames opcionais exibem valor, unidade e fonte fornecidos pelo titular.
- Arquivo criptografado no navegador com AES-GCM, chave derivada de senha e verificação na abertura. Dados da calibração, aprovação, medidas e exames permanecem na sessão até a exportação voluntária. Sem nova migração ou transmissão de dados do laboratório. As migrações 006 a 008 seguem verificadas no Neon.
- Passaram lint, typecheck, build, 57 testes de lógica e integração e 11 de navegador. Histórico real suficiente, avaliação prospectiva e execução de experimentos pessoais ainda pendentes. As variantes principais do painel são independentes do modelo de energia aprovado no laboratório.

## Fase 6

- [Guia do diário e dos relatórios](PHASE6.md). A tela privada reúne anotações e registros de sono, check-in, treino e nutrição. Inclui cafeína, descanso confirmado, períodos de 7 e 30 dias, janela anterior, cobertura por indicador e exportação CSV local.
- Insights descritivos por Spearman, com número de pares, corte de dez observações e faixa de sensibilidade ao remover blocos consecutivos de três dias. O app usa cálculos determinísticos e a IA opcional fica desativada. Não houve configuração de gateway externo.
- A [migração 008](../migrations/008_diary.sql) adiciona revisões do diário com RLS. Backup v7 testado com restauração. O bloqueio de gravação remota de dados de saúde continua ativo. Com ele, as novas anotações ficam na memória da aba. Nenhum registro pessoal foi gravado para validar o esquema.
- Passaram lint, typecheck, build, 54 testes de lógica e integração e 10 testes de navegador. Os testes cobrem ausência e zero, agregação de treino e nutrição, associação com defasagem, conflito de revisão e isolamento do titular.

## Fase 5

- [Guia de Nutrição](PHASE5.md). Catálogo manual e sete alimentos genéricos do USDA FoodData Central, licença CC0 1.0, identificadores de origem e unidades por 100 g. O catálogo público foi extraído do arquivo oficial SR Legacy, lançamento de abril de 2018. Uma cópia editável permite adaptar o alimento a outra fonte.
- Diário privado, refeições por peso, calorias e macros, revisões e totais parciais com dados ausentes. Receitas preservam o instantâneo nutricional de seus ingredientes e preenchem refeições pela quantidade de porções escolhida.
- Água em mL com meta definida pelo titular e creatina em g, com edição dos lançamentos, horário informado e janelas de 7, 30 e 90 dias. Zero informado e dia ausente têm significados distintos.
- As [migrações 006](../migrations/006_nutrition.sql) e [007](../migrations/007_nutrition_tools.sql) usam a tabela privada de revisões por titular. O backup v6 inclui todos os novos registros. O modo temporário usa a memória da aba enquanto falta a migração ou o armazenamento remoto está bloqueado.
- Passaram lint, typecheck, build, 52 testes unitários e de integração e 9 de navegador. O fluxo no navegador cobriu cadastro manual, conversão de receita em refeição e edição de água. Nenhum dado pessoal foi enviado a terceiros. O catálogo local funciona sem consultar o USDA durante o uso.

## Fase 4

- [Guia de Treinos](PHASE4.md). Registro e edição de musculação e Jiu-Jitsu, séries e rounds, templates, temporizador de descanso e histórico. Sessões de Jiu-Jitsu incluem Gi ou No-Gi, técnica, rolas ou competição, percepção de fadiga e informações opcionais do sensor.
- Volume absoluto e relativo, recordes de carga, 1 RM observado e estimado, sRPE por modalidade e mapa muscular anterior e posterior. O volume relativo usa o maior volume anterior por exercício no histórico carregado. O mapa mostra séries equivalentes e resíduos estimados exponencial e linear. A fadiga relatada no Jiu-Jitsu é exibida em sessões.
- Reconciliação com atividades Garmin já ingeridas e com treinos extraídos do XML do Apple Saúde no navegador. Cada sessão manual admite um vínculo por fonte. Vínculos reversíveis e revisões preservam originais. As estimativas são identificadas e os totais contam a sessão manual uma única vez.
- A [migração 005](../migrations/005_training_history.sql) usa RLS e mantém revisões, templates e vínculos. O backup v5 preserva o histórico e aceita restauração de v1 a v4. Enquanto a gravação remota estiver bloqueada, novos dados de treino ficam na memória da aba.
- Passaram lint, typecheck, build com checagens de privacidade, 48 testes de lógica e integração e 8 de navegador. A suíte confirmou deduplicação Apple e Garmin com fixtures, isolamento por titular, vínculo e desfazimento, edição concorrente e restauração v5. O servidor atualizado foi iniciado em localhost:3000. A validação autenticada com atividades reais continua pendente.

## Fase 3

- [Guia de uso e operação](PHASE3.md). A página inicial privada abre o painel responsivo de `src/app/dashboard/` com Hoje, Sono, Check-in, Histórico, Fontes, tema claro/escuro, gráfico semanal e demonstração sintética. O Lab continua acessível. O painel respeita a variante escolhida, mostra a cobertura e usa parâmetros padrão. Sem estimar RMSSD, nível de bateria ou treinos ausentes. Apenas os deltas diários compatíveis de Body Battery são exibidos.
- Rotas `/api/dashboard` e `/api/checkin`, serviço de painel, validação, projeção em `src/engines/overview.ts`, persistência em `src/db/checkins.ts` e [migração 003](../migrations/003_checkins.sql). Revisões imutáveis, RLS, titular da sessão, limites, validação de origem e conflito entre abas. Check-ins persistidos entram no modelo B respeitando o corte temporal. O comando de migração é incremental e o backup v3 cobre o diário. Nenhuma alteração de ambiente. Com gravação remota bloqueada, o formulário usa memória volátil e não envia respostas.
- Manifesto, ícones originais, registro do service worker, página offline, regras de CSP, cache público por lista explícita e revalidação ao restaurar uma página. O Mac atende em [localhost:3000](http://localhost:3000). O uso no iPhone aguarda um endereço HTTPS privado.
- Passaram `npm run lint`, `npm run typecheck`, `npm test` (43/43), `npm run build` com privacidade antes e depois, `npm run e2e` (6/6), `git diff --check` e `zsh -n scripts/admin.zsh`. Servidor reiniciado com `npm start`. A suíte usa PGlite em memória e Chrome temporário. Vite já presente via Vitest foi declarado em desenvolvimento para montar o painel isolado no Playwright. A instalação offline não encontrou o pacote no cache. A consulta ao npm atualizou os manifestos sem executar scripts.
- `tests/dashboard.test.ts` cobre dados ausentes, zero explícito, conflitos, revisões, acesso cruzado, bloqueio remoto, restauração v3, demonstração e deltas de bateria. `e2e/dashboard.spec.ts` cobre acesso anônimo, manifesto, cache e reconexão. O painel foi exercitado isoladamente em 390 e 1440 px com navegação, check-in e histórico sintéticos sem requisições durante a demonstração. As capturas são locais e ignoradas. Não houve teste autenticado da conta real ou de instalação física. A agenda, Atalhos e envio pessoal ficam desativados.

## Fase 2

- [Guia do Algorithm Lab](PHASE2.md). Motores puros em `src/engines/` com Recovery A/B/C, baseline robusto, sono fixo e dinâmico, dívida, regularidade, TRIMP Edwards, exponencial e Banister, Strain e sRPE. Versão 2.0.0. Principais iniciais B, meta fixa e Edwards. Cobertura, confiança, motivos e ausências explícitos. Backfill por disponibilidade e fuso, sem antecipar correções.
- Tela privada em `src/app/lab/` ligada à sincronização, parâmetros, curvas, seleção confirmada, tabela e histórico. Arquivo JSON normalizado e demonstração isolados no navegador. API em `src/app/api/{algorithms,metrics}`, serviços em `src/server/lab.ts` e `src/db/lab.ts`. Migração [002](../migrations/002_lab.sql) aditiva com RLS, resultados e preferências imutáveis. Scripts admin incrementais e backup v2 compatível com leitura de v1. Sem alteração do ambiente privado.
- `npm run lint`, `npm run typecheck`, `npm run build` com checagens de privacidade, `npm test` (38/38), `npm run e2e` (3/3), `zsh -n scripts/admin.zsh` e `git diff --check` passaram. O sandbox bloqueou loopback em dois testes antigos e no Playwright. Ambos passaram com permissão local. Testes sintéticos em `tests/{engines,lab}.test.ts` e `e2e/anonymous.spec.ts` cobrem limites, lacunas, dados ausentes, sinal, horários e horário de verão, revisões, idempotência, seleção, RLS, backup/restore e bloqueio anônimo. PostgreSQL embarcado em memória. O navegador verificou acesso anônimo, sem autenticar a conta real. Servidor iniciado com `npm start`.
- A entrada automática do Lab usa sono Garmin e FC de repouso Apple normalizados. RMSSD Garmin continua sem confirmação. Treinos com amostras de FC, horários completos e check-in precisam de fontes apropriadas. Os modelos dependentes funcionam com entradas normalizadas locais ou sintéticas. Sem avaliação clínica ou longitudinal. A gravação remota de dados de saúde permanece bloqueada.
- Como credenciais de banco foram compartilhadas, rotacionar as ainda válidas antes de uso com dados pessoais e manter a URI administrativa fora do ambiente web.

## Fase 1

- [Guia de execução, segurança, Neon, tokens, backup e rollback](PHASE1.md). Next.js App Router, TypeScript strict, Tailwind, Zod e PostgreSQL. Tela de entrada e status em pt-BR. Login com e-mail e senha via SDK de servidor da Neon, sessão vinculada ao UUID configurado e sem cadastro no app. As capturas indicam projeto Ohio, Better Auth ativo, um cadastro, inscrição por e-mail aberta e Google configurado. Desativação, credencial por senha e bloqueio efetivo no provedor não verificados. Não publicar até validar.
- Criados `src/`, `public/landscape.svg`, [migração 001](../migrations/001_foundation.sql), `scripts/{setup,privacy,admin,backup,smoke}.ts`, `scripts/admin.zsh`, testes de autenticação, banco e navegador, configurações Next, PostCSS, Biome, Vitest, Playwright e CI manual. Ajustados os manifestos npm, as exclusões Git/Vercel, o exemplo de ambiente e o README. As POCs reutilizam o cliente Garmin e o contrato sintético Apple. Alterações locais anteriores preservadas.
- `.env.local` criado com permissão 0600 e segredo aleatório, sem credenciais do titular. Conexões externas desativadas. Modo de teste Neon aceita só a fixture Apple exata. Role SQL mínima, contexto RLS transacional, CSP com nonce, controle de origem, saída privada sem cache, quotas de requisições e respostas de erro sem detalhes sensíveis. Sem credencial administrativa no ambiente web.
- Ingestão atômica, registro de jobs, idempotência por lote e por original, revisões imutáveis e tokens separados por escopo com expiração e revogação. Apple aceita seis métricas numéricas. Garmin sob demanda por dia e endpoint, com durações de sono normalizadas. Sem habilitar sincronização automática. Nenhuma amostra da exportação pessoal foi usada.
- **Verificação local** — `npm run setup`, `npm run lint`, `npm run typecheck`, `npm run build` com checagem de privacidade antes e depois, `npm test` (25/25), `npm run e2e` (2/2 em Chrome, larguras 390 e 1440), `zsh -n` nos dois wrappers, `git check-ignore` e `git diff --check` passaram. Acesso anônimo negado, sessão sintética de outro titular negada, RLS sem contexto e entre titulares, tokens inválidos/expirados/revogados, replay, correções, limites e falhas de provedor exercitados. Backup lógico AES-256-GCM restaurado em outro PGlite com checksums iguais. Chave errada, adulteração e segundo restore sobre base preenchida recusados.
- Problemas tratados — DNS e loopback bloqueados no sandbox, reexecutados com permissão específica. Árvore inicial do SDK beta com cinco alertas substituída por `@neon/auth` 0.9.0 conforme [referência oficial](https://neon.com/docs/auth/reference/nextjs-server). `npm audit` final com zero vulnerabilidades reportadas. Configurados tipos de streams e parser Tailwind. Aviso de cor de terminal do Playwright sem falhas.
- **Limites** — testes de sessão e Garmin usam substitutos sintéticos. A migração e o restore rodaram em PostgreSQL embarcado. Ainda não foram exercitados o transporte pg/TLS real, administração remota, smoke contra Neon, login da conta, backup de objetos, cobrança ou execução em GitHub Actions. O backup em memória tem teto de 64 MiB. A PWA completa é da fase 3. Sem commit, push ou deploy.

Decisão de produto: construir uma experiência que qualquer pessoa consiga usar, com acesso exclusivo do titular e preferências pessoais configuráveis.

- A tela de login oferece definição e recuperação de senha por e-mail para a conta existente. O envio e o uso do link ainda precisam ser confirmados pelo titular.

## Próximos passos

1. Confirmar o login do titular e validar a reconciliação autenticada com registros reais quando houver autorização para usar dados de saúde.
2. Antes de usar dados reais, rotacionar credenciais expostas, confirmar bloqueio do cadastro público e definir consentimento de armazenamento. Validar instalação no iPhone quando houver HTTPS autorizado. Apple Watch e Atalhos continuam adiados.
3. Validar a fase 7 com histórico próprio. Reavaliar o erro em dias posteriores e concluir um experimento com pares completos antes de promover uma hipótese. O roteiro atual termina na fase 7.

## Histórico da fase 0

- [Roteiro reproduzível e ações do titular](PHASE0.md)
- [Matriz de endpoints, campos, unidades e bloqueios](CAPABILITIES.md)
- [ADR 0001 — decisão, projeções e alternativas](ADR-0001.md)

## Decisões iniciais da fase 0

- Manter PWA privada de uma pessoa, pt-BR, fuso inicial America/Sao_Paulo, meta de R$ 0 recorrente e nenhuma dependência de assinatura Apple. Entrada manual sempre disponível.
- CIRQA como fonte principal pretendida. Posição no braço durante Jiu-Jitsu informada pelo titular, com qualidade a verificar. Apple Watch complementar. Atalhos e importação manual, deduplicação futura por métrica e intervalo. Não identificar HRV como RMSSD sem evidência. Manter SDNN independente.
- **Priorizar Neon Free para a próxima prova**, com Functions agendadas e fallback manual. Supabase Free como alternativa. Escolha definitiva condicionada a testes reais de custo, autenticação restrita, agendamento, privacidade e recuperação. Não iniciar dois backends ou implantar agora.
- Ferramentas de prova em TypeScript strict, Zod, Vitest, Biome e PGlite local. SQL descartável com rollback. Nenhuma dependência de produção definida. SDK FIT oficial restrito à POC. Não liberar ingestão real com o receptor sintético.
- Manter modelos simultâneos, backfill sem dados futuros, Algorithm Lab, recuperação muscular estimada, diário, nutrição e IA opcional. USDA, TACO, TBCA e OFF continuam candidatos condicionados à autorização de uso. Sem habilitação de IA, catálogo ou fallback pago.

## Evidências iniciais da fase 0

| Prova | Resultado observado | Limite atual |
|---|---|---|
| Garmin | Swagger 1.0.0 verificado para 9 GETs e 36 seletores. O titular confirmou HTTP 200 na troca do token e no GET de HRV. Os quatro campos de HRV estavam presentes. O GET de sono também retornou HTTP 200, com sete campos numéricos e `sleepFromDevice` booleano. | Outras rotas, limites, janela histórica, custo, granularidade, método e origem CIRQA a confirmar. |
| Apple | Fixture estrita no Mac, primeiro POST aceitou 1, segundo identificou 1 duplicata. Token inválido e expirado, alteração e tamanho excessivo rejeitados. | Receptor temporário em loopback, lote único, sem persistência. iOS, Watch, Actions, permissões, aparelho bloqueado e POST direto do iPhone pendentes. |
| Importação | XML incremental com SDNN e ausências, ZIP, GPX, deduplicação SHA-256 por arquivo e rejeição de XML malformado, entidades, traversal e compressão excessiva. FIT sintético com 2 registros, mediana 5 s, CRC corrompido rejeitado. | Nenhum export pessoal. Cobertura e limites em arquivos completos pendentes. Nenhuma inferência sobre o sensor real. |
| PostgreSQL local | 86.400 amostras sintéticas, 10.248.192 bytes totais, 4.317.184 de índice. 118,61 bytes/linha. RLS local sem dono, outro dono e dono correto verificadas. Dump em memória restaurado com contagem e checksum idênticos. SQL portátil executado com rollback confirmado. | Simulação de identidade, sem autenticação gerenciada. Pendente medir tamanho, egress, backup criptografado e restore de banco e objetos nos provedores. |
| Custo e agenda | A 60/5/1 s constantes, projeção de 62/748/3.741 MB por ano para uma série. Cenário horário de 31 dias, 744 chamadas e 15,76 CU-h estimadas. Handler de teste local validou origem simulada, evento e replay sem efeito. | Execução em nuvem, limites na conta, latência e custos reais não medidos. Sem cron ativo. |

## Plano inicial da fase 0 (histórico, substituído pelos próximos passos acima)

1. **Titular** — após a prova de HRV bem-sucedida, verificar as demais rotas conforme os termos da Garmin e o [roteiro](PHASE0.md). Registrar apenas evidência estrutural.
2. **Titular** — executar leitura no iPhone desbloqueado e bloqueado, depois do treino no Watch, e testar o JSON sintético separado. Inspecionar XML/ZIP e FIT localmente se disponíveis. A falta de receptor HTTPS privado impede POST direto hoje.
3. **Titular** — se houver projeto gratuito isolado e autorização para usá-lo, validar Neon primeiro. Confirmar inscrição pública desativada, login permitido, acesso anônimo negado, bucket privado, execução com compute suspenso, quota e restauração. Testar Supabase se necessário. Não exigir conta paga para desbloquear o projeto.
4. **Desenvolvimento** — incorporar só os resultados redigidos, revisar ADR, fechar ou registrar explicitamente os bloqueios e decidir fornecedor antes da fase 1. O próximo trabalho de integração depende dessas evidências. Segurança de produção, idempotência persistente e backup completo seguem como critérios de aceite.
5. **Fases posteriores** — verificar licenças de alimentos, exercícios, mídia e IA, definir FCmáx, zonas, referências e parâmetros pessoais via configurações. Nenhuma alegação clínica.

## Registro da sessão de 16/12/2026

- Inspeção de `README.md`, `PROMPTS.md` e todos os documentos iniciais. As instruções estão em `docs/AGENTS.md`. `git status --short --branch`, `git log` e `git ls-files` mostraram `main` inicialmente limpa, base `305f8f2`, apenas documentação. Privacidade do remoto não verificada. `sw_vers`, `uname -m` e versões locais — macOS 27.3 arm64, Node 26.15.0, npm 11.21.3, Python 3.14.7. Sem Docker, psql, pg_ctl, initdb, neonctl ou supabase no PATH. Atalhos do Mac não validam sensores iOS.
- Arquivos criados — `.env.example` sem segredos, `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `scripts/garmin.zsh`, `scripts/poc/{cli,garmin,spec,apple,files,db,schedule}.ts`, `scripts/poc/storage.sql`, `tests/poc.test.ts`, `tests/fixtures/shortcut.synthetic.json` e os três documentos ligados acima. Atualizados `README.md` e este arquivo.
- Consulta das páginas oficiais e leitura do componente público do Swagger com `curl`. `npm view @garmin/fitsdk` e `npm install --save-dev --save-exact --ignore-scripts --no-fund` com as dependências do manifesto — 49 pacotes instalados e 0 vulnerabilidades reportadas pelo npm na instalação. `npm run poc -- spec`, `routes`, `check tests/fixtures/shortcut.synthetic.json`, `apple`, `db` e `budget` passaram. `node dist/scripts/poc/cli.js db` e `budget` reproduziram os números.
- Falhas tratadas — DNS e abertura de loopback bloqueados pelo sandbox, reexecução com permissão específica. Correções de tipagem do SDK e dos acumuladores, lint e descoberta duplicada de testes em `dist`. `npm run lint`, `npm run typecheck`, `npm run build`, `zsh -n scripts/garmin.zsh` e `npm test` passaram ao final, 14/14 em uma suíte. `git check-ignore` e `git diff --check` conferidos. Sem commit, push ou deploy.

- Primeira tentativa autenticada relatada pelo titular retornou HTTP 406 na troca por token. A consulta HRV não foi executada. A sonda agora usa `Accept: */*` na troca, conforme o comportamento do curl do exemplo oficial. Causa e correção em conta real pendentes de nova tentativa.

- A repetição com o cabeçalho ajustado retornou HTTP 401 na troca por token. A consulta HRV segue pendente. Verificar no Connect o estado da chave e repetir com o valor original, sem prefixo ou delimitadores.

- Nova tentativa retornou erro genérico, sem indicar a etapa. A sonda agora informa etapa, categoria e status HTTP quando disponível, sem exibir resposta ou credenciais. Lint, typecheck, build e 14 testes passaram. Nova tentativa real pendente.

- O titular relatou HTTP 200 na troca da chave, com corpo rejeitado pela suposição inicial de JSON. O cliente Python oficial da Garmin lê o token como texto. A sonda foi corrigida e passou em 15 testes, lint, typecheck e build. HRV real ainda depende de nova execução.

- O titular confirmou a primeira consulta real de HRV após a correção do formato do token. Troca e GET retornaram 200, com quatro campos presentes. Nenhum valor de saúde foi registrado.

- O titular confirmou a consulta real de sono e os oito tipos esperados. Próxima sonda Garmin: FC em repouso e intradiária (`heart`).

- O titular confirmou HTTP 200 na troca do token e no GET de FC. FC em repouso numérica e listas não vazias de leituras e descritores. Cadência, lacunas e origem seguem pendentes. Próxima sonda: resumo diário (`summary`).

- O titular confirmou HTTP 200 na troca do token e no GET do resumo diário, com os quatro campos esperados. Próxima sonda Garmin — estresse diário (`stress`).

- O titular confirmou HTTP 200 na troca do token e no GET de estresse diário. O campo `values` veio como objeto. Conteúdo, escala e granularidade seguem pendentes. Próxima sonda: SpO₂ (`oxygen`).

- O titular confirmou HTTP 200 em SpO₂. Média numérica, lista não vazia de médias horárias e leituras individuais nulas na data consultada. Próxima sonda: Body Battery (`battery`).

- O titular confirmou HTTP 200 em Body Battery, com campos de carga e descarga numéricos e lista de leituras não vazia. Próxima sonda: VO₂ máximo (`vo2`).

- O titular confirmou HTTP 200 em VO₂, com resposta vazia na data consultada. Disponibilidade em outras datas e modalidades permanece pendente. Próxima sonda: atividades (`activities`).

- O titular confirmou HTTP 200 em atividades. Identificador, duração, distância e FC média numéricos. Temperaturas mínima e máxima ausentes. As nove sondas Garmin foram executadas. VO₂ retornou lista vazia na data testada e leituras individuais de SpO₂ vieram nulas.

## Reordenação autorizada pelo titular

- Neon escolhida para a infraestrutura do backend. Conta em criação pelo titular. Configuração e consumo do plano Free seguem para validação real.
- Testes de Atalhos/Watch adiados para quando o site tiver receptor HTTPS privado. Essa pendência pode acompanhar a implementação inicial.
- Exportação Apple Health será examinada localmente, fora do Git. Aguardando o arquivo e seu caminho local.
- Nova verificação pública Garmin passou com os mesmos 28 caminhos, 9 rotas e 36 campos. Cadência, unidades, método de HRV, origem e profundidade do histórico ainda exigem evidência adicional. A chave permanece com o titular.

- Exportação Apple fornecida localmente tem cerca de 1,13 GB descompactado. A POC atual limita a 512 MiB e recusou o arquivo. Análise real pendente de adaptar limites de streaming com segurança.

- O titular informou ter criado o projeto Neon. Região, plano, conexão, autenticação e agendamento ainda não foram verificados no painel.
- Exportação Apple analisada localmente após elevar limite para 2 GiB. Há registros de FC, FC de repouso, HRV SDNN, passos, energia ativa, sono e treinos, além de duas rotas GPX. Unidades reconhecidas incluem count/min, ms e count. Nenhuma ausência nos campos de intervalo, origem e valor verificados. A unidade de energia não foi reconhecida pela lista restrita. Não foram persistidos valores ou amostras. Lint, typecheck, build e 15 testes passaram.
