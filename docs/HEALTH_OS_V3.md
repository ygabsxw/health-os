Implemente a V3 do Health OS conforme a especificação em `HEALTH_OS_V3.md`.

Assuma a responsabilidade técnica e criativa pela evolução do produto. O objetivo é entregar um aplicativo pessoal de saúde e performance completo, funcional, integrado e visualmente premium.

Utilize a documentação existente e o estado real do repositório como contexto. Preserve o que funciona e evolua o projeto sem reconstruções desnecessárias.

### Autonomia

Você tem liberdade para tomar decisões de arquitetura, implementação, organização de código, experiência de uso e design, respeitando os requisitos do produto e suas restrições de segurança, privacidade e custo.

Não siga mecanicamente sugestões de implementação quando houver uma solução superior. Questione decisões anteriores quando houver uma justificativa técnica concreta.

Resolva problemas de forma autônoma. Quando uma abordagem falhar, investigue alternativas e continue avançando.

Solicite minha intervenção somente quando existir uma decisão irreversível, necessidade de credenciais, autorização externa ou ambiguidade que altere significativamente o produto.

### Implementação

Identifique objetivamente as lacunas entre o estado atual do aplicativo e os requisitos da V3. Utilize essa avaliação para orientar a implementação, não como uma entrega isolada.

Priorize funcionalidades completas e utilizáveis, integrando interface, backend, persistência, cálculos e dados.

Siga as prioridades da V3, reorganizando a sequência quando dependências técnicas justificarem.

Não considere uma funcionalidade concluída apenas porque existe uma interface, um card, uma rota ou uma implementação parcial.

Utilize subagentes quando disponíveis e quando a divisão do trabalho trouxer benefícios concretos, evitando sobreposição de responsabilidades e duplicação de esforço.

### Design e experiência de uso

Tenha liberdade criativa para definir e evoluir a identidade visual do Health OS.

O objetivo é atingir um nível de qualidade visual e experiência de uso comparável aos melhores aplicativos de saúde e performance, como WHOOP, Bevel, Garmin Connect, Oura, Hevy e MacroFactor, sem copiar suas interfaces.

Explore soluções próprias de layout, tipografia, cores, visualização de dados, componentes, navegação e interações.

Priorize:

- Identidade visual autoral e premium.
- Experiência mobile-first, especialmente no iPhone.
- Hierarquia visual e interpretação intuitiva das métricas.
- Consistência entre módulos.
- Facilidade e rapidez no registro diário.
- Visualizações de dados informativas e sofisticadas.
- Uso adequado do espaço em dispositivos desktop.
- Interações naturais e refinadas.

Evite interfaces genéricas, aparência de template, excesso de cards repetitivos e elementos meramente decorativos.

Avalie a interface renderizada em tamanhos de tela relevantes e refine os problemas visuais identificados. Não se limite a avaliar o código dos componentes.

### Eficiência de desenvolvimento

Este é um produto pessoal, privado e de usuário único. Não é uma pesquisa científica, um dispositivo médico ou uma plataforma comercial de larga escala.

Priorize a entrega de software funcional.

Utilize os modelos, fórmulas e parâmetros definidos na documentação como ponto de partida. Não reabra discussões já resolvidas sem uma necessidade concreta.

Consulte documentação externa quando isso for necessário para implementar uma integração, resolver uma incompatibilidade, corrigir um erro ou esclarecer uma questão relevante de segurança ou funcionamento.

Evite:

- Overengineering.
- Abstrações prematuras.
- Pesquisas acadêmicas não solicitadas.
- Validação repetitiva de documentação.
- Benchmarks sem finalidade prática.
- Planejamento excessivo.
- Documentação redundante.
- Reescrita de funcionalidades que já funcionam.
- Expansão injustificada do escopo.

### Testes e verificações

Adapte o esforço de verificação à complexidade e ao risco de cada alteração.

Utilize testes existentes e verificações direcionadas quando apropriado. Dê atenção especial aos cálculos, persistência, autenticação, privacidade, deduplicação e integrações.

Não execute repetidamente verificações que já passaram quando não houver alterações relevantes.

Não transforme cada funcionalidade em um experimento científico ou processo de validação exaustiva.

Quando as verificações relevantes forem suficientes para estabelecer o funcionamento da implementação, avance para a próxima tarefa.

Nunca invente resultados de testes, métricas ou dados pessoais.

### Restrições

Preserve o objetivo de custo recorrente de R$ 0.

Não habilite serviços pagos, não realize alterações destrutivas em produção e não envie dados pessoais a provedores não autorizados.

Mantenha o aplicativo funcional mesmo quando integrações externas ou serviços de IA estiverem indisponíveis.

Respeite os requisitos de segurança, privacidade, procedência dos dados e distinção entre métricas observadas e estimadas.

### Critérios de conclusão

Uma funcionalidade está concluída quando atende aos requisitos aplicáveis da V3, está integrada ao produto, pode ser utilizada pelo usuário e recebeu verificações proporcionais ao seu impacto.

Trabalhe incrementalmente, mas não interrompa a execução apenas porque uma etapa intermediária foi concluída. Continue avançando nos módulos desbloqueados dentro dos limites da sessão.

Mantenha `docs/STATUS.md` atualizado com o progresso real, decisões relevantes e pendências.

Ao finalizar, apresente um resumo objetivo do que foi implementado, das verificações realizadas e dos bloqueios genuínos restantes.

Não entregue apenas recomendações, planos, auditorias ou propostas de implementação. Execute.

O objetivo final é entregar o melhor Health OS possível dentro das restrições estabelecidas, utilizando sua capacidade de raciocínio, engenharia e design com autonomia.