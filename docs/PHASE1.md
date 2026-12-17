# Fase 1 — operação privada

A base local funciona sem conta para testes. O login fica desabilitado sem configuração. Não há usuário de demonstração, cadastro ou atalho de autenticação. Use Node 24.12+ com npm e zsh. No Mac, o Playwright usa Chrome instalado em um perfil temporário. Os testes não acessam seu navegador pessoal.

## Executar sem usar serviços externos

Na raiz do projeto, em um checkout novo, instale com `npm ci --ignore-scripts --no-fund` e execute `npm run setup` uma única vez. A instalação consulta o registro público npm. Neste Mac ambos os requisitos já estão preparados. O setup cria `.env.local` com permissão 0600 e segredo aleatório, e recusa sobrescrita.

```sh
npm run lint
npm run typecheck
npm test
npm run build
npm run e2e
npm start
```

Abra [localhost](http://localhost:3000). Sem configuração, a tela pública informa que o login está desativado. Em outra aba, [status](http://localhost:3000/api/sync/status) deve responder 401 sem sessão. Encerre com Control+C. Para editar código sem credenciais use `npm run dev`. Para testar com credenciais use o build de produção local.

`npm run privacy` verifica regras de exclusão, arquivos rastreados, permissões e prefixos públicos. O build executa também `npm run privacy -- --bundle` para procurar valores privados configurados nos arquivos JS, CSS e mapas estáticos. A busca literal é uma defesa adicional e não detecta toda transformação possível. Mantenha o Git privado. Não use `git add -f`, dados reais em fixtures, URLs com tokens, dumps no diretório do projeto nem capturas com credenciais. Em caso de exposição, revogue e gere novamente a credencial afetada. Mantenha o segredo de sessão exclusivo por ambiente.

## Login no Safari em desenvolvimento

Use `npm run dev` e abra `http://localhost` na porta exibida pelo terminal. As rotas com sessão aceitam a origem do próprio endereço em desenvolvimento. Em HTTP de loopback, o app usa um cookie HttpOnly de até uma hora para compatibilidade com o Safari e valida a sessão com o Neon. Para acesso pelo IP da rede, execute o Next com HTTPS, um certificado confiável que inclua o IP e vinculação à interface da rede. A autenticação mantém o cookie Secure nesse caso. A recuperação de senha também depende dos domínios de redirecionamento autorizados no Neon.

## Conectar o Neon definitivo

Use o projeto Health OS no plano Free e a branch `production`. Configure a Auth URL e o UUID da sua conta no `.env.local`. Mantenha o cadastro público desativado e habilite o login local quando a conta tiver uma senha.

1. Em **Connect**, selecione `neondb_owner`, desligue o pooling e copie a URI administrativa. Se a estrutura ainda não existir, rode `zsh -f scripts/admin.zsh migrate` e cole a URI no prompt oculto. No banco atual, a 001 foi aplicada. O mesmo comando instala a [002 do Lab](PHASE2.md) se estiver ausente.
2. Se `health_app` ainda estiver sem senha, rode `zsh -f scripts/admin.zsh configure-app` e cole a URI administrativa no prompt oculto. O script cria a senha e grava a URI de `health_app` no `.env.local`. A alteração de senha por SQL pode aparecer no monitoramento da Neon.
3. Confirme a conexão e o login pelo app. Mantenha `ALLOW_REMOTE_HEALTH=false` até autorizar o envio de dados pessoais.

## Backup, exportação e restauração

O teste automático usa duas instâncias locais PGlite. Para o ensaio manual use dois clusters PostgreSQL de teste locais, independentes e inicialmente vazios, com o mesmo UUID sintético em `HEALTH_OWNER_ID`. Aplique a migração no primeiro e insira a fixture com `npm run smoke` usando um token Apple local. O administrador precisa poder criar roles. Em cada prompt confira o destino. As URLs locais aceitam apenas localhost ou 127.0.0.1 para conexão sem TLS. Para Neon o cliente exige verificação de certificado. Restauração remota fica bloqueada por padrão.

Use pastas privadas previamente criadas em discos criptografados fora de sincronização, com chave independente da cópia. Substitua os caminhos nos exemplos. Não perca a chave. Arquivos existentes não são sobrescritos.

```sh
node scripts/admin.ts keygen "$HOME/Cofre/health.key"
zsh -f scripts/admin.zsh backup "$HOME/Backups/health.enc" "$HOME/Cofre/health.key"
# Nos dois comandos seguintes, informe apenas a URI do segundo cluster vazio
zsh -f scripts/admin.zsh migrate
zsh -f scripts/admin.zsh restore-empty "$HOME/Backups/health.enc" "$HOME/Cofre/health.key"
```

Backup lógico em snapshot consistente, com manifesto versão 1, originais JSONB, amostras, resumos, jobs, CSV das métricas e SHA-256 por tabela. AES-256-GCM com chave aleatória de 32 bytes e nonce aleatório por arquivo. Restauração transacional e comparação de checksums após inserção. Não inclui contas Neon, tokens, arquivos externos ou objetos. Reemitir tokens separadamente. Limite de 64 MiB de conteúdo antes de criptografar, com processamento em memória. Planejar exportação em fluxo antes de importar histórico grande.

Para uma exportação deliberada em texto claro, `node scripts/admin.ts export "$HOME/Backups/health.enc" "$HOME/Cofre/health.key"` gera manifesto e CSV em subpasta de `.private`. Use só em volume criptografado. Nunca versione ou publique essa pasta. Não há expurgo automático. Para rollback preserve o original, volte ao build anterior e restaure em destino separado se necessário. Não apague tabelas nem a única cópia.

## Contratos e limites

- Apenas login e logout por POST de mesma origem, verificação de sessão no servidor, allowlist por UUID. Nenhuma rota genérica de cadastro. Status retorna somente metadados da última execução por fonte, sem payloads. Sessão e APIs privadas sem cache. Autenticação de ingestão é independente da sessão.
- `POST /api/ingest/apple-health` recebe JSON v1 com [exemplo sintético](../tests/fixtures/shortcut.synthetic.json), Bearer de escopo apple, até 200 registros e 128 KiB. Aceita FC e FC de repouso em count/min, SDNN em ms, passos em count, energia ativa em kcal e SpO₂ em %. São unidades do contrato interno. A unidade de energia do export pessoal ainda precisa de mapeamento. Validação atômica, sem dados ausentes convertidos em zero.
- `POST /api/sync/garmin` aceita Bearer garmin, JSON de até 1 KiB com batchId, endpoint da [matriz](CAPABILITIES.md) e day ISO, um dia por chamada entre hoje e 30 dias atrás no fuso configurado. Janela definida pelo app. Uma resposta por endpoint e dia, incluindo só a primeira página de atividades. Armazena o documento como JSONB e normaliza durações de sono em segundos. Não assume unidade ou método de HRV. Falhas persistem código genérico e espera mínima de 60 segundos, respeitando Retry-After. Nova tentativa manual. Sem cron, paginação automática ou backfill nesta versão.
- Reenvio idêntico retorna duplicatas. Troca de conteúdo no mesmo batchId concluído gera 409. Um ID externo com conteúdo novo em outro lote mantém uma revisão, sem apagar originais. Sem ID, usa hash canônico. Correlação de fontes diferentes, fusão de treinos e escolha de revisões para cálculo ficam para as fases dos respectivos domínios.
- Limites por processo por minuto de 8 logins, 60 chamadas Apple e 12 Garmin, com limites adicionais por jobs no banco e lock por fonte. Antes de publicar, validar limitação distribuída na borda, HTTPS, cookies no navegador real e o provedor. O contexto RLS é configurado por transação pelo servidor. A credencial SQL pode mudar esse contexto e jamais deve ir ao navegador.
- CI em [workflow manual](../.github/workflows/ci.yml), sem deploy, segredos ou agenda. Verificar franquia e bloqueio de gastos antes de acionar. Nenhuma execução remota necessária para testar localmente.
