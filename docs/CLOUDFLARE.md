# Colocar o Health OS no Cloudflare

## Preparar o Worker

O destino é **Cloudflare Workers**. O Health OS precisa de um servidor para autenticação, API, sessão e conexão ao Neon. A base permanece no Neon. O adaptador recomendado na documentação consultada é o [vinext](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/).

Na raiz do projeto, prepare a integração sem cache de páginas, cache de dados ou serviço de imagens.

```sh
npx vinext check
npx vinext init --platform=cloudflare --name health-os --cdn-cache=none --data-cache=none --image-optimization=none
npm run build:vinext
npm run start:vinext -- --host 127.0.0.1 --port 4179
```

Em outra janela, confira os códigos esperados na prévia.

```sh
for route in / /lab /api/dashboard /manifest.webmanifest /sw.js; do
  curl --silent --show-error --output /dev/null --write-out "$route %{http_code}\n" "http://127.0.0.1:4179$route"
done
```

Resultados esperados em ordem: 200, 307, 401, 200 e 200. O projeto passou nessa checagem em cópia temporária sem segredos. A CLI reportou cinco alertas moderados na árvore gerada. Revise `npm audit` para o destino antes de enviar dados reais. Conexão real via `pg`, Neon Auth e cookies ainda precisam de teste no Worker. O diagnóstico de compatibilidade é estático.

Com autorização para publicar, entre no Cloudflare, confirme o destino, o plano gratuito e o nome do Worker. Comece com as integrações desligadas e sem segredos. Use a [CLI documentada pelo Cloudflare](https://developers.cloudflare.com/workers/static-assets/migration-guides/vercel-to-workers/nextjs/).

```sh
npx cf auth login
npm run deploy:vinext
```

No dashboard, abra **Workers & Pages → health-os → Settings → Variables and Secrets**. O endereço HTTPS do Worker será a origem exata do app, sem barra final. Cadastre também o endereço autorizado de redirecionamento no Neon Auth com o cadastro público desativado. [Segredos no Cloudflare](https://developers.cloudflare.com/workers/configuration/secrets/).

| Nome | Valor |
|---|---|
| `APP_ORIGIN` | Endereço HTTPS do Worker |
| `APP_TIMEZONE` | `America/Sao_Paulo` |
| `HEALTH_OWNER_ID` | UUID do titular |
| `ENABLE_NEON_AUTH` e `ENABLE_NEON_DB` | `true` para iniciar a validação do login e do banco |
| `NEON_AUTH_BASE_URL` | URL do Neon Auth |
| `NEON_AUTH_COOKIE_SECRET` | Segredo novo exclusivo do Worker, no mínimo 32 caracteres |
| `DATABASE_URL` | URI da role `health_app`, com credencial rotacionada |
| `ALLOW_REMOTE_HEALTH` | `false` durante a prova sintética |
| `ENABLE_GARMIN` | `false` até a etapa Garmin |

Use tipo **Secret** para credenciais. A URL administrativa fica no terminal do Mac, em prompt oculto, quando o script solicitar. Valide no domínio HTTPS o login, a sessão depois de recarregar, o acesso anônimo negado e a conexão do painel com o banco. Confira o funcionamento da verificação TLS e das transações no Worker antes de considerar ajustes de driver. Nunca desligue TLS para contornar uma incompatibilidade.

Se o formulário estiver ativo e o envio do login retornar 403, confira `APP_ORIGIN` em **Runtime variables and secrets → Production**. O valor deve ser exatamente a origem exibida pelo navegador, incluindo `https://` e o domínio utilizado, sem caminho, barra final, aspas ou espaços.

## Escolher a fonte

| Fonte | Uso no Health OS |
|---|---|
| ZIP do Apple Saúde | Arquivo histórico. O fluxo de Treinos usa o XML para extrair atividades. O app ainda não importa o ZIP como histórico completo de métricas. |
| Atalho do iPhone | Envia pequenas amostras normalizadas ao receptor Apple por HTTPS. O relógio precisa ter sincronizado os dados com o Saúde no iPhone. |
| Garmin Connect | A sincronização normal consulta a Personal API diretamente pelo backend, por endpoint e dia. Um ZIP geral da Garmin não é necessário para esse fluxo. |

Se o Garmin também escrever no Saúde, selecione a fonte Apple Watch quando o Atalho expuser essa informação. Uma amostra reenviada é deduplicada pelo próprio identificador ou pelo conteúdo normalizado. Registros provenientes de integrações diferentes podem carregar identificadores distintos.

## Exportar um histórico Apple

No iPhone, abra **Saúde → Resumo → foto ou iniciais → Exportar Todos os Dados de Saúde**. Guarde o ZIP localmente ou transfira-o ao Mac com AirDrop. Para reconciliar treinos, descompacte no Mac, abra **Treinos → Reconciliar com Garmin e Apple Saúde** e selecione o XML de exportação. Confirme só as correspondências desejadas. [Instruções oficiais da Apple](https://support.apple.com/pt-br/guide/iphone/iph5ede58c3d/ios).

## Testar o Atalho com um lote sintético

No Mac, gere um token Apple de ingestão com escopo próprio. O script usa a URL administrativa somente no prompt e grava o token em um arquivo privado de extensão `.key` na pasta `.private`.

```sh
zsh -f scripts/admin.zsh rotate apple
```

No iPhone:

1. Abra **Atalhos → +**, nomeie **Health OS — teste Apple** e adicione uma ação **Texto**.
2. Cole o conteúdo integral da [fixture sintética](../tests/fixtures/shortcut.synthetic.json). O corpo deve preservar os campos e tipos do exemplo.
3. Use **Definir Nome** sobre a saída do Texto para produzir o arquivo `lote.json`.
4. Adicione **Obter Conteúdo de URL**. Informe `https://SEU-WORKER/api/ingest/apple-health`, selecione **POST** e adicione `Content-Type: application/json` e `Authorization: Bearer TOKEN_DE_INGESTÃO`. Em **Corpo da solicitação → Arquivo**, selecione a saída de **Definir Nome**. O token vai apenas no cabeçalho e deve ficar no seu atalho privado.
5. Adicione **Mostrar Resultado**. Execute duas vezes com o mesmo corpo. Confira `accepted: 1` na primeira execução e `duplicates: 1` na segunda. Se o mesmo lote já tiver sido usado, ele será duplicado nas duas. [Requisições POST no Atalhos](https://support.apple.com/en-euro/guide/shortcuts/apd58d46713f/ios).

Com o teste HTTPS concluído, revogue ou rotacione o token de teste. Dados reais só entram após autorização e a configuração deliberada de `ALLOW_REMOTE_HEALTH=true`.

## Ler uma métrica real do Apple Watch no iPhone

1. Com o iPhone desbloqueado, duplique o atalho de teste. No início adicione **Buscar Amostras de Saúde**. Selecione **Frequência cardíaca**, últimas 24 horas e limite inicial de cinco amostras. Se disponível, filtre a origem Apple Watch. Conceda somente a permissão de leitura necessária.
2. Filtre amostras do mesmo tipo. Se a lista estiver vazia, mostre um aviso e use **Parar Este Atalho**.
3. Use **Repetir com Cada Item**. Para cada amostra, crie um dicionário com `metric: heartRate`, `start` e `end` das datas da amostra formatadas em ISO 8601 com fuso, `value` numérico em batimentos por minuto, `unit: count/min` e `source` consistente. Use o nome verdadeiro da fonte se estiver disponível. Se não houver metadado de origem, use um rótulo estável como `apple-health-shortcuts`. Não marque como Apple Watch uma origem que você não verificou.
4. Ao terminar a repetição, monte um dicionário de lote com `schemaVersion` **numérico** igual a `1`, `batchId` em texto único, por exemplo um UUID, e `records` como **lista** de dicionários. Use a representação JSON desse dicionário no corpo POST do passo anterior. Batches aceitam até 200 amostras e 128 KiB.
5. Execute manualmente e confira apenas os contadores. Reenvie deliberadamente as mesmas amostras, preservando fonte, horários e valores. Só depois teste uma automação pessoal no iPhone, incluindo o comportamento com o aparelho bloqueado. A disponibilidade de campos e execução em segundo plano precisam ser verificadas no iPhone real.

Frequência cardíaca é um teste de transporte. O painel só passa a mostrar métricas derivadas que tenham fonte normalizada e dados suficientes. O receptor aceita FC, FC de repouso, HRV SDNN, passos, energia ativa e SpO₂. [Contrato das amostras](PHASE1.md).

## Testar Garmin em um dia

Com armazenamento real autorizado, cadastre a chave Garmin apenas como **Secret** do Worker e habilite `ENABLE_GARMIN=true`. Emita um token separado no Mac com `zsh -f scripts/admin.zsh rotate garmin`. Envie um POST a `/api/sync/garmin` com o token Garmin. Para sono, o corpo contém `batchId` único, `day` em `AAAA-MM-DD` e `endpoint` igual a `sleep`. A janela aceita hoje e os 30 dias anteriores no fuso do app. Use uma data com sono sincronizado e confirme o resultado em **Fontes**. Em seguida, use `activities` para um dia de treino e confira **Treinos**. A paginação e o backfill automático seguem pendentes. [Contratos e limites](PHASE1.md).

No zsh do Mac, cole o endereço HTTPS do Worker e a chave do arquivo privado Garmin somente quando solicitado. Use uma data dentro da janela suportada.

```zsh
read -r 'worker_url?Endereço HTTPS do Worker: '
read -r 'garmin_day?Dia do sono (AAAA-MM-DD): '
read -rs 'ingest_key?Token Garmin de ingestão (oculto): '
print
printf 'header = "Authorization: Bearer %s"\n' "$ingest_key" |
  curl --config - --proto '=https' --silent --show-error --fail-with-body \
    --header 'Content-Type: application/json' \
    --data "$(printf '{"batchId":"garmin-sleep-%s-v1","day":"%s","endpoint":"sleep"}' "$garmin_day" "$garmin_day")" \
    "${worker_url%/}/api/sync/garmin"
unset ingest_key
```

Para atividades, troque o identificador do lote e o endpoint para `activities`. Um lote repetido com o mesmo conteúdo verifica idempotência. Para uma nova consulta deliberada daquele dia, use outro identificador. A chave Garmin Personal API fica no servidor e o token Garmin de ingestão autentica apenas a chamada ao Health OS.

## Sincronização automática e pelo painel

Com `ENABLE_GARMIN=true`, `GARMIN_API_KEY` configurada e `ALLOW_REMOTE_HEALTH=true`:

- **Cron Trigger no Worker**: o entrypoint `./src/worker.ts` agenda a execução automática quatro vezes ao dia (`17 10,14,19,1 * * *` em UTC, equivalente a 07:17, 11:17, 16:17 e 22:17 em `America/Sao_Paulo`) para buscar os últimos 2 dias de `sleep`, `summary` (FC de repouso, estresse, passos, calorias), `battery`, `activities`, `hrv`, `oxygen`, `vo2` e arquivos `.FIT` das atividades para extração de série contínua de FC, trocando o token Garmin uma única vez por execução.
- **Botões em Fontes**: na aba **Fontes** do painel, os botões **Sincronizar agora** (últimos 2 dias), **Importar últimos 7 dias** e **Importar histórico (30 dias)** chamam `POST /api/sync/garmin/run` em blocos seguros para o limite do Worker, eliminando comandos manuais no terminal.
- **Registros retroativos**: dias anteriores importados depois da meia-noite passam a aparecer normalmente em **Hoje**, **Sono**, **Recuperação**, **Strain**, **Histórico** e **Diário e insights** (com base provisória a partir de 3 dias para Recuperação e FC máx. configurável via `USER_MAX_HR`); o **Algorithm Lab** continua aplicando corte estrito por instante de ingestão e janela mínima de 14 dias.
