#!/usr/bin/env python3
"""Testa recuperação de senha em SQLite temporário; não envia e-mails reais."""
import os
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
TEMP = tempfile.TemporaryDirectory(prefix='pe-recovery-test-')
os.environ['PE3D_DB_PATH'] = str(Path(TEMP.name) / 'recovery.sqlite')
os.environ['NODE'] = '1'  # npm define NODE com o caminho do executável no Windows/macOS
for name in ('DATABASE_URL', 'POSTGRES_URI', 'MONGODB_URI', 'MONGO_URL', 'MONGO_URI', 'MONGODB_URL'):
    os.environ.pop(name, None)
os.environ.update({
    'SMTP_HOST': 'smtp.example.test',
    'SMTP_PORT': '587',
    'SMTP_USER': 'test-user',
    'SMTP_PASSWORD': 'test-password',
    'SMTP_FROM': 'jogo@example.test',
})
sys.path.insert(0, str(ROOT))
import server as app  # noqa: E402


class FakeHandler:
    client_address = ('127.0.0.1', 54321)

    def send_json(self, status, body):
        self.response = (status, body)
        return self.response


class CaptureThread:
    started = []

    def __init__(self, target, args=(), **kwargs):
        self.target, self.args, self.kwargs = target, args, kwargs

    def start(self):
        self.started.append(self)


class FakeSMTP:
    messages = []

    def __init__(self, host, port, **kwargs):
        self.host, self.port, self.kwargs = host, port, kwargs

    def ehlo(self):
        return 250, b'OK'

    def starttls(self, **kwargs):
        return 220, b'ready'

    def login(self, user, password):
        assert user == 'test-user' and password == 'test-password'
        return 235, b'OK'

    def send_message(self, msg):
        self.messages.append(msg)

    def quit(self):
        return 221, b'bye'

    def close(self):
        pass


def check(name, condition):
    print(('OK  ' if condition else 'FAIL ') + name)
    if not condition:
        raise SystemExit(1)


assert app.DB_OK, 'A base de teste não inicializou.'
with app.db() as c:
    salt = '0123456789abcdef0123456789abcdef'
    cur = c.execute('INSERT INTO users(nome,email,salt,hash,adulto,avatar,criado) VALUES(?,?,?,?,?,?,?)',
                     ('Conta Teste', 'conta@example.test', salt, app.hash_pw('senha-antiga', salt),
                      0, '{}', time.time()))
    uid = cur.lastrowid
    c.execute('INSERT INTO sessions VALUES(?,?,?)', ('sessao-antiga', uid, time.time()))

with patch.object(app.threading, 'Thread', CaptureThread):
    h = FakeHandler()
    status, body = app._password_forgot(h, {'email': 'conta@example.test'})
check('pedido de recuperação responde sem revelar a conta', status == 200 and body.get('ok'))
check('e-mail fica agendado fora da resposta HTTP', len(CaptureThread.started) == 1)
job = CaptureThread.started[0].args
email, token_key, reset_url, cfg = job
fragment = parse_qs(urlsplit(reset_url).fragment)
token = fragment.get('token', [''])[0]
check('link usa fragmento HTTPS e token aleatório', reset_url.startswith('https://') and len(token) >= 40)
with app.db() as c:
    saved = c.execute('SELECT v FROM kv WHERE k=?', (token_key,)).fetchone()
check('a base guarda registo do token, não o token em claro', bool(saved) and token not in str(saved[0]))

# O remetente é substituído em memória; nenhuma ligação SMTP externa é feita.
with patch.object(app.smtplib, 'SMTP', FakeSMTP):
    app._send_password_reset_email(email, reset_url, cfg)
message = FakeSMTP.messages[-1]
plain_part = message.get_body(preferencelist=('plain',))
html_part = message.get_body(preferencelist=('html',))
plain_body = plain_part.get_content() if plain_part else ''
html_body = html_part.get_content() if html_part else ''
check('email tem alternativas texto simples e HTML', message.get_content_type() == 'multipart/alternative' and bool(plain_part) and bool(html_part))
check('texto simples inclui link, validade e instrução para ignorar', reset_url in plain_body and '30 minutos' in plain_body and 'ignora' in plain_body.lower())
check('HTML tem botão, link de recurso e prazo', 'Criar nova senha' in html_body and f'href="{reset_url}"' in html_body and '30 minutos' in html_body)
check('HTML não depende de imagens externas de tracking', '<img' not in html_body.lower() and 'src="http' not in html_body.lower())

status, body = app._password_reset(FakeHandler(), {'token': token, 'password': 'SenhaNovaSegura123'})
check('link válido altera a senha', status == 200 and body.get('ok'))
with app.db() as c:
    user = c.execute('SELECT salt, hash FROM users WHERE id=?', (uid,)).fetchone()
    sessions = c.execute('SELECT token FROM sessions WHERE user_id=?', (uid,)).fetchall()
check('senha nova valida e sessão antiga revogada', bool(user) and app.hash_pw('SenhaNovaSegura123', user['salt']) == user['hash'] and not sessions)
status, _ = app._password_reset(FakeHandler(), {'token': token, 'password': 'OutraSenhaSegura123'})
check('link não pode ser reutilizado', status == 400)

status, body = app._password_forgot(FakeHandler(), {'email': 'nao-existe@example.test'})
check('e-mail inexistente recebe resposta indistinguível', status == 200 and body.get('mensagem') == app.RESET_GENERIC_MESSAGE and len(CaptureThread.started) == 1)

old = {k: os.environ.get(k) for k in ('SMTP_HOST', 'SMTP_FROM')}
os.environ['SMTP_HOST'] = ''
os.environ['SMTP_FROM'] = ''
status, _ = app._password_forgot(FakeHandler(), {'email': 'conta@example.test'})
check('sem SMTP configurado a rota informa indisponibilidade', status == 503)
for k, v in old.items():
    if v is None:
        os.environ.pop(k, None)
    else:
        os.environ[k] = v
print('Password recovery tests passed.')
