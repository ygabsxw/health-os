# Health OS — Product Experience & Design Overhaul

## 1. Missão

Realize uma reformulação abrangente do design, da experiência de uso e da organização funcional do Health OS existente.

Não se trata apenas de modernizar a aparência das páginas. O objetivo é transformar o aplicativo em um produto premium de saúde, bem-estar e performance esportiva, com uma experiência comparável aos melhores aplicativos de consumo disponíveis.

Imagine como seria um aplicativo desenvolvido pela Apple para competir com WHOOP e Bevel, utilizando os dados de uma pulseira Garmin e integrando saúde, recuperação, musculação, Jiu-Jitsu, nutrição, hábitos e inteligência artificial.

Essa é a direção conceitual do produto, não uma instrução para copiar interfaces existentes.

## 2. Mentalidade de produto

Embora o Health OS seja atualmente um projeto pessoal e privado, projete sua experiência como se ele pudesse ser utilizado por qualquer pessoa.

Não presuma que o usuário possui conhecimento de programação, estatística, fisiologia, ciência esportiva ou funcionamento de wearables.

O aplicativo deve ser intuitivo mesmo para alguém que nunca utilizou um produto de monitoramento de saúde.

O usuário não deve precisar compreender como uma métrica é calculada para conseguir utilizá-la.

A complexidade técnica deve existir nos bastidores. A experiência do usuário deve ser simples.

Priorize a utilidade cotidiana acima da quantidade de informações apresentadas.

Cada tela deve ter um propósito claro. Cada informação deve justificar sua presença. Cada interação deve contribuir para uma experiência melhor.

## 3. Autonomia criativa

Assuma a responsabilidade pela direção de produto, design e experiência de uso.

Você possui autonomia para:

- Redesenhar páginas existentes.
- Reorganizar a navegação.
- Alterar a hierarquia das informações.
- Consolidar funcionalidades relacionadas.
- Reduzir etapas desnecessárias.
- Redesenhar gráficos e visualizações.
- Criar novos componentes e interações.
- Evoluir ou substituir o design system existente.
- Reestruturar fluxos de utilização.
- Melhorar funcionalidades existentes quando necessário para proporcionar uma experiência coerente.

Não se limite a modificar cores, bordas, espaçamentos e fontes sobre a estrutura atual.

Questione a estrutura existente quando ela prejudicar a experiência.

Preserve os dados, cálculos, integrações e funcionalidades relevantes. Simplificar a interface não significa eliminar capacidades importantes do produto.

Não introduza complexidade arquitetural desnecessária nem reconstrua o backend sem uma justificativa concreta.

## 4. Direção visual

Busque um nível de acabamento visual comparável aos aplicativos nativos da Apple.

Utilize como referências conceituais:

- Apple Health.
- Apple Fitness.
- Apple Watch.
- WHOOP.
- Bevel.
- Oura.
- Hevy.
- MacroFactor.
- Garmin Connect.

Observe o que esses produtos fazem bem em termos de clareza, hierarquia visual, organização, interpretação de dados e facilidade de interação.

Crie uma identidade própria para o Health OS.

O resultado deve transmitir:

- Sofisticação.
- Simplicidade.
- Precisão.
- Confiança.
- Fluidez.
- Consistência.
- Qualidade premium.
- Sensação de produto finalizado.

O minimalismo não deve resultar em uma interface vazia, genérica ou sem personalidade.

Evite a aparência de dashboards administrativos, ferramentas corporativas, templates genéricos e interfaces típicas de projetos gerados por IA.

Evite excesso de cards repetitivos, bordas, badges, textos explicativos permanentes, elementos decorativos sem função e informações competindo pela atenção.

Tenha liberdade para escolher tipografia, cores, espaçamentos, composição, gráficos, iconografia, animações e padrões de interação.

Não aplique efeitos visuais apenas porque são associados à Apple. Utilize-os quando contribuírem para a experiência.

## 5. Experiência nativa no iPhone

O iPhone é o principal dispositivo de utilização cotidiana.

Mesmo sendo uma aplicação web, o Health OS deve transmitir a sensação de um aplicativo nativo cuidadosamente desenvolvido.

Considere a experiência quando utilizado como PWA ou adicionado à tela inicial do iPhone.

Priorize:

- Navegação natural e previsível.
- Interações confortáveis com uma mão.
- Áreas de toque adequadas.
- Transições fluidas.
- Comportamento correto do teclado.
- Respeito às safe areas.
- Scroll natural.
- Carregamento rápido.
- Formulários eficientes.
- Feedback visual imediato.
- Estados de carregamento, erro e ausência de dados refinados.
- Continuidade entre diferentes telas e sessões.

A versão desktop também deve ser premium e aproveitar adequadamente o espaço disponível, sem simplesmente ampliar a interface mobile.

## 6. Simplificação das informações

Revise criticamente todas as informações apresentadas ao usuário.

Atualmente, algumas telas apresentam detalhes técnicos que são relevantes para o desenvolvimento do sistema, mas pouco úteis durante sua utilização cotidiana.

Adote o princípio de divulgação progressiva de informações.

### Informação principal

Apresente primeiro aquilo que o usuário realmente precisa saber:

- Como estou hoje?
- Dormi bem?
- Estou recuperado?
- Como está minha energia?
- Quanto esforço fiz?
- Como meus músculos estão se recuperando?
- O que tenho planejado para hoje?
- Como estou evoluindo?
- Existe alguma informação relevante à qual devo prestar atenção?

### Informação complementar

Ao explorar uma métrica, o usuário pode acessar:

- Histórico.
- Tendências.
- Comparações.
- Fatores relevantes.
- Contexto.
- Explicações em linguagem natural.

### Informação avançada

Detalhes como fórmulas, coeficientes, versões de algoritmos, cobertura detalhada, parâmetros matemáticos, unidades internas, fontes técnicas e métodos de processamento devem permanecer disponíveis em áreas apropriadas, como configurações avançadas, detalhes técnicos ou Algorithm Lab.

Não coloque essas informações no centro da experiência cotidiana.

Não esconda informações importantes sobre dados ausentes, limitações ou natureza estimada das métricas. Apresente-as de maneira discreta, compreensível e contextual.

## 7. Experiência diária integrada

O aplicativo deve funcionar como um companheiro pessoal ao longo do dia.

Considere a jornada completa do usuário, e não apenas páginas independentes.

### Ao acordar

O usuário abre o Health OS e consegue entender rapidamente:

- Como foi sua noite de sono.
- Como está sua recuperação.
- Como está sua energia.
- Como seus principais indicadores estão em relação ao seu padrão.
- Quais atividades estão planejadas.
- Quais informações merecem atenção.

O Morning Briefing deve oferecer contexto útil, sem transformar o dashboard em um relatório técnico.

O usuário deve conseguir registrar como está se sentindo rapidamente.

### Durante o dia

O usuário acompanha sua energia, atividades, alimentação, hidratação e hábitos.

Deve conseguir registrar informações com poucos toques, sem precisar navegar por várias telas ou preencher formulários desnecessariamente longos.

A experiência deve incentivar o uso cotidiano pela praticidade, não pela quantidade de notificações ou pela obrigação de preencher dados.

### Antes do treino

O usuário consegue consultar sua recuperação geral, prontidão muscular, ficha de treino e atividades planejadas.

As informações devem ajudar na organização do treino, sem apresentar estimativas como garantias de segurança ou recomendações médicas.

### Durante o treino

O Health OS deve funcionar como uma ferramenta prática de academia, não apenas como um painel de análise.

### Após o treino

O usuário consegue visualizar seu desempenho, esforço, evolução e músculos trabalhados, além de registrar como se sentiu.

### Ao final do dia

O usuário consegue revisar suas atividades, alimentação, hidratação, hábitos, esforço acumulado e planejamento do sono.

Todas essas experiências devem parecer partes de um mesmo produto.

## 8. Musculação e experiência de treino

Trate a musculação como uma das principais funcionalidades do aplicativo.

O usuário deve conseguir chegar à academia, abrir o Health OS e realizar todo o treino utilizando o aplicativo.

A ficha deve ser fácil de localizar, entender e iniciar.

Durante uma sessão ativa, o usuário deve conseguir:

- Visualizar o exercício atual e os próximos exercícios.
- Consultar séries, repetições e cargas planejadas.
- Registrar séries realizadas rapidamente.
- Consultar cargas e repetições de treinos anteriores.
- Utilizar o cronômetro de descanso.
- Ajustar o tempo de descanso.
- Receber feedback ao terminar o descanso, quando tecnicamente possível.
- Consultar instruções de execução.
- Visualizar imagens, vídeos ou demonstrações disponíveis dos exercícios.
- Consultar músculos trabalhados.
- Substituir um exercício quando necessário.
- Adicionar ou remover séries.
- Registrar RIR, RPE e observações quando desejado.
- Navegar entre exercícios sem perder o progresso.
- Pausar e retomar o treino.

A sessão ativa deve ser projetada especificamente para o contexto de academia.

Considere que o usuário pode estar cansado, com pouco tempo, utilizando apenas uma mão e querendo registrar informações rapidamente.

O cronômetro deve fazer parte natural do fluxo de treino, e não parecer uma ferramenta isolada.

Preserve o estado da sessão durante navegação, recarregamentos e interrupções, conforme as possibilidades técnicas.

Após o treino, apresente um resumo visualmente agradável e útil, com acesso a detalhes adicionais.

O aplicativo deve também facilitar a criação, edição e organização de fichas e rotinas.

## 9. Muscle Readiness e recuperação muscular

Transforme a recuperação muscular em uma experiência visual intuitiva.

O usuário deve conseguir identificar rapidamente quais regiões musculares receberam maior carga recentemente e como está sua recuperação estimada.

Utilize uma representação corporal interativa quando apropriado.

A visualização principal deve ser compreensível sem exigir conhecimento das fórmulas utilizadas.

Ao explorar um músculo, apresente informações relevantes como:

- Último treino.
- Exercícios realizados.
- Carga recente.
- Histórico.
- Evolução da recuperação estimada.
- Dor ou fadiga percebida.
- Relação com o treino planejado.

Preserve os modelos matemáticos e suas variantes no sistema, mas mantenha a complexidade técnica fora da experiência principal.

Integre a recuperação muscular com o planejamento e o registro de treinos.

## 10. Saúde, recuperação, energia e sono

A experiência de monitoramento fisiológico deve se aproximar, em qualidade e facilidade de interpretação, de produtos como WHOOP e Bevel.

Recovery, Energy Battery, Strain, Sleep Performance e Health Monitor devem possuir identidades claras e complementares.

O usuário deve compreender a diferença entre esses indicadores naturalmente.

Evite apresentar vários números sem contexto.

Utilize tendências, comparações pessoais, visualizações temporais e explicações curtas para tornar as métricas úteis.

Apresente informações da Garmin de maneira integrada à experiência do Health OS, preservando a distinção entre dados importados e estimativas próprias.

O usuário deve sentir que está utilizando um produto completo para acompanhar sua pulseira Garmin, e não um visualizador de dados brutos da Garmin.

O Sleep Planner deve ser uma ferramenta prática para organizar horários e acompanhar o sono, não apenas uma coleção de estatísticas.

## 11. Nutrição

O registro alimentar deve ser rápido o suficiente para ser utilizado todos os dias.

Redesenhe os fluxos de registro considerando:

- Pesquisa de alimentos.
- Alimentos recentes.
- Favoritos.
- Refeições recorrentes.
- Cópia de refeições anteriores.
- Receitas.
- Código de barras.
- Registro por texto.
- Registro por foto.
- Registro por voz, quando disponível.
- Ajuste rápido de quantidades e porções.

A experiência deve minimizar o número de interações necessárias para registrar uma refeição comum.

O usuário deve conseguir visualizar facilmente seu consumo diário, calorias, proteínas, carboidratos, gorduras e metas.

Informações nutricionais detalhadas devem permanecer acessíveis sem sobrecarregar a visão principal.

Integre hidratação e suplementação de forma natural à rotina diária.

Não invente valores nutricionais nem comprometa a precisão em nome da simplicidade.

## 12. Journal e check-ins

O Journal deve ser uma experiência agradável de registro pessoal, semelhante em propósito ao WHOOP e ao Bevel.

O usuário deve conseguir informar rapidamente:

- Como está se sentindo.
- Nível de energia.
- Humor.
- Estresse.
- Fadiga.
- Dor muscular.
- Qualidade percebida do sono.
- Hábitos realizados.
- Acontecimentos relevantes do dia.

Permita personalização dos hábitos e priorização daqueles mais utilizados.

Não transforme o check-in em um questionário longo e obrigatório.

Utilize interações simples e adequadas ao tipo de informação registrada.

O usuário deve conseguir editar registros, consultar o histórico e compreender possíveis associações entre hábitos, recuperação, sono e desempenho.

Apresente associações de maneira acessível, sem linguagem científica desnecessária e sem confundi-las com relações causais comprovadas.

## 13. Inteligência artificial

A inteligência artificial deve parecer uma parte natural do produto, não uma funcionalidade adicionada artificialmente.

O usuário deve conseguir conversar com um assistente que compreenda seus dados, treinos, hábitos, alimentação e histórico.

Exemplos de situações:

- Entender por que sua recuperação estimada diminuiu.
- Analisar a evolução na musculação.
- Consultar informações sobre seu treino.
- Entender tendências de sono.
- Receber sugestões gerais de organização da rotina.
- Analisar sua alimentação.
- Investigar possíveis relações entre hábitos e desempenho.
- Compreender os dados coletados pela Garmin.

O assistente deve apresentar respostas claras, contextualizadas e fundamentadas nos dados disponíveis.

Utilize gráficos, indicadores e referências internas quando forem úteis.

Evite respostas excessivamente técnicas, genéricas ou desconectadas da experiência do aplicativo.

Mantenha as restrições existentes de privacidade, segurança, custo e autorização de provedores.

O aplicativo deve continuar funcional sem IA.

## 14. Navegação e arquitetura de informação

Reavalie a organização atual do aplicativo a partir das necessidades reais do usuário.

Não preserve uma estrutura de navegação apenas porque ela já existe.

As funcionalidades utilizadas frequentemente devem ser facilmente acessíveis.

As funcionalidades avançadas, administrativas ou de configuração não devem competir com as ações cotidianas.

Considere a frequência de uso, o contexto e a relação entre funcionalidades ao definir a hierarquia.

O usuário não deve precisar procurar onde registrar um treino, iniciar um cronômetro, adicionar uma refeição, realizar um check-in ou consultar sua recuperação.

Você tem autonomia para definir a melhor estrutura de navegação, desde que preserve o acesso às funcionalidades relevantes.

## 15. Consistência e integração

Não trate cada página como um projeto visual independente.

Estabeleça uma linguagem visual e de interação consistente em todo o Health OS.

As diferentes funcionalidades devem compartilhar padrões coerentes de navegação, hierarquia, componentes, gráficos, formulários, feedback e comportamento.

Sempre que houver uma relação útil entre funcionalidades, explore essa integração.

Por exemplo, uma atividade registrada pode levar aos detalhes do treino, à recuperação muscular e ao impacto sobre a carga cardiovascular.

Uma informação sobre sono pode levar aos hábitos relevantes e ao histórico correspondente.

Uma conversa com a IA pode direcionar o usuário para os dados que fundamentam a resposta.

O aplicativo deve parecer um ecossistema integrado.

## 16. Estratégia de execução

Inspecione o aplicativo existente, suas funcionalidades, documentação, componentes e fluxos reais.

Identifique os principais problemas de experiência e estabeleça uma direção visual e funcional coerente.

Utilize essa avaliação para orientar a implementação, não como uma entrega isolada.

Tenha autonomia para decidir a sequência de trabalho e as abordagens técnicas.

Implemente as melhorias diretamente no projeto.

Avalie a interface renderizada, especialmente no formato mobile, e refine os problemas encontrados.

Não considere o trabalho concluído após redesenhar apenas o dashboard ou criar um novo design system.

A reformulação deve alcançar os principais fluxos e módulos do aplicativo.

Preserve funcionalidades existentes e dados reais. Quando identificar uma funcionalidade incompleta que prejudique diretamente a experiência pretendida, implemente as melhorias necessárias dentro do escopo.

Evite overengineering, pesquisas excessivas, documentação redundante e verificações desproporcionais.

Realize verificações direcionadas de funcionamento, responsividade, persistência, navegação e fluxos críticos.

Não transforme o trabalho em um estudo científico ou processo interminável de validação.

Continue avançando autonomamente enquanto existirem melhorias relevantes dentro do escopo e dos limites da sessão.

## 17. Restrições

Preserve os requisitos existentes do Health OS relacionados a:

- Privacidade.
- Segurança.
- Integridade dos dados.
- Integrações Garmin e Apple Health.
- Custo recorrente de R$ 0.
- Funcionamento sem serviços de IA.
- Distinção entre dados observados e estimados.
- Preservação de dados históricos.
- Uso pessoal e privado.

Projetar uma experiência adequada para qualquer pessoa não significa implementar cadastro público, monetização, infraestrutura multiusuário ou transformar o projeto em um SaaS.

Não habilite serviços pagos nem transmita dados pessoais a provedores não autorizados.

## 18. Critério final de qualidade

Ao avaliar o resultado, considere as seguintes perguntas:

- Uma pessoa sem conhecimento técnico conseguiria utilizar o aplicativo naturalmente?
- O usuário consegue entender seu estado de saúde e recuperação rapidamente?
- O aplicativo transmite uma sensação de qualidade comparável a um produto premium?
- A experiência no iPhone se aproxima de um aplicativo nativo?
- É possível realizar um treino completo utilizando o aplicativo na academia?
- Registrar uma refeição ou um hábito é rápido e conveniente?
- As informações avançadas estão disponíveis sem poluir a experiência cotidiana?
- Os diferentes módulos parecem partes de um único produto?
- O aplicativo seria agradável de utilizar diariamente durante meses ou anos?
- As melhorias são funcionais ou apenas visuais?

Utilize essas perguntas como critérios de produto, não como uma obrigação de realizar pesquisas formais ou testes exaustivos.

O objetivo não é criar um dashboard bonito.

O objetivo é criar um produto de saúde e performance que o usuário realmente queira utilizar todos os dias.

Assuma a responsabilidade pela qualidade final. Utilize sua capacidade de design, engenharia e raciocínio para entregar a melhor experiência possível.

Não entregue apenas uma proposta de redesign. Implemente.

