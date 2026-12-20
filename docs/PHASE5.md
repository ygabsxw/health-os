# Fase 5 · Nutrição

Após entrar no Health OS, abra **Nutrição** no painel privado. Em **Meus alimentos**, cadastre um alimento com o nome, a fonte dos valores e os nutrientes informados por 100 g. Use a mesma base de peso para todos os nutrientes. Deixe em branco os valores ausentes e digite zero quando a fonte informar zero.

No **Diário**, selecione a data e dê um nome à refeição. Busque cada alimento e toque no resultado para adicioná-lo. Use gramas ou a medida cadastrada. A prévia de calorias e macronutrientes acompanha os ajustes e a remoção das porções.

Se faltar um alimento, digite o nome na busca e escolha **Cadastrar pelo rótulo**. Informe o peso da porção e os valores daquela porção. **Salvar e adicionar** cadastra o alimento, converte os valores para a base de 100 g e adiciona a porção à refeição em edição. Confira o total antes de tocar em **Registrar refeição**.

O total aplica o fator gramas dividido por 100 a cada nutriente. Os resultados ficam arredondados apenas na exibição. Quando faltar um valor em parte das porções, o diário mostra a soma conhecida e sinaliza que é parcial.

**Editar alimento** cria uma revisão do catálogo. Refeições anteriores mantêm os valores da revisão registrada. **Editar refeição** permite corrigir porções e escolher entre a revisão usada na refeição e a atual, quando esta estiver disponível. Alimentos manuais guardam a fonte indicada pelo titular. A base pública inicial é descrita abaixo.

## Persistência

A [migração 006](../migrations/006_nutrition.sql) adiciona o histórico privado de alimentos e refeições. O servidor recalcula as porções a partir das revisões armazenadas, preserva originais, protege as requisições com sessão e origem e resolve conflitos de edição por revisão. O backup v6 inclui o histórico e aceita restaurações de versões anteriores.

Enquanto a tabela estiver ausente ou a gravação de dados de saúde estiver bloqueada, os novos registros ficam na memória da aba. A migração foi testada localmente com dados sintéticos. A aplicação no Neon depende de autorização para essa migração. 

## Receitas e consumo

Em **Receitas**, indique o rendimento e cadastre o peso total de cada ingrediente. O painel mostra os nutrientes de uma porção. Em **Usar na refeição**, confirme a quantidade de porções consumidas e revise o diário antes de salvar. A receita preserva as revisões dos ingredientes. Corrigir a receita cria uma revisão e mantém as refeições já registradas.

Em **Água e creatina**, selecione o dia, informe o horário e registre água em mililitros ou creatina em gramas. É possível corrigir cada lançamento. A meta de água é definida pelo titular. Os períodos de 7, 30 e 90 dias distinguem consumo de creatina, zero informado e dias sem registro.

## Catálogo inicial

O catálogo inclui sete alimentos genéricos da base SR Legacy do USDA, com identificação FDC e valores por 100 g. Escolha a preparação correspondente ao alimento consumido. Para ajustar os valores a um rótulo ou marca, use **Copiar para editar**. Os registros públicos vêm embutidos no aplicativo. A consulta e o registro de refeições funcionam sem chamada ao USDA. [Base de dados oficial](https://fdc.nal.usda.gov/download-datasets/) · [Licença CC0 e atribuição](https://fdc.nal.usda.gov/api-guide/#licensing).

## Persistir a fase 5 completa

A [migração 007](../migrations/007_nutrition_tools.sql) estende a mesma tabela para receitas, consumo e metas. O backup continua no formato v6 e inclui as novas categorias. A restauração de um backup que contém essas categorias exige a 007 no destino. As migrações 006 e 007 entram em ordem quando o comando administrativo for executado no Neon autorizado.
