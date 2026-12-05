# SEO e pré-visualização de links — Próxima Encarnação

**Actualizado:** 5 de dezembro de 2026. O domínio `code.run` presente no HTML é o endereço de preview indicado no repositório; não foi confirmado como domínio permanente de produção.

## Rotas actuais

- `/`: jogo 3D e página canónica do jogo.
- `/inicio.html`: versão 2D/página de entrada, com botão para abrir o cliente 3D em `/`.
- `/3d/`: redirecciona para `/` por compatibilidade; não deve voltar ao sitemap.
- `/img/capa.jpg`: capa partilhada por Open Graph e Twitter.

O `sitemap.xml`, canonical, Open Graph e JSON-LD devem reflectir estas rotas. A página raiz usa `index.html`; a página institucional usa `inicio.html`.

## Domínio de produção

O HTML mantém os URLs absolutos no host `p01--novaencarnacao--5qcclvr68d6l.code.run`, que foi usado para a pré-visualização. Antes do lançamento, substituir esse host em `index.html`, `inicio.html`, `sitemap.xml` e `robots.txt` pelo domínio público definitivo. A documentação do Northflank propõe `jogar.proximaencarnacao.ao`, mas o código não o assume como activo sem confirmação de DNS/certificado.

## Verificações pós-deploy

1. Abrir `/` e confirmar que o cliente 3D carrega; abrir `/inicio.html` e confirmar o botão **Jogar agora**.
2. Confirmar que `/3d/` responde com redireccionamento para `/`.
3. Abrir `/img/capa.jpg` sem login e confirmar resposta `200` com `image/jpeg`.
4. No [Meta Sharing Debugger](https://developers.facebook.com/tools/debug/), validar o preview de `/` e `/inicio.html`; a cache de links antigos pode demorar a actualizar.
5. No Google Search Console, verificar o domínio permanente e enviar o sitemap após o deploy. A indexação e posição não são imediatas nem garantidas.

## Como interpretar as tags

- `title`, descrição, conteúdo legível e dados estruturados ajudam os crawlers a interpretar a página; não garantem posição.
- Google Search ignora a meta `keywords` para indexação/ranking.
- Open Graph controla sobretudo pré-visualizações sociais; canonical, sitemap e JSON-LD ajudam a identificar conteúdo/URLs, mas não garantem indexação.
