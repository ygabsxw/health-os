# Fase 6 · Diário e insights

Abra **Diário e insights** após entrar no Health OS.

- **Diário** reúne sono, energia do check-in, treinos, refeições, água e creatina por data. Registre uma anotação, cafeína em mg e se aquele dia foi de descanso. A edição mantém as revisões anteriores. Zero de cafeína e ausência de registro têm significados distintos.
- **Relatório** usa janelas consecutivas de 7 ou 30 dias. Selecione o último dia para consultar outras janelas. Cada média informa quantos dias têm valor conhecido. A coluna anterior usa a janela de mesmo tamanho imediatamente anterior. A variação é a diferença entre as médias quando ambas existem. **Baixar CSV** gera um arquivo local com os valores diários e sem o texto das anotações.
- **Insights** compara duração de sono com energia no mesmo dia e carga percebida com duração de sono no dia seguinte. Usa correlação de Spearman e exige ao menos dez pares com datas compatíveis e variação nas duas séries. A faixa exibida compara a estimativa com recálculos que retiram blocos de três dias consecutivos. Essa faixa descreve sensibilidade aos dias usados. As associações são descritivas e podem refletir outros fatores.

Sono e Recovery usam os cálculos e os cortes temporais do Lab. Nutrição e treino refletem as revisões disponíveis durante a consulta. Um dia sem treino vale zero quando o descanso foi confirmado. sRPE usa minutos vezes esforço percebido e exige RPE em todos os treinos daquele dia. As calorias são a soma conhecida das refeições registradas, mesmo se a alimentação do dia estiver incompleta. Quando uma porção tem valor ausente, o relatório identifica o total parcial. Água e creatina incluem somente os lançamentos do diário de nutrição.

A [migração 008](../migrations/008_diary.sql) adiciona as revisões do diário com RLS. O backup v7 preserva as anotações e continua lendo versões anteriores. Se a gravação remota de saúde estiver bloqueada, anotações novas ficam na memória da aba. O relatório usa os registros disponíveis no banco e as anotações temporárias desta tela. Registros temporários de outras telas ficam em suas respectivas sessões de edição.

## IA opcional

A análise é determinística e funciona sem chave ou provedor externo. Uma eventual integração com IA exige consentimento específico para provedor e tipo de dado. A fase 6 não configura gateway ou envio de dados.
