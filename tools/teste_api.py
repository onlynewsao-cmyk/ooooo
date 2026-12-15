#!/usr/bin/env python3
"""Teste rápido de fumo da API da Próxima Encarnação (local, cluster ou Northflank).

  python3 tools/teste_api.py http://127.0.0.1:8080
  python3 tools/teste_api.py https://jogo.exemplo.ao

Cria contas de teste, põe dois jogadores na mesma cidade paralela e testa: registo, login, me, save, perfil,
presença (mp), chat, anúncios, convites de amizade, trends/desafios, grupos, eleições, crime/prisão/fiança e logout.
Imprime OK/FALHOU por passo e termina com código 1 se algo falhar.
"""
import base64, json, random, re, string, sys, time, urllib.error, urllib.request

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8080').rstrip('/')
FAL = []


def req(path, body=None, tok=None, sh=None, method=None):
    # O servidor exige um CAPTCHA de uso único no registo. O teste lê a pergunta
    # emitida pelo próprio servidor e responde-lhe, sem desactivar a protecção.
    if path == '/api/register' and body is not None:
        cc, challenge = req('/api/captcha')
        m = re.fullmatch(r'Quanto é (\d+) ([+−]) (\d+)\?', challenge.get('pergunta', '')) if cc == 200 else None
        if m:
            a, op, b = m.groups()
            body = dict(body, cap_id=challenge['id'], cap_res=str(int(a) + (int(b) if op == '+' else -int(b))))
    u = BASE + path + (('&' if '?' in path else '?') + f'sh={sh}' if sh else '')
    h = {'Content-Type': 'application/json', 'Accept-Encoding': 'identity'}
    if tok:
        h['Authorization'] = 'Bearer ' + tok
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(u, data=data, headers=h, method=method or ('POST' if body is not None else 'GET'))
    try:
        with urllib.request.urlopen(r, timeout=20) as f:
            return f.status, json.loads(f.read() or b'{}')
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read() or b'{}')
        except Exception:
            return e.code, {}


def ok(nome, cond, extra=''):
    print(('  OK      ' if cond else '  FALHOU  ') + nome + (f'  ({extra})' if extra and not cond else ''))
    if not cond:
        FAL.append(nome)
    return cond


class J:
    def __init__(s, nome):
        s.nome, s.sh, s.tok, s.id, s.since = nome, 0, None, None, 0

    def mp(s, x=0, z=0, want=None, **kw):
        body = {'room': 'rua', 'x': x, 'z': z, 'yaw': 0, 'mv': 0, 'nick': s.nome, 'since': s.since, 'cv': 1,
                'cfg': {'g': 'f', 'pele': 2}, 'kz': 50000}
        body.update(kw)
        for _ in range(6):
            if want:
                body['sh'] = want
            c, d = req('/api/mp', body, s.tok, s.sh or want)
            if c == 200 and d.get('move'):
                want = d['move']; s.sh = 0
                continue
            if c == 200 and d.get('sh'):
                s.sh = d['sh']
            return c, d
        return c, d


def main():
    print(f'Teste da API em {BASE}')
    c, d = req('/api/ping')
    ok('ping', c == 200 and d.get('ok'), c)
    c, d = req('/api/voz', {})
    ok('endpoint de voz desactivado', c == 410 and not d.get('ok'), (c, d))
    tag = ''.join(random.choice(string.ascii_lowercase) for _ in range(6))
    A, B = J('Teste' + tag[:3] + 'A'), J('Teste' + tag[:3] + 'B')
    for P in (A, B):
        c, d = req('/api/register', {'nome': P.nome, 'email': f'{P.nome.lower()}{tag}@teste.ao', 'senha': 'segredo123', 'adulto': True, 'avatar': {'g': 'f'}})
        ok(f'registo {P.nome}', c == 200 and d.get('token'), (c, d))
        P.tok, P.id = d.get('token'), (d.get('user') or {}).get('id')
    c, d = req('/api/register', {'nome': 'X', 'email': f'{A.nome.lower()}{tag}@teste.ao', 'senha': 'segredo123'})
    ok('registo repetido recusado', c == 400 or c == 409, c)
    c, d = req('/api/login', {'email': f'{A.nome.lower()}{tag}@teste.ao', 'senha': 'segredo123'})
    ok('login', c == 200 and d.get('token'), c)
    A.tok = d.get('token') or A.tok
    c, d = req('/api/login', {'email': f'{A.nome.lower()}{tag}@teste.ao', 'senha': 'errada'})
    ok('login com senha errada recusado', c == 401, c)
    c, d = req('/api/save', {'save': {'vivo': True, 'nome': A.nome, 'idade': 24, 'dinheiro': 1234, 'lista': list(range(50)), 'seg': 98765, 'verificado': True}, 'meta': {'vidas': [1]}}, A.tok)
    ok('save', c == 200 and d.get('ok'), (c, d))
    c, d = req('/api/me', tok=A.tok)
    ok('me devolve o save', c == 200 and (d.get('save') or {}).get('dinheiro') == 1234 and d.get('meta') == {'vidas': [1]}, (c, str(d)[:120]))
    c, d = req('/api/profile', {'avatar': {'g': 'f', 'cabelo': 3}}, A.tok)
    ok('perfil', c == 200 and d.get('user', {}).get('avatar', {}).get('cabelo') == 3, (c, d))
    c, d = req('/api/social', {'op': 'perfil', 'fid': A.id}, B.tok)
    vida_publica = d.get('vida') or {}
    ok('perfil público não expõe campos sociais offline antigos', c == 200 and d.get('ok') and 'seg' not in vida_publica and 'verificado' not in vida_publica, sorted(vida_publica))

    # presença: A escolhe cidade, B pede a mesma
    c, d = A.mp(0, 0)
    ok('mp A entra numa cidade', c == 200 and A.sh >= 1, (c, d))
    c, d = B.mp(1, 1, want=A.sh)
    ok('mp B na mesma cidade', c == 200 and B.sh == A.sh, (c, B.sh, A.sh, d.get('erro')))
    time.sleep(.3)
    c, d = A.mp(0, 0, all=1)
    ok('A vê B por perto', c == 200 and any(p.get('id') == B.id for p in d.get('players', [])), [p.get('id') for p in d.get('players', [])])
    far = next((p for p in d.get('all', []) if p.get('id') == B.id), {})
    ok('lista online do Dá um Pulo inclui localização', bool(far) and far.get('x') == 1 and far.get('z') == 1 and far.get('room') == 'rua@Luanda', far)
    ok('contagem online', d.get('online', 0) >= 2, d.get('online'))
    c, d = req('/api/welcome', {'op': 'links'}, A.tok, A.sh)
    ok('links do Welcome são visíveis a jogadores autenticados', c == 200 and d.get('ok') and isinstance(d.get('links'), list), d)
    c, d = req('/api/welcome', {'op': 'save_links', 'links': []}, A.tok, A.sh)
    ok('não-admin não pode editar links do Welcome', c == 404, c)
    c, d = req('/api/welcome', {'op': 'teleport_all'}, A.tok, A.sh)
    ok('não-admin não pode teletransportar a cidade', c == 404, c)
    c, d = req('/api/chat', {'txt': 'Olá kamba, bom dia!', 'scope': 'todos'}, A.tok, A.sh)
    ok('chat enviar', c == 200 and d.get('ok'), (c, d))
    c, d = req('/api/chat', {'txt': 'és um idiota', 'scope': 'todos'}, A.tok, A.sh)
    ok('filtro de ofensas', c == 200 and (not d.get('ok') or d.get('aviso')), d)
    c, d = B.mp(1, 1)
    ok('B recebe a mensagem de A', any(m.get('uid') == A.id and 'kamba' in m.get('txt', '') for m in d.get('chat', [])), [m.get('txt') for m in d.get('chat', [])][-3:])

    c, d = req('/api/ads/new', {'fmt': 'poster', 'tpl': 'classico', 't': 'Kitanda da ' + A.nome[-4:], 's': 'Fuba e peixe fresco', 'cta': 'Passa cá', 'marca': 'Kitanda'}, A.tok, A.sh)
    ok('publicar anúncio', c == 200 and d.get('ok'), (c, d))
    time.sleep(.2)
    c, d = req('/api/ads', tok=A.tok, sh=A.sh)
    ok('lista de anúncios', c == 200 and isinstance(d.get('ads'), list), c)

    c, d = req('/api/amigos', {'op': 'add', 'fid': B.id}, A.tok, A.sh)
    ok('pedido de amizade', c == 200 and d.get('ok'), d)
    c, d = req('/api/amigos', {'op': 'add', 'fid': A.id}, B.tok, B.sh)
    ok('aceitar amizade', c == 200 and d.get('estado') == 'amigos', d)
    c, d = req('/api/amigos', {'op': 'list'}, A.tok, A.sh)
    ok('lista de amigos', c == 200 and any(x.get('id') == B.id for x in d.get('amigos', [])), str(d)[:200])
    sample_jpeg = b'\xff\xd8\xff' + bytes(range(128)) + b'\xff\xd9'
    photo_data = 'data:image/jpeg;base64,' + base64.b64encode(sample_jpeg).decode('ascii')
    c, d = req('/api/bwe', {'op': 'post', 'txt': 'A passear com os kambas #LuandaVibes', 'img': photo_data}, A.tok)
    ok('publicar foto no Bwé Social ao vivo', c == 200 and d.get('ok'), d)
    c, d = req('/api/bwe', {'op': 'post', 'txt': 'Publicação sem imagem para testar o formato normal.'}, B.tok)
    ok('publicar texto no Bwé Social ao vivo', c == 200 and d.get('ok'), d)
    c, d = req('/api/bwe', {'op': 'feed'}, B.tok)
    friend_post = next((x for x in d.get('items', []) if x.get('u') == A.id), None)
    ok('Bwé Social mostra a foto e prioriza os kambas', c == 200 and friend_post and friend_post.get('am') and friend_post.get('img') == photo_data, str(d)[:240])

    c, d = req('/api/amigos', {'op': 'invite'}, A.tok, A.sh)
    invite = d.get('token')
    ok('criar convite pessoal de amizade', c == 200 and d.get('ok') and len(invite or '') >= 20, d)
    C = J('Teste' + tag[:3] + 'C')
    c, d = req('/api/register', {'nome': C.nome, 'email': f'{C.nome.lower()}{tag}@teste.ao', 'senha': 'segredo123', 'adulto': True, 'avatar': {'g': 'f'}, 'convite': invite})
    ok('registo através de convite cria pedido ao anfitrião', c == 200 and d.get('invite_from') == A.nome, (c, d.get('invite_from')))
    C.tok, C.id = d.get('token'), (d.get('user') or {}).get('id')
    c, d = req('/api/bwe', {'op': 'post', 'txt': 'Imagem inválida para teste', 'img': 'data:image/jpeg;base64,not-valid!'}, C.tok)
    ok('Bwé Social rejeita imagens inválidas', c == 400, (c, d))
    c, d = req('/api/amigos', {'op': 'list'}, A.tok, A.sh)
    ok('pedido de amizade do novo convidado', c == 200 and any(x.get('id') == C.id for x in d.get('pedidos', [])), str(d)[:240])
    c, d = req('/api/amigos', {'op': 'add', 'fid': C.id}, A.tok, A.sh)
    ok('aceitar amizade criada pelo convite', c == 200 and d.get('estado') == 'amigos', d)

    c, d = req('/api/trends', {'op': 'feed'}, A.tok)
    trends = d.get('trends') or []
    ok('carregar trends diários com locais e formatos', c == 200 and d.get('ok') and len(trends) >= 10 and any(x.get('id') == 'kamba' for x in trends) and any(x.get('placeId') == 'farra' for x in trends), str(d)[:250])
    ok('trends seguem o dia de Angola', d.get('day') == time.strftime('%Y-%m-%d', time.gmtime(time.time() + 3600)), d.get('day'))
    ok('feed descreve modos e actividade verificável sem depender de acções offline', bool(trends) and all('mode' in x and 'format' in x for x in trends) and any(x.get('action') == 'kuduro' for x in trends), [x.get('action') for x in trends])
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kuduro', 'txt': '💃 O meu passo de kuduro #KuduroChallenge'}, A.tok)
    ok('desafio contextualizado recusa publicação fora da discoteca', c == 400 and 'Discoteca Kizomba' in d.get('erro', ''), d)
    A.mp(0, 0, room='iv:farra')
    c, d = req('/api/trends', {'op': 'feed'}, A.tok)
    farra = next((x for x in d.get('trends', []) if x.get('id') == 'kuduro'), {})
    ok('feed reconhece o jogador dentro do local do desafio', c == 200 and farra.get('atPlace') and not farra.get('actionReady'), farra.get('atPlace'))
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kuduro', 'txt': '💃 O meu passo de kuduro #KuduroChallenge'}, A.tok)
    ok('Kuduro exige executar a dança antes de publicar', c == 400 and 'dança de Kuduro' in d.get('erro', ''), d)
    A.mp(0, 0, room='iv:farra', em='kuduro')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kuduro', 'txt': '💃 O meu passo de kuduro #KuduroChallenge'}, A.tok)
    entry_id = (d.get('entry') or {}).get('id')
    ok('participar num trend no local correcto', c == 200 and d.get('ok') and entry_id, d)
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kuduro', 'txt': 'Outra tentativa'}, A.tok)
    ok('um post por trend por dia', c == 200 and d.get('ok') and d.get('duplicate'), d)
    c, d = req('/api/trends', {'op': 'feed'}, A.tok)
    saved_kuduro = next((x for x in d.get('trends', []) if x.get('id') == 'kuduro'), {})
    ok('participação diária persiste no quadro', c == 200 and any(x.get('id') == entry_id for x in saved_kuduro.get('entries', [])), d.get('day'))
    A.mp(0, 0, room='rua')
    B.mp(1, 1, room='rua')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'roque', 'txt': 'Calulu com funge, a minha escolha #SaborDaBanda'}, A.tok)
    ok('local de rua também é validado antes da participação', c == 400 and 'Mercado do Roque' in d.get('erro', ''), d)
    A.mp(-30, 16.8, room='rua')
    B.mp(-31, 16.8, room='rua')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'roque', 'participants': [B.id], 'txt': 'Calulu com funge, a minha escolha #SaborDaBanda'}, A.tok)
    ok('desafio solo-ou-grupo reconhece kamba aceite no mercado', c == 200 and d.get('ok') and 'with' in (d.get('entry') or {}), d)
    A.mp(0, 0, room='iv:ginasio')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'skills', 'txt': 'Dois toques e um remate leve #SkillsNoEstadio'}, A.tok)
    ok('challenge de grupo exige pelo menos um participante', c == 400 and '1 a 3 kambas' in d.get('erro', ''), d)
    B.mp(0.5, 0.5, room='iv:ginasio')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'skills', 'participants': [B.id], 'txt': 'Dois toques e um remate leve #SkillsNoEstadio'}, A.tok)
    ok('challenge de grupo aceita jogadores no interior e local certos', c == 200 and d.get('ok'), d)
    A.mp(0, 0, room='rua')
    c, d = B.mp(50, 0, room='rua')
    ok('B consegue afastar-se para testar o desafio em dupla', c == 200 and B.sh == A.sh, (c, d.get('erro')))
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kamba', 'fid': B.id, 'txt': 'Dança com o meu kamba #PasseioComKambas'}, A.tok)
    ok('desafio em dupla rejeita um kamba longe', c == 400 and '35 m' in d.get('erro', ''), d)
    B.mp(1, 1, room='rua')
    c, d = req('/api/trends', {'op': 'submit', 'trend': 'kamba', 'fid': B.id, 'txt': 'Dança com o meu kamba #PasseioComKambas'}, A.tok)
    kamba_entry = (d.get('entry') or {}).get('id')
    ok('desafio em dupla exige e reconhece kamba online próximo', c == 200 and d.get('ok') and kamba_entry, d)
    c, d = req('/api/trends', {'op': 'like', 'id': kamba_entry}, B.tok)
    ok('gostar da participação de um amigo', c == 200 and d.get('ok') and d.get('on'), d)

    gt = ('T' + tag[:3]).upper()
    c, d = req('/api/grupo', {'op': 'criar', 'nome': 'Kambas ' + tag, 'tag': gt, 'tipo': 'clube', 'lema': 'Juntos sempre'}, A.tok, A.sh)
    ok('criar grupo', c == 200 and d.get('ok'), d)
    gid = d.get('gid')
    c, d = req('/api/grupo', {'op': 'entrar', 'gid': gid}, B.tok, B.sh)
    ok('entrar no grupo', c == 200 and d.get('ok'), d)
    c, d = req('/api/grupo', {'op': 'meu'}, A.tok, A.sh)
    ok('o meu grupo tem 2 membros', c == 200 and len((d.get('grupo') or {}).get('membros', [])) == 2, str(d)[:200])
    c, d = req('/api/grupo', {'op': 'lista'}, A.tok, A.sh)
    ok('lista de grupos', c == 200 and any(g.get('id') == gid for g in d.get('grupos', [])), c)

    c, d = req('/api/pol', {'op': 'estado'}, A.tok, A.sh)
    ok('eleições: estado', c == 200 and d.get('ok'), d)
    c, d = req('/api/pol', {'op': 'candidatar', 'partido': 'Partido ' + tag, 'promessa': 'Mais escolas e estradas', 'orc': 'educacao', 'iva': 10}, A.tok, A.sh)
    ok('candidatar', c == 200 and d.get('ok'), d)
    c, d = req('/api/pol', {'op': 'votar', 'cid': A.id}, B.tok, B.sh)
    ok('votar', c == 200 and d.get('ok') and any(x.get('uid') == A.id and x.get('votos', 0) >= 1 for x in d.get('cands', [])), str(d)[:200])
    req('/api/pol', {'op': 'desistir'}, A.tok, A.sh)

    # polícia e ladrão (PvP): B fica de serviço como agente, A rouba B? Não pode (agente). A rouba um peão
    c, d = req('/api/crime', {'tipo': 'npc'}, A.tok, A.sh)
    ok('crime', c == 200 and d.get('ok'), d)
    if d.get('ok') and not d.get('preso') and d.get('wl', 0) > 0:
        B.mp(0.5, 0.5, pol=True)
        A.mp(0, 0)
        c, d = req('/api/prender', {'alvo': A.id}, B.tok, B.sh)
        ok('agente prende o procurado', c == 200 and d.get('ok'), d)
    c, d = req('/api/fianca', {}, A.tok, A.sh)
    ok('fiança', c == 200 and d.get('ok'), d)

    c, d = req('/api/grupo', {'op': 'sair'}, B.tok, B.sh)
    c, d = req('/api/grupo', {'op': 'sair'}, A.tok, A.sh)
    ok('sair do grupo', c == 200 and d.get('ok'), d)
    c, d = req('/api/logout', {}, B.tok, B.sh)
    ok('logout', c == 200 and d.get('ok'), d)
    c, d = req('/api/me', tok=B.tok)
    ok('sessão terminada', c == 401, c)
    print(('\nTUDO OK' if not FAL else f'\n{len(FAL)} FALHA(S): ' + ', '.join(FAL)))
    sys.exit(1 if FAL else 0)


if __name__ == '__main__':
    main()
