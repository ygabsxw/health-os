# Health OS — instruções permanentes para Codex

## Missão
Construir uma PWA privada, de usuário único, para saúde, treino, sono, alimentação e hábitos. Priorizar utilidade pessoal, confiabilidade, privacidade e custo recorrente zero; não é produto médico nem pesquisa científica formal. Interface pt-BR, código e identificadores em inglês, unidades SI, timezone configurável (America/Sao_Paulo inicialmente).

Projetar telas e fluxos para qualquer pessoa conseguir usá-los sem conhecer o projeto. Manter preferências do titular configuráveis e o acesso restrito à sua conta. Cadastro público e gestão de múltiplas contas ficam fora do escopo.

## Leia antes de alterar
- `docs/PRODUCT.md`: escopo e UX.
- `docs/ARCHITECTURE.md`: stack, contratos, dados e decisões.
- `docs/INTEGRATIONS.md`: provas de conceito e fontes externas.
- `docs/ALGORITHMS.md`: fórmulas, hipóteses e Algorithm Lab.
- `docs/SECURITY.md`: requisitos obrigatórios de privacidade.
- `docs/ROADMAP.md`: ordem, critérios de aceite e gates.
- `docs/STATUS.md`: estado real e decisões pendentes; atualizar a cada entrega.

## Regras não negociáveis
1. Antes de codificar, inspecione o repositório, leia os documentos relevantes e identifique o próximo gate. Não presuma que existe código ou integração funcionando.
2. Implemente fatias verticais pequenas, com testes e migrações versionadas. Não reescreva módulos alheios sem motivo. Não reverta alterações do usuário.
3. Não invente respostas de APIs, campos, limites, permissões ou resultados de testes. Use documentação oficial e fixtures sintéticas rotuladas; nunca confunda mock com integração real.
4. Não habilite cobrança, contrate serviços, publique dados, envie informações de saúde a terceiros ou altere produção sem autorização explícita. Não dependa de assinatura Apple Developer.
5. Dados originais são imutáveis; correções e cálculos derivados são versionados. Idempotência, proveniência, unidades e qualidade são obrigatórias. Ausência de dado nunca equivale a zero.
6. Execute modelos alternativos sobre os mesmos dados e janelas, em paralelo lógico, sem misturar unidades. Apenas o modelo selecionado aparece como principal. Backfill sem usar informação futura.
7. Não apresente scores experimentais como diagnóstico, medição clínica, risco de lesão ou verdade fisiológica. IA não inventa números e não decide cálculos determinísticos.
8. Nenhum segredo, payload real, exportação Apple, FIT pessoal ou foto em Git, logs ou fixtures. Use `.env.example` sem valores reais.
9. Ao terminar: rode lint, typecheck, testes e build pertinentes; relate comandos realmente executados, falhas, arquivos alterados, pendências e próximo passo. Atualize STATUS.

## Uso dos modelos Codex
Astra 6.3: planejamento de arquitetura, integrações incertas, migrações, revisão de segurança e algoritmos complexos. Sol 6.2: implementação de tarefas delimitadas, componentes, testes, refatoração e correções. Ambos seguem este arquivo. Não presumir que o modelo pode acessar credenciais, dispositivos ou contas externas. Se um gate depende do usuário, entregar instruções de teste e continuar apenas em trabalho independente.
