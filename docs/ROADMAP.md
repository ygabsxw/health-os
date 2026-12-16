# Roadmap executável

Cada fase termina com evidências, testes e atualização de STATUS. Estimativas são indicativas, não promessa. Trabalho independente pode avançar com fixtures sintéticas, mas integração só é concluída com teste real.

| Fase | Entregas | Gate de aceite |
|---|---|---|
| 0 (2–4 dias) | POC Garmin, Apple Shortcuts/Actions, XML/FIT, Neon/Supabase, scheduler e custo | matriz de capacidades real ou bloqueios explícitos; payloads anonimizados; decisão ADR; nenhum gasto |
| 1 (3–5 dias) | scaffold, auth, DB migrations, ingestão, sync status, dedup, CI | acesso anônimo negado; reingestão idempotente; backup/restore; lint/typecheck/build |
| 2 (4–7 dias) | motores Recovery, TRIMP, sono, baselines, versionamento e Lab básico | testes determinísticos, missing data, backfill sem futuro, seleção de modelo |
| 3 (3–5 dias) | dashboard PWA, sono, check-in, histórico, status | responsivo iPhone/desktop, instalação, estados vazios, dados reais ou demo rotulada |
| 4 (5–8 dias) | musculação, templates, séries, PR, mapa muscular, Jiu-Jitsu, rounds | reconciliação sem duplicatas; carga por modalidade; estimativas rotuladas |
| 5 (4–7 dias) | catálogo, refeições, porções, macros, receitas, água/creatina | cálculo verificável, edição, fonte e licença; fallback manual |
| 6 (4–7 dias) | diário, relatórios, insights, IA opcional | n e incerteza, consentimento, gateway zero-cost, fallback sem IA |
| 7 (contínua) | calibração, N-of-1, energia própria, composição corporal, exames opcionais | validação temporal, comparação independente, aprovação de nova versão |

## Primeira sessão
Inspecionar repo e ferramentas; criar plano de POC com comandos reproduzíveis e `.env.example`. Não pedir chaves no chat; orientar configuração local. Fazer testes públicos/documentais e fixtures; listar ações que exigem iPhone/Garmin/conta. Registrar cada endpoint, status, campo, unidade, frequência e custo observado. Não iniciar integração completa antes de escolher fornecedor.

## Definition of Done por tarefa
Critérios explícitos, testes unitários/integração/e2e pertinentes, migração reversível ou estratégia de rollback, tratamento de erro, segurança, documentação e STATUS atualizados. Relatar comandos reais e resultados. Não marcar tarefa concluída por código não executado. Revisar diff antes de commit; não fazer push/deploy sem autorização.
