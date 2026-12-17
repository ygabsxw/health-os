# Fase 7 · Calibração pessoal

No **Algorithm Lab**, abra **Calibração pessoal**. A tela recebe até 60 dias de sono e energia que já estão disponíveis em **Diário e insights**. É possível adicionar ou corrigir observações de dias encerrados. O laboratório trabalha com até 180 dias e conserva os dados editados da sessão ao carregar registros da conta.

## Energia percebida

O sono registrado na data D estima a energia percebida do check-in em D+1. O desfecho usa a escala do check-in de 0 a 10. Uma regressão linear com penalização da inclinação é ajustada exclusivamente antes dos últimos 30 dias encerrados. O relatório compara o erro absoluto médio em pontos com a média histórica dos desfechos do ajuste. São exigidos pelo menos 20 pares de ajuste, 10 de avaliação e variação no sono. Dias sem par são omitidos. Observações do dia em curso e de datas futuras ficam fora da avaliação.

A aprovação está disponível quando o candidato tem erro menor no período reservado. O botão grava a versão, a data de corte, os coeficientes, os erros e a impressão digital dos pares de observações. A aprovação é uma escolha explícita para o laboratório. A previsão só aparece dentro da faixa de sono observada no ajuste. O indicador proprietário da Garmin continua separado da estimativa de energia percebida. A superioridade no período reservado precisa ser reavaliada com dados posteriores antes de qualquer promoção ao painel.

## Experimentos pessoais

Defina condições A e B, data de início, desfecho em escala de 0 a 10, duração do bloco, intervalo e quantidade de pares. O navegador sorteia a ordem dentro de cada par, balanceando AB e BA quando possível. O plano permanece fixo depois do sorteio. A interface aceita observações de dias encerrados que pertencem aos blocos. O cálculo usa apenas pares com todos os dias dos dois blocos anotados. A diferença é a média de B menos A. A faixa mostra quanto a estimativa muda ao retirar um par por vez. São necessários pelo menos três pares completos. A faixa é uma análise de sensibilidade.

O arquivo guarda um experimento por espaço de trabalho. Para iniciar outro, guarde o arquivo atual e comece uma sessão vazia. A análise é exploratória e depende da execução do plano e da qualidade dos registros.

## Medidas e privacidade

Registre peso em kg, cintura em cm, gordura corporal em porcentagem e, opcionalmente, resultados de exames com a unidade e a fonte informadas. A tela apresenta o histórico de valores e permite correções. A composição vem de medidas informadas e os exames aparecem sem interpretação.

As mudanças ficam em memória. Em **Arquivo privado**, exporte um arquivo criptografado com senha de pelo menos 12 caracteres. A implementação usa AES-GCM com sal e IV aleatórios e deriva a chave com PBKDF2. O arquivo inclui observações, medidas, experimento e versão aprovada. A leitura valida a integridade e o formato antes de substituir a sessão. Com senha perdida, o arquivo fica inacessível. Use localhost ou HTTPS para obter acesso às APIs criptográficas do navegador.
