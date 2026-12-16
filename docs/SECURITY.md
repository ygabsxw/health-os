# Segurança e privacidade — critérios obrigatórios

- Repositório privado; conta única allowlisted, signup público desativado. Auth gerenciada ou solução comprovada; não criar autenticação criptográfica própria. Sessões seguras HttpOnly/Secure/SameSite, CSRF em mutações quando aplicável.
- RLS/isolamento por owner e testes de acesso negativo; serviço privilegiado apenas server-side, role mínima. Nenhum segredo NEXT_PUBLIC. Tokens de ingestão aleatórios, hash em repouso, escopo, expiração, revogação e rotação. Comparação segura, rate limiting, proteção replay com batchId/idempotency key e janela adequada.
- Validar schemas, tamanhos, timestamps, formatos e unidades; uploads privados, URLs assinadas curtas, limites de descompressão e parser seguro. Não confiar em conteúdo importado ou instruções vindas de IA/catálogos.
- TLS, CSP, headers, dependências auditadas, logs redigidos sem dados fisiológicos/tokens/URLs assinadas. Não incluir dados pessoais em analytics, crash reporting, CI, fixtures ou prompts Codex.
- Classificar dados públicos, privados e sensíveis; bloquear egress sensível por default. Consentimento granular para IA, provedor/modelo e tipo de dado; revogação, auditoria e opção local. Não armazenar prompts completos sensíveis por padrão.
- Backup criptografado local, exportação JSON/CSV + originais, manifesto e checksum, teste de restauração. Exclusão explícita e política de retenção; não apagar única cópia em limpeza automática. Cache PWA apenas público; limpar sessão/cache privado no logout.
- Testes de autorização, IDOR, token inválido/revogado, duplicação/replay, payload grande, upload malicioso, prompt injection e falha de provedor. Bloquear deploy público se falhar.
