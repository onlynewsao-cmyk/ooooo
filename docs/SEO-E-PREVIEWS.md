# SEO e pré-visualização de links — Próxima Encarnação

**Levantamento:** 5 de dezembro de 2026. URL publicada indicada: `https://p01--novaencarnacao--5qcclvr68d6l.code.run/`.

## Diagnóstico do link sem imagem

- A página partilhada (`/3d/`) tinha apenas título e descrição; não declarava imagem Open Graph nem cartão Twitter.
- A landing (`/`) já tinha `og:image`, mas apontava para `jogar.proximaencarnacao.ao`. No levantamento, esse domínio não resolvia por DNS; assim, um crawler não conseguia ir buscar a capa nesse endereço.
- A capa servida no domínio `code.run`, por outro lado, respondeu com HTTP 200 como JPEG. A imagem tem 1730 × 909 px, proporção próxima da recomendada para cartões largos e ficheiro inferior a 1 MB.
- O Facebook/Meta guarda em cache o preview por URL. Corrigir o HTML não altera automaticamente publicações já partilhadas nem a cache existente.

## O que foi actualizado localmente

- `/3d/`: título, descrição, keywords, canonical, robots, Open Graph (`og:title`, `og:description`, `og:url`, `og:image` e dimensões), Twitter Card e dados estruturados `VideoGame`.
- `/`: URLs canonical, Open Graph, Twitter e JSON-LD agora usam o host `code.run` que está acessível, em vez do domínio `.ao` que não resolvia no teste.
- `sitemap.xml`: endereços do host actual, URL canónica de jogo `/3d/` e `lastmod` actualizado.
- `robots.txt`: aponta para o sitemap no mesmo host.

> Estas são alterações do clone local. A página online só as terá depois do commit/actualização do repositório e de um novo deploy.

## Verificações pós-deploy

1. Abrir a imagem directamente: `https://p01--novaencarnacao--5qcclvr68d6l.code.run/img/capa.jpg` — deve responder 200 sem login.
2. Abrir a URL exacta partilhada (`/3d/`) no [Meta Sharing Debugger](https://developers.facebook.com/tools/debug/) e carregar em **Scrape Again**. Confirmar que `og:image` e as dimensões são lidos. O WhatsApp/Facebook pode conservar a cache anterior.
3. No Google Search Console, verificar o domínio que será permanente, enviar o sitemap e usar **Inspecção de URL → Pedir indexação** para `/` e `/3d/` depois do deploy. Indexação e posição não são imediatas nem garantidas.
4. Quando o domínio `.ao` estiver configurado e acessível publicamente, substituir os URLs absolutos `code.run` em canonical/OG/JSON-LD/sitemap pelo domínio permanente. Não manter um canonical para um host de preview se esse host mudar.

## Como pensar nas “tags para o Google”

- `title`, headings e conteúdo real legível ajudam o Google a entender a página; `description` pode ser usada no snippet, mas o Google também pode gerar outro texto a partir do conteúdo.
- A tag `keywords` continua incluída como metadado genérico, mas **Google Search ignora-a para indexação e ranking**. Não encher o texto de palavras repetidas.
- Open Graph controla principalmente pré-visualizações sociais; não é um botão que garante ranking no Google.
- Canonical, sitemap e dados estruturados ajudam os crawlers a interpretar URLs e conteúdo, mas não garantem indexação nem posição. A propriedade deve ser verificada no Search Console.
