# Auditoria UX e mapa das aplicações — Próxima Encarnação

**Base consultada:** snapshot histórico do ramo `main` no commit `c58818c`. Naquele commit os módulos estavam em `3d/`; foram depois movidos para a raiz. Este documento é uma leitura estática desse estado antigo, não uma auditoria do cliente actual nem uma certificação de browser/deploy.

**Nota de continuidade (2026-12-05):** desde esse snapshot, as chamadas telefónicas simuladas foram convertidas em conversas por texto, a voz multijogador/notas de voz foram desactivadas (o endpoint responde HTTP 410), e a Câmara passou a gravar clips silenciosos de até 8 s, guardados localmente na Galeria. A partilha de vídeo no Bwé Social permanece desactivada até existir uma decisão de produto.

## Correcções desta ronda

1. **Ritmo visual do mundo:** o ciclo completo de dia/noite estava fixo em 6 minutos (`dt / 360`). Passa a 15 minutos por defeito, com opções de 10, 15, 20 e 30 minutos em Telemóvel → Definições → Ritmo do mundo. A preferência fica no dispositivo. Isto só abranda o ciclo visual de luz: não altera a idade nem o relógio de vida.
2. **Gestos e transições:** o ecrã inicial divide as aplicações em páginas horizontais, com pontos de navegação. Deslizar para a esquerda/direita muda de página; um gesto para a direita iniciado na margem da app regressa ao ecrã anterior. A abertura/volta entre aplicações tem transição curta.
3. **Barra inferior e fecho:** o indicador de início e o botão ✕ passaram para uma barra fixa dentro do chassis do telemóvel, fora da área rolável da app. O botão de fechar deixou de ser colocado no fundo da janela do browser. O chassis usa a viewport dinâmica e respeita safe areas.
4. **Bwé Social:** publicar já não mostra apenas um toast. A publicação continua no save e agora abre um resultado dentro da app, com gostos/seguidores; as publicações próprias aparecem como cartões e suportam gostar, comentar e partilhar texto. O aviso genérico de acção fica suprimido apenas durante esta acção.
5. **DarkCell:** “Liga-me grátis” deixou de ser um botão sem efeito que apenas mostrava uma notificação. Agora abre uma escolha de contacto e regista o pedido na conversa; para jogador com número associado usa o envio de SMS existente.
6. **Roubo contra a cidade:** o smoke test apanhou uma excepção quando um crime de NPC tinha sucesso, porque o código tentava consultar uma vítima que não existe nesse tipo de crime. A transferência do saque agora aceita correctamente crimes sem vítima jogador e continua a proteger contas de administrador.
7. **Teste de API:** o script de smoke test não respondia ao CAPTCHA obrigatório e todas as verificações seguintes falhavam em cascata. Agora obtém e resolve a pergunta emitida pelo servidor, mantendo a protecção activa.

> A barra do Android/iOS/browser que aparece fora da moldura é controlada pelo sistema operativo e pelo navegador. Uma página web não pode fixá-la ou reposicioná-la. As alterações acima aplicam-se à barra **simulada dentro do telemóvel do jogo**.

## Porque a idade parece avançar depressa

Há dois relógios diferentes. O ciclo **visual** dia/noite era de seis minutos, o que fazia a cidade parecer acelerar. Foi abrandado e configurado. Já a progressão de **idade** está em `ano9.js`: barra anual + mínimo de 25 minutos activos por ano normal + máximo de três anos por dia real; na cadeia a espera é menor. O ecrã “O teu ano” mostra o progresso. Se o jogador estiver a fechar anos sem aguardar, o servidor ainda valida o limite. O ritmo visual não deve ser confundido com o envelhecimento.

## Catálogo do telemóvel (30 aplicações)

A lista abaixo distingue funcionalidades observadas no código de ideias de evolução. “Conteúdo simulado” significa que texto, resultados ou indicadores podem ser gerados localmente; não implica serviço externo real.

| App | O que já existe | Melhorias de produto a priorizar |
|---|---|---|
| **Telefone** | Contactos e conversas simuladas por texto; contactos e SMS entre jogadores autenticados; pedido de ajuda 112 simulado. Não há chamadas com áudio. | Histórico de conversas pesquisável, bloqueio/denúncia e estado de contacto. |
| **Fala Já** | Inbox, conversas de texto com família/amigos/NPCs e SMS entre jogadores autenticados; stickers. Notas de voz desactivadas. | Pesquisa/filtros, entrega/lida, bloquear/denunciar, mensagens offline mais claras e estado de rede. |
| **Bwé Social** | Perfil, seguidores, publicações de carreira e feed de amizades; esta ronda acrescenta cartões persistentes, gostos/comentários e partilha de texto. | Feed multiplayer real com paginação, privacidade, moderação/denúncia, anexos consistentes e estatísticas com fonte explicada. |
| **Câmara** | Fotos e gravação do mundo do jogo em clips sem áudio (até 8 s), com armazenamento local na Galeria; partilha de vídeo no Bwé desactivada. | Confirmação de apagar, gestão transparente de espaço e política de partilha. |
| **Kuia** | Ecrã vertical de vídeos, tendências angolanas, navegação por gesto, gosto/comentários simulados e acção de publicar vídeo. | Criadores/posts reais, pausa/reprodução, reduzir movimento, legendas, denunciar e evitar reprodução automática com som. |
| **Kamba** | App social/relacional sujeita ao +18 e à opção de conteúdo adulto. | Explicar elegibilidade/consentimento, privacidade, bloqueio/denúncia e nunca expor conteúdos adultos a contas sem elegibilidade. |
| **Banco Móvel** | Consulta e operações financeiras no modelo de jogo, pagamentos e acesso a crédito presencial. | Recibos/histórico, confirmação de montantes, limites/avisos e distinção entre saldo disponível e poupança. |
| **Invest AO** | Investimentos de jogo (BODIVA, dólar/cripto), retorno anual e taxas. | Histórico gráfico acessível, risco/perda explicados antes de investir e prevenção de valores inesperados. |
| **Emprego Já** | Acesso a oportunidades/carreiras e ligação ao sistema de emprego. | Filtros, requisitos em falta, estado da candidatura, currículo e notificação de resposta. |
| **Kandonga** | Corridas/transporte, estimativa e acompanhamento de viagem; idade mínima aplicável. | Estimativa completa antes da confirmação, opção cancelar, reputação/histórico e suporte em caso de falha. |
| **Txova** | Encomenda de comida, custo/entrega simulada e estado da encomenda. | Carrinho, confirmação de morada, alergénios, cancelamento e estado sem depender de toast temporário. |
| **Kitanda Online** | Loja de itens do jogo ligada a saldo e inventário. | Categorias/pesquisa, comparar modelos/requisitos, confirmação e recibo de compra. |
| **Casa Já** | Pesquisa/compra de imóveis ligada a casa e economia. | Comparador de preço/localização, crédito/entrada explicados, favoritos e visitas. |
| **Angola** | Mapa/viagem a províncias, custo e acesso a cidades visitadas. | Mapa acessível, duração/custos comparados, estado do bilhete e prevenção de viagem sem requisitos. |
| **Aula Online** | Cursos/aulas com teste e efeitos educativos, além de formação profissional. | Progresso por curso, revisão de respostas, acessibilidade/legendas e agenda de aulas. |
| **Jogos** | Colecção de mini-jogos e recordes locais; inclui modos descritos em `jogos7.js` e `phone2.js`. | Instruções antes de começar, pausas, recorde por modo, suporte a teclado/toque e reduzir animação. |
| **Kizomba FM** | Rádio, faixas procedurais, controlos e música do mundo. | Estado de reprodução consistente entre app/ecrã inicial, lista de faixas e avisos de volume. |
| **Notícias** | Feed de notícias angolanas, marcado como lido e relacionado com eventos do jogo; conteúdo pode ser sintetizado pelo sistema. | Fonte/ficção identificada, histórico e ligação clara a eventos que afectam a personagem. |
| **Tempo** | Condições e previsão local ilustradas no telefone. | Distinguir previsão simulada do clima real e ligar alertas de chuva a consequências do jogo. |
| **Saúde** | Necessidades, indicadores e atalhos para sistemas de saúde, treino e doença. | Explicar cada indicador e efeito, acessibilidade visual e alertas sem diagnóstico enganador. |
| **Galeria** | Fotos guardadas com idade/local, abrir, filtrar, publicar ou apagar. | Confirmação de apagar, selecção múltipla, ordenação e gestão transparente do espaço. |
| **Kamba IA** | Assistente/personagem conversacional de jogo com respostas locais. | Identificar claramente respostas simuladas, preservar privacidade e oferecer respostas úteis sem alegar serviços externos. |
| **A Minha Vida** | Perfil, idade, origem, talento, educação, emprego, património, conquistas e atributos. | Linha temporal visual, metas pessoais, exportação/partilha e explicação das métricas. |
| **Diário** | Registo cronológico de acontecimentos e resultados do jogo. | Pesquisa/filtros, marcar eventos importantes, linha temporal por ano e acessibilidade. |
| **Definições** | Conta, estado de save, modelo de telefone, +18, wallpapers e som; agora também controla o ciclo dia/noite. | Definições consolidadas (gráficos, controlos, privacidade), ajuda contextual, redefinir opções e indicação do que é só local. |
| **DarkCell** | Número, sinal/dados, pacotes, transferências à família e SMS; “Chamada de texto” abre uma conversa escrita, sem áudio. | Histórico de consumo e custos, limite de dados, recibos e mensagens de erro com acção de recuperação. |
| **Calculadora** | Operações básicas, percentagem e atalho de saldo em Kz. | Memória, histórico copiável e modo de cálculo de crédito/juros. |
| **Relógio** | Hora do mundo e cronómetro. | Alarmes/temporizadores persistentes na sessão e mostrar claramente hora do jogo vs. hora real. |
| **Notas** | Notas locais no dispositivo do jogo. | Autosave/estado guardado, pesquisa, edição segura, confirmação de apagar e opção sincronizada para contas online. |
| **Lanterna** | Luz visual para explorar e controlo de ligar/desligar. | Acesso rápido, feedback de bateria/custo se isso fizer parte das regras e preferência de redução de efeitos. |

## Mapa funcional do jogo para próximos trabalhos

- **Entrada e conta:** login/registo, anti-robô, personagem/avatar, carregamento e save.
- **Mundo:** cidade de Luanda, edifícios/interiores, mapa de Angola, NPCs, veículos, clima e ciclo dia/noite.
- **Vida:** origem/família, idade, energia/fome/saúde, educação, emprego, dinheiro, habitação, saúde, lazer, relações e eventos.
- **Apps/dispositivos:** telemóvel, comunicações, finanças, transporte, comércio, conteúdo, estudo e utilitários (catálogo acima).
- **Social online:** presença, chat de texto por proximidade/grupo, amigos, grupos, anúncios e sistemas de comunidade; voz multijogador desactivada.
- **Cidadania/risco:** eleições, polícia, crime, cadeia e fiança.
- **Operação:** Python HTTP API, camada SQLite/PostgreSQL/MongoDB, nginx/router, shards e monitorização/testes em `tools/`.

## Backlog recomendado (por impacto)

1. **Acessibilidade móvel:** alvos de toque ≥44 px, leitor de ecrã, foco visível, contraste, respeitar `prefers-reduced-motion`, landscape e alturas pequenas.
2. **Navegação previsível:** botão voltar/fechar sempre visível; estado de página; swipe não deve capturar scroll vertical nem gestos de jogos dentro das apps.
3. **Resultado persistente para acções:** compras, candidaturas, encomendas, corridas, publicações e operações bancárias devem gerar recibo/estado na própria app; toast só como reforço.
4. **Integração e confiança:** separar conteúdo gerado/local de dados multiplayer/servidor; dizer quando uma acção foi guardada e permitir recuperar após falha de rede.
5. **Segurança e comunidade:** moderação/denúncias, privacidade, limites de transferência, autorização server-side e transparência do +18.
6. **Teste de regressão:** percorrer as 30 apps em viewport Android/iOS, teclado, orientação horizontal, rede lenta, save local e conta online; manter screenshot tests dos fluxos críticos.

## Testes desta ronda

- `node --check` nos quatro módulos JavaScript alterados: passou.
- `python3 -m py_compile server.py tools/teste_api.py`: passou.
- `git diff --check`: passou.
- `tools/teste_api.py` contra um servidor local descartável: todos os testes da API passaram, incluindo captcha, registo/login, save, multiplayer, chat, grupo, eleição, crime, prisão e logout.
- A validação visual em dispositivos reais e a publicação no Northflank continuam pendentes. Os testes usaram somente base SQLite local descartável; não foram usados dados nem credenciais de produção.
