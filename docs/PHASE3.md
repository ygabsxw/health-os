# Fase 3 · Painel e PWA

Entre no [Health OS local](http://localhost:3000). Use **Definir ou recuperar senha** caso a conta ainda precise da primeira senha. O acesso ao painel e à demonstração exige a sessão do titular. O botão **Demonstração** abre exemplos sintéticos no navegador. **Sair da demo** descarta os exemplos e recarrega a conta.

## Usar o painel

- **Hoje** mostra recuperação em pontos, percentual da meta de sono e Strain em escala de 0 a 21. Os modelos vêm da seleção confirmada no [Lab](PHASE2.md). O painel calcula com parâmetros padrão, sem promover ajustes de uma simulação. Toque em Recuperação ou Strain para trocar o gráfico. Toque no sono para abrir os detalhes. Se houver um relatório diário Garmin compatível, carga e consumo de Body Battery aparecem separadamente. O painel não estima o nível atual a partir desses dois valores.
- **Sono** apresenta duração, meta, estágios estimados, eficiência, cochilos, despertares, dívida, horário e regularidade conforme os dados disponíveis. A barra distribui durações, sem inventar uma cronologia. Acordado e vigília após adormecer têm campos distintos. A fonte atual de sono só normaliza durações agregadas.
- **Check-in** recebe energia, fadiga, estresse e dor muscular em escala de 0 a 10. Cada resposta precisa ser escolhida. Zero é uma resposta válida. Apenas energia e fadiga persistidas entram no modelo B, que continua exigindo RMSSD e FC de repouso válidos. O check-in temporário da conta serve para conferir as respostas na aba. Ele não recalcula o histórico. Na demonstração o modelo B reage localmente ao check-in simulado.
- **Histórico** mostra 7, 14 ou 30 dias até a data escolhida. Toque em uma linha ou num dia do gráfico para detalhar. A data segue o fuso configurado, inicialmente America/Sao_Paulo. O cálculo usa apenas o que estava disponível até o fim de cada dia. Uma sincronização tardia pode deixar um dia passado sem pontuação. Um traço indica ausência, inclusive quando o método da HRV ou a sessão de treino ainda não foram confirmados.
- **Fontes** mostra horários, falhas, quantidades e duplicatas. O aviso de dados antigos usa 36 horas como critério operacional inicial. Atualizar consulta o Health OS sem disparar ingestão. A navegação fica na lateral do desktop e na parte inferior do celular.

## Persistência no banco existente

Com a gravação remota bloqueada ou a tabela ausente, o formulário mostra **Aplicar nesta aba**. Os valores ficam apenas na memória da página. Sair, abrir o Lab, atualizar ou mudar de dia descarta o registro temporário. Não há fila para envio futuro.

Para adicionar a estrutura no Neon definitivo, use **Connect** na branch correta, selecione `neondb_owner`, desligue **Connection pooling** e copie a URI completa. No diretório do projeto rode

```sh
zsh -f scripts/admin.zsh migrate
```

Cole a URI no prompt oculto. O comando identifica as tabelas existentes e aplica só as migrações pendentes em ordem, incluindo a [002](../migrations/002_lab.sql) e a [003](../migrations/003_checkins.sql). Não coloque a URI administrativa no ambiente web. O app usa `health_app`. A migração não habilita envio de informações pessoais. Mantenha `ALLOW_REMOTE_HEALTH=false` enquanto não houver autorização explícita para armazenamento externo. Essa opção também controla outras rotas de dados de saúde. Revise as credenciais já expostas antes de usar dados reais.

Com persistência autorizada e tabela disponível, **Salvar check-in** grava apenas o dia atual. Uma edição cria outra revisão. Repetir as mesmas respostas mantém a revisão existente. Se outra aba gravou antes, atualize a página e confira a última versão. A [rotina de backup](PHASE1.md) inclui o diário no manifesto criptografado v3 e aceita formatos v1 e v2. Uma restauração v3 requer as três migrações. Em caso de rollback, preserve as tabelas, retorne à versão anterior do app e use o backup mais recente com suporte ao diário.

## Instalar

O servidor local atende somente o Mac. A instalação no aparelho requer que o site esteja acessível ao iPhone via HTTPS. Nenhum endereço externo foi publicado. Depois de autorizar e preparar a hospedagem privada, siga o [guia da Apple para apps da web](https://support.apple.com/pt-br/guide/iphone/iphea86e5236/ios).

1. No Safari do iPhone, abra o endereço HTTPS do Health OS e toque em **Compartilhar**.
2. Escolha **Adicionar à Tela de Início**, ative **Abrir como App da Web** e confirme em **Adicionar**.
3. Abra pelo ícone, entre com a conta do titular e confira Hoje, Sono e Histórico. Saia e reabra para verificar que a sessão privada foi encerrada.

O service worker da versão de produção armazena somente ícones, ilustração pública e página de reconexão. Nenhuma API, tela privada ou URL com parâmetros entra na lista de cache. Offline, uma nova navegação para a raiz ou o Lab mostra a página de reconexão. Uma tela já aberta pode manter informações na memória até sair. O logout limpa a sessão e solicita limpeza de armazenamento e cache. Uma página recuperada pelo histórico do navegador revalida o acesso.

## Contratos

- `GET /api/dashboard` recebe opcionalmente `end=AAAA-MM-DD`. Retorna 30 dias com as variantes selecionadas, check-ins, estado das fontes e modo de persistência. Não retorna originais, tokens ou IDs internos.
- `POST /api/checkin` aceita JSON com `day`, `revision` (zero no primeiro envio), `energy`, `fatigue`, `stress` e `soreness`. Limite de 512 bytes, origem confiável, sessão do titular e política de envio verificados no servidor. Responde com a revisão. Conflitos de data ou revisão retornam HTTP 409.
