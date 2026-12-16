# Prompts para Codex

## 1. Astra 6.3 — primeira sessão
```text
Leia AGENTS.md, README.md e todos os documentos em docs/. Inspecione o repositório e o ambiente. Execute a fase 0 do ROADMAP.md na medida em que for possível sem credenciais ou dispositivos pessoais. Verifique documentação oficial atual, produza matriz de capacidades e um ADR Neon vs Supabase, crie scripts de POC seguros e testes com fixtures sintéticas. Não invente respostas de APIs, não habilite cobrança, não publique nem envie dados pessoais. Para testes que dependem de mim, forneça passos exatos e registre blockers. Atualize docs/STATUS.md. Não avance para implementação completa sem resolver o gate ou delimitar claramente o que pode ser feito offline.
```

## 2. Sol 6.2 — implementar próximo incremento
```text
Leia AGENTS.md e docs/STATUS.md, ROADMAP.md e documentos relevantes. Inspecione o código e implemente a próxima tarefa desbloqueada da fase atual, em uma fatia vertical pequena. Defina critérios de aceite, escreva testes, implemente, execute verificações e atualize STATUS. Preserve decisões existentes; não substitua integração real por mock silenciosamente. Relate arquivos, comandos, resultados e próximos passos. Não faça deploy/push ou gastos sem minha autorização.
```

## 3. Astra 6.3 — revisão de gate
```text
Revise o diff e o estado atual à luz de AGENTS.md e docs/. Priorize bugs, segurança, integridade de dados, dedup, migrações, custos, vazamento temporal e hipóteses de algoritmos. Execute testes pertinentes. Classifique achados por severidade, corrija problemas críticos que estejam no escopo e registre evidências e blockers em STATUS. Não declare o gate concluído sem critérios satisfeitos.
```

## 4. Sol 6.2 — interface
```text
Implemente a próxima tela definida em PRODUCT.md usando os contratos existentes. Mobile-first, pt-BR, tema escuro/claro, acessibilidade, estados vazios/erro/loading/stale e confiança das métricas. Não invente dados reais; fixtures de demo isoladas. Adicione testes e atualize STATUS.
```

## 5. Astra 6.3 — evolução de algoritmo
```text
Leia ALGORITHMS.md e o código dos motores. Proponha uma versão nova sem sobrescrever a anterior. Defina inputs, unidades, parâmetros, hipóteses, critérios de cobertura, alvos independentes e avaliação temporal sem vazamento. Implemente backfill versionado e testes. Não envie dados de saúde a serviços externos. Compare variantes sobre os mesmos períodos e não altere o modelo principal sem minha confirmação.
```

Use os nomes de modelos disponíveis na sua interface. A divisão é uma estratégia de trabalho, não afirmação de benchmark ou de disponibilidade. Uma sessão por tarefa/gate; se trocar de modelo, o STATUS e o Git preservam contexto. Evite dois modelos editando os mesmos arquivos simultaneamente; se paralelizar, use branches/worktrees independentes e revise merges.
