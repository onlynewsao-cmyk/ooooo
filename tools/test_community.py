"""SQLite regression checks for the Communities API. Run with python3 tools/test_community.py."""
import os
import sys
import tempfile
import time

# Force an isolated local SQLite database; never use deployment credentials in this test.
for _name in ('DATABASE_URL', 'POSTGRES_URI', 'MONGODB_URI'):
    os.environ.pop(_name, None)
_TEST_DIR = tempfile.TemporaryDirectory(prefix='pe-community-test-')
os.environ['PE3D_DB_PATH'] = os.path.join(_TEST_DIR.name, 'community.db')
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import server  # noqa: E402


class Handler:
    def send_json(self, status, payload):
        self.response = (status, payload)
        return self.response


def call(uid, nick, op, **payload):
    handler = Handler()
    status, result = server._community_api(handler, {'op': op, **payload}, uid, nick, time.time())
    assert status == handler.response[0]
    assert result == handler.response[1]
    return result


def main():
    server._rl_ok = lambda *args, **kwargs: True
    now = time.time()
    with server.db() as c:
        for uid, name in enumerate(('Owner', 'Applicant', 'Invitee'), 1):
            c.execute('INSERT INTO users(id,nome,email,salt,hash,adulto,adm,avatar,criado) VALUES(?,?,?,?,?,?,?,?,?)',
                      (uid, name, f'{name.lower()}@example.test', 'salt', 'hash', 1, 0, '{}', now - 86400 * 100))

    private = call(1, 'Owner', 'create', name='Kambas do Kilamba', description='Jogar e conversar', visibility='private')
    assert private['ok']
    cid = private['community_id']
    code = call(1, 'Owner', 'open', community_id=cid)['community']['join_code']
    assert len(code) == 16
    assert not call(2, 'Applicant', 'open', community_id=cid)['ok']
    request_view = call(2, 'Applicant', 'open', join_code=code)
    assert request_view['ok'] and request_view['can_request']
    assert call(2, 'Applicant', 'join_request', join_code=code)['pending']
    assert [r['uid'] for r in call(1, 'Owner', 'join_requests', community_id=cid)['requests']] == [2]
    assert call(1, 'Owner', 'join_request_review', community_id=cid, target_uid=2, decision='approve')['approved']
    assert call(2, 'Applicant', 'open', community_id=cid)['community']['role'] == 'member'

    post = call(2, 'Applicant', 'post', community_id=cid, body='Olá comunidade!')
    assert post['ok']
    post_id = post['post_id']
    assert call(1, 'Owner', 'comment', community_id=cid, post_id=post_id, body='Bem-vindo!')['ok']
    assert call(1, 'Owner', 'react', community_id=cid, post_id=post_id, reaction='👍')['ok']
    message = call(2, 'Applicant', 'message', community_id=cid, body='Bom dia!')['message']
    assert call(1, 'Owner', 'report', community_id=cid, target_type='message',
                target_id=message['id'], reason='spam')['reported']
    report = call(1, 'Owner', 'reports', community_id=cid)['reports'][0]
    assert call(1, 'Owner', 'moderate', community_id=cid, report_id=report['id'], action='remove')['moderated']
    assert call(2, 'Applicant', 'messages', community_id=cid)['messages'] == []

    prefs = call(2, 'Applicant', 'email_prefs', categories={'community_invites': True, 'game_updates': False})['categories']
    assert prefs['community_invites'] is True and prefs['game_updates'] is False
    assert prefs['game_alerts'] is False and prefs['birthday_messages'] is False

    # A member who left can re-enter; a pending request is approved only once.
    assert call(2, 'Applicant', 'leave', community_id=cid)['left']
    assert call(2, 'Applicant', 'join_request', join_code=code)['pending']
    assert call(1, 'Owner', 'join_request_review', community_id=cid, target_uid=2, decision='approve')['approved']
    assert call(2, 'Applicant', 'open', community_id=cid)['community']['role'] == 'member'

    public = call(1, 'Owner', 'create', name='Amigos da Ilha', description='Entrada livre', visibility='public')
    public_id = public['community_id']
    assert call(3, 'Invitee', 'join', community_id=public_id)['joined']
    assert call(3, 'Invitee', 'leave', community_id=public_id)['left']
    assert call(3, 'Invitee', 'join', community_id=public_id)['joined']

    # A private direct invite remains supported alongside approval requests.
    assert call(1, 'Owner', 'invite', community_id=cid, nickname='Invitee')['invited']
    with server.db() as c:
        invite_id = c.execute('SELECT id FROM community_invites WHERE community_id=? AND invitee_uid=3', (cid,)).fetchone()[0]
    assert call(3, 'Invitee', 'invite_accept', invite_id=invite_id)['joined']
    assert call(3, 'Invitee', 'open', community_id=cid)['community']['role'] == 'member'
    print('Community API regression checks passed.')


if __name__ == '__main__':
    main()
    _TEST_DIR.cleanup()
