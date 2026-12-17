# Fase 2 · Algorithm Lab

Abra [o site local](http://localhost:3000), entre com a conta do Health OS e clique em **Abrir Algorithm Lab**. Se ainda não tiver senha do site, use a recuperação de senha na tela de entrada. O envio do link depende da configuração do Neon Auth. As senhas do banco são exclusivas da conexão PostgreSQL.

- **Demonstração** calcula um exemplo sintético no navegador. Alterne variantes e ajuste os parâmetros. O exemplo não altera suas preferências.
- **Arquivo local** lê JSON normalizado no navegador. Selecione o período e clique em **Simular**. O arquivo não é enviado, gravado ou mesclado com dados da conta.
- **Meus dados** simula com as fontes já normalizadas. A curva mostra a variante destacada em cada grupo e a tabela permite consultar cada dia. Uma lacuna indica valor indisponível. A cobertura se refere aos sinais ou intervalos disponíveis. Confiança indica completude segundo as regras do modelo, sem validade clínica.
- Após a migração, **Confirmar modelos principais** salva apenas as três escolhas. Parâmetros numéricos pertencem à simulação e ficam registrados junto aos cálculos salvos. Para gravar no Neon, o bloqueio de dados remotos precisa ter sido liberado pelo titular. **Recalcular e salvar período** registra todas as variantes e os motivos de indisponibilidade. **Ver histórico salvo** mostra as execuções desta versão.

## Atualizar o banco definitivo

A simulação funciona com a estrutura 001. Para habilitar preferências e histórico, abra **Connect** na branch existente, selecione a role administrativa `neondb_owner`, desligue **Connection pooling** e copie a **Connection string** completa. Confira o destino. Na raiz do projeto execute uma vez

```sh
zsh -f scripts/admin.zsh migrate
```

Cole a URI no prompt oculto e pressione Enter. O script identifica a estrutura existente e aplica apenas as migrações ausentes, inclusive a [003 do diário](PHASE3.md). Não troque a URL de `health_app` pela administrativa. Não precisa recriar roles, redefinir senha para migrar ou configurar outra base. Recarregue a tela. A [002](../migrations/002_lab.sql) cria duas tabelas com RLS em transação. A aplicação só lê e insere. Em caso de rollback volte à versão anterior do código e preserve as tabelas. Use o utilitário de backup atualizado para incluir cálculos e preferências. Backups novos com essas tabelas exigem a 002 no destino. A restauração aceita também o formato anterior.

## Contrato de arquivo local

Exemplo sintético mínimo para um dia. Use JSON com até 4 MiB e 366 entradas. Escolha o dia do exemplo como último dia. O formato é específico do Lab. XML/ZIP Apple e FIT não entram diretamente aqui.

```json
[
  {
    "source": "synthetic",
    "availableAt": "2026-01-10T09:00:00-03:00",
    "input": { "day": "2026-01-10", "sleep": 420, "inBed": 460, "rhr": 60, "rmssdMs": 45, "restDay": true }
  }
]
```

Cada entrada representa um dia completo conhecido em `availableAt`. Uma correção inclui todos os campos que continuam válidos. Omitir campos desconhecidos. Usar uma única fonte reconciliada para cada medida. Não preencher RMSSD com SDNN ou HRV sem método confirmado. Os [contratos](../src/engines/contracts.ts) validam datas, intervalos, limites e configuração.

- Sono em minutos. `start` e `wake` são instantes com fuso. O dia é o do despertar no fuso configurado. `freeDay` distingue dias livres e dias com compromisso. O ponto médio usa o intervalo real e a hora local. Variabilidade é o desvio quadrático médio circular em minutos. Jet lag social é a distância circular entre as médias dos grupos. A janela inclui o dia e os 30 anteriores. O sono acordado reportado pela fonte não define WASO nem tempo na cama.
- `nap` e `priorStrain` referem-se ao período anterior à noite avaliada. Para uma meta dinâmica, informe ambos, inclusive zero quando confirmado. A dívida soma déficits das cinco noites anteriores contra a meta fixa. Os cochilos descontam apenas da meta dinâmica. Metas iniciais de 465 min e faixa de 360 a 600 min são parâmetros experimentais.
- `sessions` contém sessões reconciliadas com `durationSeconds`, `rpe` opcional e `samples` em ordem crescente de segundos desde o início. Cada amostra possui `second`, `bpm` e opcionalmente `artifact`. O intervalo usa o valor da esquerda. Excluir os dois intervalos adjacentes a amostra nula ou marcada e lacunas acima de 30 s. Cobertura mínima inicial de 80% por sessão. Não extrapolar as pontas. Configurar FC máxima para TRIMP, repouso e coeficientes explícitos para Banister, referência positiva por variante para Strain. Somar cargas brutas antes da transformação. `restDay` indica descanso confirmado.
- Recovery usa 14 a 30 observações anteriores por sinal, mediana, MAD e limite de três desvios. Pisos de 0,05 em ln(RMSSD), 2 bpm, 0,2 °C e 1 respiração/min. Déficit de sono dividido por 60 e diferença energia menos fadiga dividida por 4, ambos limitados. Mínimo de 70% de peso com HRV e repouso obrigatórios. A e C fisiológicos, B inclui check-in quando disponível. Parâmetros de produto experimentais em [ALGORITHMS](ALGORITHMS.md).

## Persistência e API privada

A versão 2.0.0 seleciona inicialmente B, Edwards e meta fixa. O servidor valida sessão e titular, origem para POST, formato JSON, tamanho, limite de requisições e janelas de até 31 dias. Sem dados brutos nas respostas. A revisão mais recente disponível antes da meia-noite local seguinte vence, limitada ao instante do cálculo. Importações tardias podem informar baselines posteriores. Não reescrevem o que já era conhecido em dias fechados.

- `POST /api/algorithms/recompute` recebe `from`, `to`, `version`, `dryRun` e opcionalmente `settings` completo. A simulação não grava. A gravação é idempotente por titular, dia, versão e hashes de configuração e entradas. Alterações de fórmula exigem nova versão.
- `POST /api/algorithms/selection` recebe `recovery`, `sleep` e `load`. A seleção é independente dos cálculos e não muda automaticamente.
- `GET /api/metrics` recebe `from`, `to` e opcionalmente `metric` e `version`. Retorna preferências atuais e até 500 execuções ordenadas por dia e criação decrescentes.

As fontes da fase 1 oferecem durações de sono Garmin e FC de repouso Apple reportada, resumida pela mediana diária quando há uma só fonte. Sem inferência de método da HRV Garmin, sem classificar a série diária de FC como treino. Falta integrar sessões reais, check-in e os demais sinais. Avaliação longitudinal, alertas persistentes e calibração dependem de histórico e alvos independentes.
