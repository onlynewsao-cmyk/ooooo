import json
import os
import tempfile
import threading
import unittest
from unittest.mock import patch


def setup_server():
    tmp = tempfile.TemporaryDirectory()
    os.environ['PE3D_DB_PATH'] = os.path.join(tmp.name, 'test.db')
    import server
    server._db_boot_init()
    return tmp, server


class HomeBackendTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp, cls.s = setup_server()

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()
        os.environ.pop('PE3D_DB_PATH', None)

    def setUp(self):
        with self.s.db() as c:
            c.execute('DELETE FROM users')
            c.execute('DELETE FROM sessions')
            c.execute("DELETE FROM kv WHERE k LIKE 'mp:home:%'")
            c.execute('DELETE FROM evq')
        self.s.HOME_ACCESS_CACHE.clear()
        self.s.HOME_VISIT_CACHE.clear()
        self.s.HOME_STEAL_T.clear()
        self.s.PLAYERS.clear()
        self.owner = self._user('Dono', self._save(moveis=['cama', 'mesa']))
        self.visitor = self._user('Visitante', self._save(moveis=[]))
        self.visitor2 = self._user('VisitanteDois', self._save(moveis=[]))

    def _save(self, security=0, moveis=None, casa=None, imoveis=None):
        return {
            'casa': casa or {'tipo': 'arrendada', 'id': 'quarto'},
            'imoveis': imoveis or [],
            'moveis': list(moveis or []),
            'moveisRoubo': [], 'mpHomeRev': 0,
            'v6': {'casa': {'fechadura': int(security >= 25), 'alarme': int(security >= 60), 'cctv': int(security >= 80)}},
        }

    def _user(self, name, save):
        with self.s.db() as c:
            c.execute('INSERT INTO users(nome,email,hash,salt,save,meta,criado,adm,avatar,adulto) VALUES(?,?,?,?,?,?,?,?,?,?)',
                      (name, f'{name.lower()}@test.invalid', 'x', 'x', json.dumps(save), '{}', 0, 0, '🙂', 0))
            return c.execute('SELECT last_insert_rowid()').fetchone()[0]

    def _handler(self, uid):
        h = object.__new__(self.s.H)
        h.mp_uid = lambda: (uid, self._name(uid), 0)
        h.send_json = lambda code, obj: (code, obj)
        return h

    def _name(self, uid):
        with self.s.db() as c:
            row = c.execute('SELECT nome FROM users WHERE id=?', (uid,)).fetchone()
            return row['nome'] if row else f'Jogador{uid}'

    def _request(self, uid, payload):
        return self.s.H.home(self._handler(uid), payload)[1]

    def _mp_request(self, uid, payload):
        h = object.__new__(self.s.H)
        h.mp_uid = lambda: (uid, self._name(uid), 0)
        h.send_json = lambda code, obj: (code, obj)
        h.headers = {}
        h.client_address = ('127.0.0.1', 12345)
        return self.s.H._mp(h, '/api/mp', payload)[1]

    def _open_door(self, open_=True):
        return self._request(self.owner, {'op': 'door', 'open': open_})

    def _visit(self, visitor=None):
        return self._request(visitor or self.visitor, {'op': 'visit', 'owner': self.owner})

    def _enter_as(self, visitor, ticket, item='cama'):
        self.s.PLAYERS[visitor] = {'id': visitor, 'room': f'casa#{self.owner}', 't': self.s.time.time(), 'nick': self._name(visitor)}
        return self._request(visitor, {'op': 'steal', 'owner': self.owner, 'item': item, 'ticket': ticket})

    def _get_save(self, uid):
        with self.s.db() as c:
            return self.s._home_read_user(c, uid)['save']

    def test_offline_owner_door_survives_and_visitor_can_enter(self):
        self.assertTrue(self._open_door(True)['home']['open'])
        self.assertTrue(self.s._home_access_open(self.owner))
        visit = self._visit()
        self.assertTrue(visit.get('ok'))
        ticket = visit['home']['ticket']
        self.assertTrue(self.s._home_visit_valid(self.visitor, self.owner, ticket))
        self.assertFalse(self.s._home_visit_valid(self.visitor, self.owner, 'forged-ticket'))
        # No multiplayer-presence record is required for the homeowner.
        self.assertNotIn(self.owner, self.s.PLAYERS)

    def test_multiplayer_room_gate_requires_a_live_visit_ticket(self):
        self._open_door(True)
        visit = self._visit()
        ticket = visit['home']['ticket']
        self.s.PLAYERS.pop(self.visitor, None)
        body = {'room': f'casa#{self.owner}', 'homeTicket': ticket, 'nick': self._name(self.visitor),
                'x': 0, 'z': 0, 'yaw': 0, 'mv': 0, 'since': 0, 'dv': 'test-device'}
        response = self._mp_request(self.visitor, body)
        self.assertFalse(response['homeDenied'])
        self.assertEqual(self.s._mp_room_base(self.s.PLAYERS[self.visitor]['room']), f'casa#{self.owner}')
        self._open_door(False)
        response = self._mp_request(self.visitor, body)
        self.assertTrue(response['homeDenied'])
        self.assertEqual(self.s._mp_room_base(self.s.PLAYERS[self.visitor]['room']), 'rua')

    def test_closed_door_blocks_visit_and_theft(self):
        self._open_door(False)
        visit = self._visit()
        self.assertFalse(visit.get('ok'))
        result = self._enter_as(self.visitor, 'invalid-ticket')
        self.assertFalse(result.get('ok'))
        self.assertEqual(self._get_save(self.owner)['moveis'], ['cama', 'mesa'])
        self.assertEqual(self._get_save(self.visitor)['moveis'], [])

    def test_residential_security_block_transfers_nothing(self):
        self._open_door(True)
        with self.s.db() as c:
            self.s._home_save_merge(c, self.owner, self._save(security=80, moveis=['cama', 'mesa']))
        ticket = self._visit()['home']['ticket']
        with patch.object(self.s.random, 'random', return_value=0.0):
            result = self._enter_as(self.visitor, ticket)
        self.assertTrue(result.get('blocked'))
        self.assertEqual(result.get('security'), 80)
        self.assertEqual(self._get_save(self.owner)['moveis'], ['cama', 'mesa'])
        self.assertNotIn('cama', self._get_save(self.visitor)['moveisRoubo'])
        self.assertNotIn('cama', self._get_save(self.visitor)['moveis'])

    def test_successful_steal_transfers_selected_furniture(self):
        self._open_door(True)
        ticket = self._visit()['home']['ticket']
        result = self._enter_as(self.visitor, ticket, 'mesa')
        self.assertTrue(result.get('ok'))
        self.assertEqual(result['moveis'], ['mesa'])
        self.assertEqual(self._get_save(self.owner)['moveis'], ['cama'])
        self.assertIn('mesa', self._get_save(self.visitor)['moveis'])

    def test_pending_transfer_recovery_is_idempotent(self):
        key = self.s.HOME_TRANSFER_PREFIX + 'test-recovery'
        record = {'state': 'pending', 'owner': self.owner, 'thief': self.visitor, 'item': 'mesa', 'created': self.s.time.time()}
        with self.s.db() as c:
            c.execute('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)', (key, json.dumps(record)))
        self.s._home_run_locked([self.owner], lambda c: None)
        self.s._home_run_locked([self.visitor], lambda c: None)
        self.assertNotIn('mesa', self._get_save(self.owner)['moveis'])
        self.assertIn('mesa', self._get_save(self.visitor)['moveis'])
        with self.s.db() as c:
            self.assertIsNone(c.execute('SELECT 1 FROM kv WHERE k=?', (key,)).fetchone())

    def test_stolen_furniture_is_held_for_a_visitor_without_a_home(self):
        with self.s.db() as c:
            self.s._home_save_merge(c, self.visitor, self._save(moveis=[], casa={'tipo': 'rua'}))
        self._open_door(True)
        ticket = self._visit()['home']['ticket']
        result = self._enter_as(self.visitor, ticket)
        self.assertTrue(result.get('ok'))
        self.assertIn('cama', self._get_save(self.visitor)['moveisRoubo'])
        self.assertNotIn('cama', self._get_save(self.visitor)['moveis'])

    def test_theft_requires_presence_even_in_cluster_mode(self):
        self._open_door(True)
        ticket = self._visit()['home']['ticket']
        old_cluster = self.s.CLUSTER
        self.s.PLAYERS.clear()
        self.s.CLUSTER = True
        try:
            result = self._request(self.visitor, {'op': 'steal', 'owner': self.owner, 'item': 'cama', 'ticket': ticket})
        finally:
            self.s.CLUSTER = old_cluster
        self.assertFalse(result.get('ok'))
        self.assertIn('cama', self._get_save(self.owner)['moveis'])
        self.assertNotIn('cama', self._get_save(self.visitor)['moveis'])

    def test_stale_save_cannot_restore_stolen_item(self):
        self._open_door(True)
        ticket = self._visit()['home']['ticket']
        self.assertTrue(self._enter_as(self.visitor, ticket).get('ok'))
        with self.s.db() as c:
            stale = self._save(moveis=['cama', 'mesa'])
            merged = self.s._home_save_merge(c, self.owner, stale)
        self.assertNotIn('cama', merged['moveis'])

    def test_concurrent_visitors_cannot_duplicate_the_same_item(self):
        self._open_door(True)
        ticket_a, ticket_b = self._visit(self.visitor)['home']['ticket'], self._visit(self.visitor2)['home']['ticket']
        results = []
        barrier = threading.Barrier(2)

        def attempt(visitor, ticket):
            self.s.PLAYERS[visitor] = {'id': visitor, 'room': f'casa#{self.owner}', 't': self.s.time.time(), 'nick': self._name(visitor)}
            barrier.wait()
            results.append(self._request(visitor, {'op': 'steal', 'owner': self.owner, 'item': 'cama', 'ticket': ticket}))

        threads = [threading.Thread(target=attempt, args=(self.visitor, ticket_a)),
                   threading.Thread(target=attempt, args=(self.visitor2, ticket_b))]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sum(1 for result in results if result.get('ok')), 1)
        self.assertNotIn('cama', self._get_save(self.owner)['moveis'])
        held = [self._get_save(uid)['moveis'].count('cama') + self._get_save(uid)['moveisRoubo'].count('cama')
                for uid in (self.visitor, self.visitor2)]
        self.assertEqual(sum(held), 1)


if __name__ == '__main__':
    unittest.main(verbosity=2)
