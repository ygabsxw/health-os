# Fase 4 · Treinos

Abra **Treinos** após entrar no Health OS. Registre início, duração e esforço percebido da sessão. Em musculação, adicione as séries de aquecimento e de trabalho. Registre carga, repetições, RIR, RPE, lado, descanso e músculos quando disponíveis. O temporizador de 90 segundos usa o relógio do dispositivo. Em Jiu-Jitsu, escolha Gi ou No-Gi e técnica, rolas ou competição. Informe rounds, pausas, posição do sensor, qualidade do sinal e regiões com fadiga, se aplicável.

- **Sessões recentes** permite detalhar e editar o registro. As edições mantêm o original e as revisões. Se duas abas estiverem editando a mesma sessão, a segunda gravação conflitante pede atualização.
- **Fichas → Nova ficha** permite planejar uma sessão de musculação. Escolha o exercício no catálogo ou digite o nome. Informe as repetições e a carga em kg. **Adicionar série** copia os valores da anterior. Salvar a ficha mantém o histórico de sessões intacto.
- **Ver execução** carrega a demonstração ao abrir o exercício, na ficha ou durante o treino. Os vídeos do [Workout Free Videos](https://github.com/namnq/workout-free-videos) (CC0) e as fotos do [Free Exercise DB](https://github.com/yuhonas/free-exercise-db) (Unlicense) ficam no próprio site. Quando houver fotos correspondentes, elas aparecem se o vídeo falhar. Exercícios personalizados sem correspondência ficam sem demonstração.
- O catálogo inclui variações de musculação, mobilidade e condicionamento. A busca aceita nomes em português ou inglês quando disponíveis, equipamento e grupo muscular. Parte dos exercícios conserva o nome original em inglês.
- **Iniciar treino** abre a ficha com o cronômetro ativo. Ajuste os valores e marque cada série feita. O descanso entre séries usa o tempo de **Detalhes da série**, com 90 segundos por padrão. Use zero para desativá-lo. Ao concluir a ficha, só as séries marcadas entram no histórico.
- **Registrar** também aceita uma sessão manual. Sem marcações, todas as séries preenchidas são salvas. Para criar uma ficha de um treino anterior, abra **Fichas → Criar a partir de uma sessão e organizar fichas**.
- **Recordes** separa maior carga, maior carga observada em uma repetição e estimativa de Epley para séries de 2 a 10 repetições. Aquecimentos ficam fora. O volume relativo compara a sessão ao maior volume anterior conhecido do mesmo exercício. A carga por modalidade resume sRPE de sessões avaliadas em sete dias. Ausência de esforço percebido fica explícita na cobertura.
- **Mapa muscular** agrupa regiões anteriores e posteriores dos últimos sete dias. Regiões primárias valem 1 e secundárias 0,5 por série de trabalho. Os resíduos estimados usam os fatores de RIR da especificação, com série sem RIR valendo 1 e sinalizada. Compare a meia-vida de 24 horas com a queda linear em 48 horas. Fadiga relatada no Jiu-Jitsu aparece separadamente, em número de sessões.
- **Reconciliação** sugere vínculos entre sessões manuais e atividades importadas. Confirme a sessão e use **Mostrar vínculos concluídos** para desfazer. Uma sessão manual admite um vínculo por fonte. Os totais contam a sessão manual uma vez e preservam os originais importados.

## Importação

Para Apple Saúde, descompacte o ZIP no Mac e selecione `export.xml` em **Reconciliar com Garmin e Apple Saúde**. O navegador lê o XML em fluxo e extrai apenas os intervalos de treinos. O limite é 512 MiB ou 20 mil atividades únicas por arquivo. Cada ação adiciona até 50 novas atividades. Se precisar, selecione novamente o mesmo arquivo. Os identificadores derivados dos intervalos, modalidade e fonte impedem reimportação da mesma atividade. Os registros clínicos e o XML completo ficam fora das requisições ao servidor.

Para Garmin, sincronize o endpoint `activities` pelo fluxo autenticado já documentado. As atividades aparecem com a data da consulta, duração e identificador Garmin. Enquanto não houver horário de início validado nesse formato, a sugestão compara dia e durações dentro de 20% ou 60 segundos. Para importações com horário, exige mais de 50% de sobreposição do maior intervalo. Confira a sugestão antes de vincular. A validação automatizada usa dados sintéticos.

## Persistência

O modo de privacidade bloqueia a gravação remota de saúde. Nesse modo, sessões novas, importações Apple, templates e vínculos alterados na tela ficam na memória. Saia ou recarregue para descartá-los. Atividades Garmin já presentes no banco podem ser lidas com sessão válida. Com gravação autorizada e migração aplicada, a aplicação persiste o resumo importado e as revisões, preservando os originais.

A migração 005 adiciona um histórico com RLS. O backup criptografado v5 inclui a tabela e o restore aceita também v1 a v4. Para retroceder o app, preserve as tabelas e mantenha o script de backup que entende v5. O histórico consultado pelo painel usa até 500 registros persistidos. A agenda automática, HRR60 e o cálculo cardiovascular com amostras reais de treino dependem de integração posterior com os sensores.
