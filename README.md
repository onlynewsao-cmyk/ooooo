# Próxima Encarnação

Simulador de vida angolano com modo social online. O cliente 3D é a página raiz (`index.html`); a versão 2D fica em `inicio.html` e tem um botão para abrir o 3D. Os módulos JavaScript, áudio e vídeo do cliente 3D estão organizados na raiz, em `audio/` e `media/`.

## Começar localmente

```bash
python3 server.py
```

Abrir `http://localhost:8080/`. A versão 2D está em `http://localhost:8080/inicio.html`; `/3d/` redirecciona para a raiz por compatibilidade. Por omissão, o modo local usa SQLite em `data/jogo.db`. **Não uses dados nem credenciais de produção para testar localmente.**

## Código e operação

- Cliente 3D: `index.html`, módulos JavaScript na raiz, áudio em `audio/` e trailer em `media/`.
- API: `server.py`.
- Persistência: `pedb.py` (SQLite local; PostgreSQL/MongoDB por configuração de ambiente).
- Contentor: `Dockerfile`; Northflank: `deploy/northflank/README-NORTHFLANK.md`.
- Teste de API: `python3 tools/teste_api.py http://127.0.0.1:8080` (usa CAPTCHA emitido pelo servidor para os registos de teste).
- Teste de carga/simulação: ver `RELATORIO-SIMULACAO.md` e os scripts em `tools/`.

## Documentação do workspace

- [Auditoria UX móvel, catálogo das 30 apps e backlog](docs/AUDITORIA-UX-MOBILE.md)
- [SEO, metadados sociais e checklist de indexação](docs/SEO-E-PREVIEWS.md)
- [Auditoria de jogo existente](RELATORIO-AUDITORIA.md)
- [Playtest de progressão/economia](RELATORIO-PLAYTEST.md)
- [Simulação online/carga](RELATORIO-SIMULACAO.md)

## Segurança e deploy

Nunca comitar tokens, senhas, bases de dados de produção nem variáveis secretas. Usar variáveis do ambiente de deploy e staging para validar mudanças. O código está no GitHub; isso não confirma, por si só, que o deploy do Northflank foi concluído.
