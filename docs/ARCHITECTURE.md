# Arquitetura e dados

## Stack proposta (ADR inicial)
Next.js App Router + TypeScript strict, Tailwind, Recharts, Zod, PostgreSQL, migrations SQL, Vitest e Playwright. Monólito modular; Vercel Hobby se elegível para uso pessoal. Neon candidato preferencial por capacidade/scale-to-zero e possíveis triggers; Supabase alternativa por Auth, RLS, storage e Cron integrados. Escolher após POC de limites, autenticação, agendamento, backup e custo. Não implementar dois backends completos. GitHub Actions agendado como contingência, não relógio confiável. Verificar planos atuais; nenhum fallback pago automático.

## Estrutura proposta
```text
src/app/{(auth),(dashboard),api}/
src/components/
src/domain/{health,training,nutrition,habits}/
src/engines/{recovery,cardiovascular,muscular,sleep,energy,statistics}/
src/integrations/{garmin,apple-health,fit,food,exercises}/
src/ai/{providers,tools,prompts,privacy}/
src/db/  src/server/  src/validation/
migrations/  tests/{unit,integration,e2e,fixtures}/  scripts/  docs/
```
Domínio e motores puros, independentes de React, DB e IA. Adaptadores externos normalizam para contratos internos. Rotas finas, serviços server-only, transações e testes. Usar interfaces apenas em fronteiras reais.

## Modelo lógico (não é DDL final)
Todas as tabelas privadas com owner_id, timestamps UTC e políticas de acesso. UUIDs para entidades; amostras densas podem usar chaves compostas. Datas locais derivadas com timezone original; preservar offset e intervalo. Unidades explícitas.

| Grupo | Entidades e campos principais |
|---|---|
| Ingestão | data_sources(provider,device,capabilities), sync_jobs(status,cursor,attempt,error_code), raw_records(source,external_id,hash,payload_ref,observed_at), raw_files(object_key,sha256,format) |
| Fisiologia | heart_rate_samples(ts,bpm,quality,placement), hrv_samples(ts,value_ms,method,window), health_samples(metric,value,unit,interval), daily_metrics(local_date,metric,value,coverage,source), sleep_sessions(start,end,timezone), sleep_stages(start,end,stage) |
| Treino | workouts(type,start,end,status), workout_sources(workout_id,source,external_id), workout_rounds, exercises, muscles, exercise_muscles(role,coefficient), strength_sets(reps,load_kg,rir,rpe,rest_s,side,set_type), muscle_load_events |
| Nutrição | food_catalog(source,external_id,version,basis), food_nutrients(nutrient,unit,amount), meals, meal_items(quantity_g,nutrient_snapshot), recipes, body_measurements |
| Diário | habit_definitions, habit_events(value,unit,time), daily_checkins, experiments, experiment_observations |
| Algoritmos | algorithm_versions(metric,version,config_hash), model_parameters, computed_metrics(version,period,value,unit,confidence,input_snapshot,as_of,run_id), model_selections, evaluation_runs |
| Operação | user_settings, ingestion_tokens(hash,scope,expiry), ai_insights(model,prompt_version,source_refs), audit_events |

Unique source+external_id+record_type+owner; fallback hash canônico para dados sem ID. Correções mantêm revisões. Índices por owner/metric/time; particionamento só após medir. SpO2 suporta 100.00 (numeric(5,2) ou equivalente). Restrições para intervalos, unidades, valores impossíveis e RIR não negativo. Não tratar valores ausentes como zero.

## Fluxo e deduplicação
Ingestão autenticada -> validar -> persistir bruto -> normalizar -> reconciliar -> calcular -> apresentar. Dedup de treinos por tipo, overlap, horário e duração; overlap >50% é candidato, não descarte automático. Preservar ambos originais e permitir merge/unmerge. Selecionar fonte por métrica e intervalo, não somar passos/calorias/FC duplicados. Garmin preferida para sono e HRV noturna; Apple para GPS/dinâmica quando disponível; manual para força e rounds. Não misturar SDNN e RMSSD. Conflitos auditáveis e escolha manual.

## Contratos iniciais
`POST /api/ingest/apple-health`: token escopado, schemaVersion, batchId, records[{externalId?,metric,start,end,value,unit,source,device?,metadata?}]; resposta accepted/duplicates/rejected e requestId. `POST /api/sync/garmin`: autenticação de job, janela/cursor limitados, jobId. `GET /api/sync/status`: sessão privada. `POST /api/algorithms/recompute`: versão, intervalo, dryRun; processamento em lotes, idempotente. `GET /api/metrics`: intervalo, metric, version opcional. Não expor raw payload por padrão. Contratos definitivos documentados após POC.

## Armazenamento
Estimativa de 60–150 bytes/amostra antes de overhead adicional: 1 min ~32–79 MB/ano; 5 s ~378–946 MB/ano; 1 s ~1,9–4,7 GB/ano. Medir bytes reais por dia, índices e egress. PG para dados consultáveis, arquivos FIT/XML/GPS e payloads densos comprimidos em storage privado ou arquivo local criptografado. Agregações para dashboard; preservar original antes de compactar/remover cópia. Backup exportável e restauração testada. Fotos de refeição descartadas por padrão; mídia externa licenciada. Limites de tamanho, retenção configurável, alertas em 70/90% de quota.
