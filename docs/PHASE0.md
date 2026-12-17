# Fase 0 — roteiro de validação

Objetivo desta sessão — conferir contratos públicos, exercitar os formatos sem dados reais e identificar as medições que dependem do titular. Consulte a [matriz](CAPABILITIES.md), a [decisão técnica](ADR-0001.md) e o [estado do projeto](STATUS.md).

## Reproduzir no Mac

Na raiz do projeto, use Node 24.12+ com npm, `zip` e zsh. Dependências fixadas em `package-lock.json`. A instalação usa o registro público npm. Leia a [licença do FIT SDK](https://github.com/garmin/fit-javascript-sdk/blob/main/LICENSE.txt) antes de usar. Não é necessário configurar credenciais.

```sh
npm ci --ignore-scripts --no-fund
npm run lint
npm run typecheck
npm run build
npm test
npm run poc -- routes
npm run poc -- check tests/fixtures/shortcut.synthetic.json
npm run poc -- apple
npm run poc -- db
npm run poc -- budget
```

Após instalar, esses testes usam somente arquivos locais, banco em memória e loopback. `npm test` e `apple` precisam de permissão para escutar em `127.0.0.1`. A porta é efêmera, com opção de definir `POC_PORT` no ambiente. O servidor fecha após o replay. `npm run poc -- spec` faz duas leituras públicas no site Garmin, sem token. O comando autenticado é separado.

Não coloque exportações no repositório. Para os testes privados use uma pasta fora de qualquer sincronização, em disco criptografado. Não redirecione saídas para logs, não compartilhe arquivos, capturas, URLs assinadas ou chaves. Caso algo falhe, registre só o código ou a categoria do problema.

## 1. Garmin na sua conta

1. Entre no [Connect Web](https://connect.garmin.com/app/settings/personalApiToken) pelo navegador. Verifique se aparece a página de Personal API Key. Se houver bloqueio de região, elegibilidade ou cobrança, pare e registre o bloqueio. Não use senha no script.
2. Leia os termos exibidos. Só prossiga se aceitar o uso individual e não houver custo. Escolha **Create Key**, o menor prazo disponível e **Create**. Guarde a chave numa ferramenta segura, pois ela só aparece uma vez. Conclua em **Done**. Não use campos de chat, argumentos, arquivos do projeto ou variáveis públicas para a chave.
3. Confirme no Connect se existe uma noite já sincronizada. Não force um novo envio de dados. Escolha o dia local do relatório. No Terminal, execute o trecho abaixo. Digite a data quando solicitado e informe a chave apenas no prompt oculto. Faça isso somente se autorizar o envio da chave à própria Garmin e da data da consulta à API. O script não envia arquivos ou medições.
   
   ```zsh
   read 'day?Data do relatório (AAAA-MM-DD): '
   zsh -f scripts/garmin.zsh "$day" hrv
   ```
4. Cada execução faz uma troca e no máximo uma consulta ao domínio oficial, sem redirect ou retry automático. Limites locais de 15 s por chamada e 4 MiB por resposta. `tokenStatus` identifica a troca, `status` a consulta. Em `oauth_contract_unconfirmed`, interrompa e verifique a documentação do token sem copiar a resposta. Em 401/403 confira validade, termos e permissão. Em 429 interrompa e respeite Retry-After. A sonda só registra se o cabeçalho existe. Não provoque 429 para descobrir limites.
5. Se a primeira consulta passar e os termos permitirem, repita o comando substituindo `hrv` por uma rota por vez — `sleep`, `heart`, `summary`, `stress`, `oxygen`, `battery`, `vo2` e `activities`. Para atividades escolha um dia com sessão conhecida. Não execute em loop. Compare um dia recente com outro anterior já disponível para obter um limite inferior do histórico. Não extrapole o máximo.
6. Para cada rota registre apenas nomes de campos, tipo, presença, ausência, nulo, vazio ou misto. `success` indica leitura JSON, sem validar o significado da amostra. Compare com o Connect no próprio aparelho. Se unidade, método de HRV, origem do dispositivo, intervalo ou fuso não estiverem explícitos, mantenha pendentes. Não copie o JSON real. Após a prova revogue a chave no Connect e remova a cópia do cofre se não for usá-la.

## 2. iPhone e Watch

Por decisão do titular, executar esta prova após disponibilizar receptor HTTPS privado no site. A implementação inicial pode avançar com essa pendência registrada.


**Leitura sem rede**

1. No iPhone desbloqueado, abra Atalhos, toque em **+** e crie um atalho de teste. Busque **Buscar Amostras de Saúde** ou **Find Health Samples**. Configure frequência cardíaca nas últimas 24 h, ordenação por início e limite inicial de 5 amostras. Permita somente leitura desse tipo. Use **Contar** e visualize o resultado no aparelho. Não inclua URL, área de transferência ou salvamento de dados pessoais.
2. Em uma execução manual, use **Repetir com Cada** e examine as propriedades da variável de amostra. Marque se aparecem valor, unidade, início, fim, origem, dispositivo e identificador. Se possível, formate início e fim em ISO 8601 com offset. Repita para FC em repouso, variabilidade SDNN, passos, energia ativa e sono, autorizando cada leitura separadamente. Verifique se há diferença ao aumentar de 5 para 20. Lista vazia pode refletir permissão ou atraso.
3. Crie uma cópia sem visualização ou ação interativa. Depois de contar, use **Se** para produzir apenas os estados locais “com amostras” ou “vazio”. Salve só esse estado em **No Meu iPhone**, sem iCloud, ou use uma notificação genérica sem dados sensíveis. Teste primeiro com o aparelho desbloqueado. Se o salvamento também estiver bloqueado, registre resultado inconclusivo.
4. Em **Automação → + → Hora do Dia**, selecione um horário de teste e o atalho. Escolha execução imediata se disponível. Compare uma execução desbloqueada com outra após mais de 10 minutos de bloqueio. Registre separadamente se disparou, se pediu confirmação e se a leitura funcionou. Não reduza a proteção do aparelho. Remova a automação ao terminar.
5. Se o Watch estiver pareado, teste **Treino do Apple Watch → Qualquer treino → Ao terminar** no próximo treino normal. Compare a disponibilidade imediata e alguns minutos depois. Opcionalmente, se [Actions](https://apps.apple.com/br/app/actions/id1586435171) estiver disponível gratuitamente e você concordar com as permissões, procure **Find Workout** no iPhone, selecione o último treino e observe tipo, fonte, duração, FC e energia. Anote somente capacidades. Se a ação faltar, mantenha XML ou registro manual. Revogue permissões não utilizadas.

**Transporte sintético separado da leitura**

1. Crie outro atalho, sem ações de Saúde. Em **Dicionário**, reproduza a [fixture sintética](../tests/fixtures/shortcut.synthetic.json), com `schemaVersion` e `value` numéricos, `records` como lista de um dicionário e datas como texto. Converta o dicionário em texto JSON, visualize e salve apenas esse teste como `shortcut.synthetic.json` em **No Meu iPhone**. Transfira para o Mac por AirDrop entre seus dispositivos.
2. No Mac, substitua o caminho abaixo pelo arquivo sintético. O primeiro comando verifica estrutura e conteúdo exatos. O segundo faz dois POSTs locais com credencial aleatória em memória e verifica aceitação e duplicação.
   
   ```sh
   node scripts/poc/cli.ts check "$HOME/Downloads/shortcut.synthetic.json"
   node scripts/poc/cli.ts apple "$HOME/Downloads/shortcut.synthetic.json"
   ```
3. Para validar o POST diretamente do iOS, é necessário um receptor HTTPS privado autorizado e acessível ao aparelho. Esse passo permanece bloqueado. `127.0.0.1` no iPhone aponta para o próprio telefone. Não use túneis, webhooks de terceiros ou desative TLS. Quando houver receptor de teste, no atalho sintético selecione **Obter Conteúdo de URL → POST → Corpo JSON**, use o caminho `/api/ingest/apple-health` e um cabeçalho `Authorization` com credencial de teste descartável. Envie o mesmo lote duas vezes e confira `accepted=1` seguido de `duplicates=1`. Revogue o acesso e exclua o atalho. Nenhuma amostra real deve entrar nesse fluxo.

## 3. Arquivos no Mac

- No Saúde, abra **Resumo → foto ou iniciais → Exportar Todos os Dados de Saúde**. Salve localmente. Transfira diretamente ao Mac sem usar nuvem. No Connect, se já houver uma atividade com opção de exportar o original, baixe o ZIP ou FIT pelo próprio site. Não envie os arquivos a ninguém.
- Use nomes neutros em pasta criptografada fora do Git. O comando abaixo usa caminhos ilustrativos. Leia os relatórios somente no Mac e preserve os originais.
  
  ```sh
  node scripts/poc/cli.ts files "$HOME/HealthPrivate/export.zip"
  node scripts/poc/cli.ts files "$HOME/HealthPrivate/activity.fit"
  ```
- Também são aceitos XML e GPX soltos e ZIP com `export.xml`, `exportar.xml`, GPX ou FIT. Há leitura incremental de XML e ZIP sem extração em disco. Limites locais de 2 GiB para arquivo e total descompactado, 8 MiB por FIT, 2.048 entradas, razão máxima 100 e profundidade XML 48. O leitor recusa entidades externas, caminhos inseguros, links simbólicos no ZIP, criptografia no ZIP e falhas de integridade dos itens lidos. Uma exportação grande pode exceder o limite. Não desative as proteções. Registre a incompatibilidade.
- A saída indica contagens por tipo, unidades reconhecidas e problemas de origem, intervalo e valor. Em FIT observe presença de FC, tempo, GPS e mediana dos intervalos positivos de FC, sem interpolação. `null` significa intervalo indisponível. São indícios de cobertura. O SHA-256 remove arquivos idênticos dentro da mesma execução. Não há deduplicação persistente, extração de trajetos ou gravação em banco.

## 4. Verificação opcional nos provedores

Apenas pelo titular em conta própria Free e projeto vazio de teste. Comece pela Neon. Use Supabase se for preciso verificar a alternativa. Não use produção, teste de plano pago, cartão ou aumento automático de limite. Pare se algum passo exigir cobrança ou dados pessoais adicionais. Não vincule este repositório aos serviços.

1. Confira plano, região, usos atuais, pausa e limites contra o [ADR](ADR-0001.md). No editor SQL do projeto descartável, execute [storage.sql](../scripts/poc/storage.sql) inteiro na mesma sessão. Deve retornar 86.400 linhas na contagem, tamanhos e flags de Cron. O script termina em `ROLLBACK`. Em caso de erro, faça `ROLLBACK;` na sessão antes de sair. Uma extensão listada não comprova que o plano permite agendar.
2. No painel de Auth, procure a possibilidade de manter somente uma identidade de teste já existente e desativar cadastro público, login anônimo e provedores alternativos. No Supabase desmarque **Allow new users to sign up**. Na Neon verifique **Settings → Better Auth**. Se não conseguir manter login e bloquear cadastro ao mesmo tempo, registre falha. Para o teste real de sessão será necessário um cliente autorizado. Não use identidade pessoal adicional nem envie convites. Quando houver cliente, confirme login da conta permitida e bloqueio de cadastro, leitura sem sessão e leitura com outro titular. Não valide RLS usando credencial administrativa.
3. Em Storage crie somente um bucket privado de teste, se o plano permitir. Use um arquivo de texto contendo apenas `synthetic`. Confirme que leitura sem sessão pela URL sem assinatura não retorna o conteúdo, que a leitura autorizada funciona e que a URL temporária deixa de funcionar após expirar. Não compartilhe a URL. Remova só o objeto e o bucket de teste.
4. **Neon** — se autorizar o deploy isolado do teste, use a [CLI oficial](https://neon.com/docs/compute/functions/get-started) numa pasta local privada vazia fora do repositório. Copie apenas [schedule.ts](../scripts/poc/schedule.ts). Com `umask 077`, execute `neon link` e escolha explicitamente o projeto e branch descartáveis. Este comando pode escrever credenciais locais. Confira o destino antes de executar `neon functions deploy healthospoc --src schedule.ts`. Em **Functions → ⋮ → Manage Triggers → Create trigger → Schedule**, use nome `health-os-synthetic`, caminho `/` e cron `*/10 * * * *` em UTC. Sem tráfego no banco, observe duas execuções 204 e se o compute estava suspenso. Confira se um POST manual sem o cabeçalho recebe 401. Desative e exclua o trigger e a função. Remova as credenciais temporárias da pasta de teste. Isso testa entrega HTTP, sem testar sync ou acesso ao banco.
5. **Supabase** — no projeto descartável, se o [Cron](https://supabase.com/docs/guides/cron/quickstart) estiver disponível no Free, abra **Integrations → Cron → Jobs → Create job**. Use nome novo, cron `*/5 * * * *` e SQL `SELECT 1;`. Confirme duas execuções no histórico. Desative e remova o job. Não ative HTTP externo. Se o painel exigir upgrade, pare.
6. Registre atraso, duplicação, erro, consumo incremental e saldo. Antes de dados reais, teste exportação da base sintética e restauração em destino vazio isolado com ferramentas oficiais, valide contagem, checksum e objetos à parte. A restauração local desta fase cobre somente PGlite. Não restaure sobre banco em uso. Remova só recursos descartáveis criados para a prova.

## Registro seguro para atualizar STATUS

Preencha uma linha por tentativa sem datas de treino, nome do dispositivo, IDs, valores de saúde ou logs. Pode relatar apenas o bloqueio, sem compartilhar arquivos.

| Fonte / sonda | Ambiente e condição | HTTP ou resultado | Campos disponíveis / ausentes | Unidade, cadência e janela comprovadas | Quota e custo | Próxima verificação |
|---|---|---|---|---|---|---|
| A preencher | — | pendente | — | — | — | — |
