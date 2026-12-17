# Produto e experiência

## Objetivo e restrições
PWA instalável no iPhone e acessível no Mac/desktop, um único usuário, sem assinatura recorrente como meta. Garmin CIRQA 24/7 como fonte fisiológica principal; no Jiu-Jitsu, usada no bíceps. Apple Watch complementa treinos e sensores. Atalhos iOS evitam app nativo pago. Entrada manual é fallback de primeira classe. Sem diagnóstico ou aconselhamento médico automatizado.

O titular será o único usuário. Projetar a experiência como se qualquer pessoa fosse usá-la pela primeira vez, com navegação clara, linguagem acessível e preferências ajustáveis. Usar os hábitos do titular como referência para os fluxos, mantendo metas e escolhas pessoais nas configurações.

## Navegação
| Área | Funcionalidades |
|---|---|
| Hoje | Recovery, Strain, Sleep Performance, Energy Battery, monitor de tendências, briefing opcional, água, creatina, check-in, status de sincronização |
| Sono | Sessões, cochilos, estágios disponíveis, duração, eficiência, WASO, regularidade, dívida estimada, horário ideal, FC noturna e nadir, social jetlag |
| Treino | Histórico, calendário, templates, registro de séries/reps/peso/RIR/RPE/descanso, PR, e1RM, volume, mapa muscular anterior/posterior, cardio, Jiu-Jitsu, CTL/ATL/TSB, drift |
| Nutrição | Refeições por texto/foto/voz/código de barras, porções confirmadas, favoritos, receitas, macros/micros, metas, peso e tendências |
| Insights | Diário, correlações com incerteza, experimentos pessoais, relatórios semanais/mensais, AI Coach opcional |
| Configurações | Perfil, fontes, exportação, privacidade, tokens, sincronização, Algorithm Lab, unidades, metas, composição corporal |

## UX
Design premium escuro por padrão com tema claro opcional, mobile-first, navegação inferior no celular e lateral no desktop. Cards compactos, gráficos legíveis, acessibilidade WCAG AA, teclado, estados vazios, erro, carregamento, dados antigos e confiança. Não inventar números para preencher dashboard real. Fixtures de demonstração isoladas e explicitamente marcadas. PWA manifest, ícones, instalação e cache apenas de assets públicos; não cachear respostas privadas por padrão.

## Fluxos essenciais
- Manhã: sincronizar fontes, ver dados disponíveis, check-in energia/fadiga/estresse/dor muscular 0–10; mostrar hora da última atualização.
- Academia: iniciar template, registrar séries, editar, concluir, reconciliar com workout importado; temporizador de descanso local.
- Jiu-Jitsu: Gi/No-Gi, técnica/rolas/competição, duração, rounds e pausas opcionais, sRPE, sensor no bíceps; marcar regiões fatigadas. Detectar rounds automaticamente apenas como experimento e permitir correção. Não exigir sensor se houver risco físico.
- Nutrição: identificar candidatos e porções, confirmar antes de gravar, calcular nutrientes deterministicamente; corrigir alimento/quantidade, excluir foto por padrão após processamento.
- Diário: hábitos quantitativos com horário (cafeína, álcool, refeições, água, creatina, tela, luz, estresse, etc.); distinguir não registrado de não realizado.
- Algorithm Lab: comparar versões, pesos, cobertura, erros e curvas; escolher modelo principal; simular e recalcular histórico sem sobrescrever resultados antigos.

## Prioridades
MVP: autenticação, ingestão, dashboard, histórico, check-in e modelos básicos. V1: treino completo, sono, nutrição, Algorithm Lab e relatórios. V2: AI Coach autorizado, experimentos N-of-1, energia própria, calibração longitudinal, exames opcionais. Não bloquear MVP por mídia de exercícios, IA ou sensor indisponível.
