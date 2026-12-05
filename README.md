# Próxima Encarnação

Simulador de vida angolano 3D com modo social online. A página de entrada está em `index.html`; a cidade jogável está em `3d/`.

## Começar localmente

```bash
python3 server.py
```

Abrir `http://localhost:8080/3d/`. Por omissão, o modo local usa SQLite em `data/jogo.db`. **Não uses dados nem credenciais de produção para testar localmente.**

## Código e operação

- Cliente 3D: `3d/index.html` e módulos JavaScript em `3d/`.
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

Nunca comitar tokens, senhas, bases de dados de produção nem variáveis secretas. Usar variáveis do ambiente de deploy e staging para validar mudanças. As alterações desta cópia local ainda não foram enviadas para GitHub/Northflank.
