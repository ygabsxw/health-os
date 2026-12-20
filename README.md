# Health OS

Painel privado de saúde, sono, carga cardiovascular, treinos, nutrição, energia e coaching com IA. Implantado em **Cloudflare Workers** (`vinext`) com **Neon PostgreSQL (RLS + append-only)** e **Neon Auth**.

## Navegação principal (5 hubs)

- **Hoje (`/`)**: resumo diário, recuperação, strain, drill-down de sono (com qualidade composta 50/25/15/10), energia/bateria e briefing diário da IA.
- **Treinos (`/treinos`)**: registro com cronômetro isolado, fichas (criar/duplicar/editar/excluir), catálogo local com **939 exercícios** normalizados (lazy-loaded), mapa muscular interativo e acessível por teclado, calendário e reconciliação FIT/GPX/Apple Saúde.
- **Nutrição (`/nutricao`)**: base brasileira **TACO/TBCA** (121 alimentos com medidas caseiras e apelidos), entrada rápida por voz, código de barras (com câmera `BarcodeDetector` + Open Food Facts) e foto, além de **TDEE adaptativo**.
- **Diário (`/journal`)**: check-ins, hábitos diários, notas e comparação de impacto.
- **Insights (`/insights`)**: tendências, associações e **AI Coach** persistente multi-turn com SSE e cadeia de fallback entre provedores (`gemini`, `groq`, `openrouter`, `qwen`, `ollama`).
- **Configurações (`/configuracoes`)**: perfil, metas, composição corporal (com exclusão append-only), fontes Garmin/Apple Saúde, exportação segura (JSON/CSV) e atalhos para **Algorithm Lab (`/lab`)** e **Calibração (`/lab/calibracao`)**.

## Segurança e Privacidade

- **Append-only + RLS (`health_app`)**: nenhuma permissão `DELETE`/`UPDATE` para a role de aplicação; exclusões usam tombstones auditáveis.
- **Zero-egress por padrão na IA**: provedores externos só são chamados após consentimento explícito; Gemini gratuito é bloqueado; chamadas HTTP externas ficam desacopladas de transações Postgres.
- **CSP estrito + `Permissions-Policy`**: sem estilos inline em produção; câmera e microfone liberados apenas para a própria origem.
- **Backup criptografado**: `scripts/backup.ts` (AES-256-GCM, v13 / 21 tabelas).

## Comandos locais

```sh
npm run dev          # Next.js local (127.0.0.1)
npm run dev:vinext   # Vite/Vinext local (porta 3001)
npm run lint         # Biome check
npm test             # Vitest (inclui PGlite com RLS)
npm run typecheck    # next typegen + tsc --noEmit
npm run build        # Next build + privacy check
npm run build:vinext # Vinext/Cloudflare build + privacy check (dist/)
```
