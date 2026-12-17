#!/usr/bin/env python3
"""
Próxima Encarnação — servidor do jogo (ficheiros + API de contas)
Só usa a biblioteca padrão do Python 3 (sem instalações).

  python3 server.py            -> http://0.0.0.0:8080
  PORT=9000 python3 server.py  -> outra porta

API (JSON):
  GET  /api/ping
  POST /api/register  {nome, email, senha, adulto, avatar, convite?}
  POST /api/login     {email, senha}
  POST /api/password/forgot {email}  link único por e-mail, válido por 30 min
  POST /api/password/reset {token, password}
  GET  /api/me                       (Authorization: Bearer <token>)
  POST /api/save      {save, meta}   (Authorization: Bearer <token>)
  POST /api/home      {op: status|door|list|visit|steal, ...}  casa aberta, visitas e transferência de mobília
  POST /api/profile   {nome?, avatar?, adulto?}
  POST /api/logout
  POST /api/mp        {room,x,z,yaw,mv,em,nick,cfg?,since}  presença multijogador + chat novo
  GET  /api/ads                                             anúncios ativos (placas, LED, rádio)
  POST /api/ads/new   {fmt,tpl,t,s,cta,marca,cor,ico,cat}   publicar anúncio (filtro de ofensas)
  POST /api/ded       {ch,para,txt}                         dedicatória numa rádio ao vivo
  POST /api/chat      {txt, scope: todos|perto|grupo}       enviar mensagem (filtro de ofensas)
  POST /api/crime     {tipo, alvo?}                         crime (PvP ou contra a cidade) -> nível de procurado
  POST /api/prender   {alvo}                                agente em serviço prende um procurado (< 5 m)
  POST /api/fianca    {}                                    sair da cadeia (o cliente paga a fiança)
  POST /api/amigos    {op: list|add|del|invite, fid?|nick?} amigos e convites de amizade
  POST /api/trends     {op: feed|submit|like, ...}          trends e desafios diários da comunidade
  POST /api/grupo     {op: lista|meu|criar|entrar|sair|expulsar, ...}   gangues, empresas, clubes, partidos, famílias
  POST /api/pol       {op: estado|candidatar|votar|desistir, ...}       eleições para Governador(a) de Luanda
"""
import gzip, hashlib, hmac, json, math, os, random, re, secrets, signal, smtplib, sqlite3, ssl, sys, threading, time, unicodedata
from email.message import EmailMessage
from html import escape as _html_escape
from urllib.parse import quote, urlsplit
import pedb
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, 'data')
os.makedirs(DATA, exist_ok=True)
DB_PATH = os.path.abspath(os.environ.get('PE3D_DB_PATH') or os.path.join(DATA, 'jogo.db'))
os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
LOCK = threading.Lock()
EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')
MAX_BODY = 2_000_000

# ---------- multijogador (memória) ----------
from collections import deque
from chatfilter import filtrar
from nomefilter import validar_nome, limpar as limpar_nome
MP_LOCK = threading.Lock()
PLAYERS = {}          # uid -> estado do jogador
CHAT = deque(maxlen=200)
SEQ = [0]
TOKC = {}             # token -> (uid, nome, t)
STRIKES, MUTE, LASTMSG, NICKC = {}, {}, {}, {}
SMS_T = {}            # uid -> últimos envios de SMS (limite de ritmo)
NEWS = deque(maxlen=80)    # acontecimentos reais do jogo: {n, t, ts}
NEWS_T = {}           # uid -> ts da última notícia publicada (1 a cada 5 min)
BWEP_T = {}           # uid -> ts da última publicação na Bwé Social (1 a cada 90 s)
BWE_IMG_MAX_BYTES = 80_000
BWE_IMG_MAX_CHARS = 110_000
LEAD = {}             # uid -> [nome, kz, fama]  (atualizado em cada /api/save)
HOME_HOUSE_TIERS = {
    'quarto': 'simples', 'chapa': 'simples', 'zango': 'bairro', 't2': 'bairro',
    'kilamba': 'apto', 'vivenda': 'luxo', 'mansao': 'luxo',
}
HOME_FURNITURE = frozenset((
    'colchao', 'cama', 'cama2', 'arcond', 'mesa', 'fogao', 'geladeira', 'sofa',
    'tv', 'som', 'guardaroupa', 'candeeiro', 'tapete', 'pc',
))
HOME_DOOR_PREFIX = 'mp:home:door:'
HOME_TRANSFER_PREFIX = 'mp:home:transfer:'
HOME_ACCESS_CACHE, HOME_ACCESS_LOCK = {}, threading.Lock()
HOME_VISIT_CACHE = {}   # (visitor, owner, ticket) -> (ts, válido)
HOME_STEAL_T = {}       # uid -> ts da última tentativa de roubo de mobília
MP_TIMEOUT = 25   # rede móvel real tem falhas; só expira quem some mesmo
PERTO = 35           # metros: alcance do chat "perto"
DED = deque(maxlen=80)   # dedicatórias nas rádios ao vivo
DSEQ = [0]
LASTDED = {}
LASTAD = {}
ADS_V = [1]          # versão dos anúncios (muda quando alguém publica)
REALAD_RL = {}       # rate limit dos pedidos de publicidade real (hash do IP -> último pedido)
import base64
# ----- vida real: polícia e ladrões, grupos, amigos, política -----
CRIM = {}            # uid -> {'wl': estrelas de procurado 0..5, 'wlT': último crime/decaimento, 'cad': cadeia até (ts)}
EVQ = {}             # uid -> eventos pendentes (roubado, preso, alerta, pedido de amizade, ...)
LASTCRIME = {}
GTAG = {}            # uid -> (tag, gid, tipo) ou None
ADMC = {}            # uid -> 1/0 em cache: é admin? (presença, leaderboard, painel)
WELCOME_TP_T = {}    # uid -> último teletransporte colectivo (anti-spam do Welcome)
CRIME_T = {  # tipo: (estrelas, prob. sucesso, saque mín, saque máx, prob. polícia NPC, nome)
    'npc': (1, .75, 2000, 15000, .10, 'roubo a um peão'),
    'loja': (2, .60, 20000, 120000, .18, 'assalto a uma cantina'),
    'banco': (3, .35, 300000, 2000000, .35, 'assalto ao banco'),
    'carro': (2, .55, 40000, 250000, .20, 'roubo de carro'),
    'carteira': (1, .65, 3000, 25000, .10, 'carteirista'),
    'assalto': (2, .70, 8000, 60000, .15, 'assalto à mão armada'),
}
WL_DECAI = 75        # segundos sem crimes para perder 1 estrela
CAD_POR_WL = 40      # segundos de cadeia por estrela
RONDA_S = 1200       # cada eleição dura 20 min
POL = {'ronda': 1, 'fim': 0, 'cands': {}, 'votou': set()}
GOV = [None]
ORCS = ('saude', 'educacao', 'seguranca', 'economia')
GTIPOS = ('gangue', 'empresa', 'clube', 'partido', 'familia')
AD_FMT = {'poster': (1800, 30000), 'placa': (7200, 150000), 'led': (21600, 450000), 'radio': (3600, 80000), 'mega': (86400, 1500000)}


def _num(v, lo, hi):
    try:
        v = float(v)
    except Exception:
        return 0.0
    return max(lo, min(hi, v)) if v == v else 0.0


def _bwe_image(value):
    """validates a small JPEG data URL used by real-player Bwé Social posts"""
    if not isinstance(value, str) or len(value) > BWE_IMG_MAX_CHARS:
        return None
    match = re.fullmatch(r'data:image/jpeg;base64,([A-Za-z0-9+/]+={0,2})', value)
    if not match:
        return None
    try:
        raw = base64.b64decode(match.group(1), validate=True)
    except Exception:
        return None
    if not (100 <= len(raw) <= BWE_IMG_MAX_BYTES) or not raw.startswith(b'\xff\xd8\xff') or not raw.endswith(b'\xff\xd9'):
        return None
    return value


def _sys(txt, sh=None):
    SEQ[0] += 1
    CHAT.append({'id': SEQ[0], 'uid': 0, 'nick': '', 'txt': txt, 'room': '*', 't': time.time(), 'sys': 1, '_sh': sh})


MP_ACTIVE_PROVINCE = 'Luanda'


def _mp_room_base(room):
    return str(room or 'rua').split('@', 1)[0]


def _mp_room(room, is_admin=False):
    """Keep regular accounts in Luanda; admins may still inspect development provinces."""
    room = str(room or 'rua')[:40]
    if is_admin:
        if '@' not in room:
            return room[:33] + '@' + MP_ACTIVE_PROVINCE
        return room
    base = _mp_room_base(room) or 'rua'
    return base[:33] + '@' + MP_ACTIVE_PROVINCE


def _mp_is_street(room):
    return _mp_room_base(room) == 'rua'


MP_LUANDA_WALK = ((-178.0, 178.0, -100.0, 148.0), (-154.0, -146.0, -116.0, -99.0), (-172.0, -18.0, -141.0, -114.0))


def _mp_is_luanda(room):
    parts = str(room or '').rsplit('@', 1)
    return len(parts) == 2 and parts[1].casefold() == MP_ACTIVE_PROVINCE.casefold()


def _mp_position(room, x, z):
    """Bound local interior coordinates and keep public Luanda presence inside walkable land."""
    if not _mp_is_street(room):
        return round(_num(x, -30, 30), 2), round(_num(z, -30, 30), 2)
    if _mp_is_luanda(room):
        x = _num(x, -400, 400)
        z = _num(z, -400, 400)
        for x0, x1, z0, z1 in MP_LUANDA_WALK:
            if x0 <= x <= x1 and z0 <= z <= z1:
                return round(x, 2), round(z, 2)
        nearest = []
        for x0, x1, z0, z1 in MP_LUANDA_WALK:
            px = max(x0, min(x, x1))
            pz = max(z0, min(z, z1))
            nearest.append(((px - x) ** 2 + (pz - z) ** 2, px, pz))
        _, x, z = min(nearest)
    else:  # Only admins can retain a development-province room; their map centres reach z≈2,500.
        x = _num(x, -1200, 1200)
        z = _num(z, -400, 3000)
    return round(x, 2), round(z, 2)


# ----- escala: development-map shards, aggregate cache per second -----
SHARD_CAP = int(os.environ.get('SHARD_CAP', 250))
SAVE_S = max(10, int(os.environ.get('SAVE_S', 15)))        # o cliente grava no servidor no máximo 1 vez a cada SAVE_S s
ANO_GAP = 20*60   # intervalo mínimo entre anos antes da idade adulta
ANO_ADULT_GAP = 31*24*60*60   # depois dos 18 anos, pelo menos 31 dias reais entre aniversários
POLL_MUL = max(1.0, min(3.0, float(os.environ.get('POLL_MUL', 1))))   # >1 = clientes perguntam menos vezes (menos tráfego)   # jogadores por cidade paralela
VIEW = 140                                          # só recebes jogadores a menos de 140 m (na rua)
MAX_PS = 24                                         # e no máximo os 24 mais perto
AGG = {'t': 0, 'chs': {}, 'pol': 0, 'sh': {}}
LASTEXP = [0]
SUS = {}                                            # anti-batota: uid -> motivo
KZH = {}                                            # uid -> (t, dinheiro reportado)
# ----- perfil social: ações entre jogadores (acenar, respeito, dinheiro, namoro, convites, denúncias) -----
SOCT = {}      # (de, para, ação) -> última vez
KZDAY = {}     # uid -> (dia, total enviado hoje)
NAMP = {}      # (de, para) -> pedido de namoro pendente {t, info}
REPORTS = {}   # uid denunciado -> {denunciante: t}
WX = {'modo': 'auto', 'fim': 0}   # 👑 tempo controlado pelo Criador: auto|sol|chuva|noite|dia
KICK = {}      # uid -> ts até quando está expulso da cidade
PFC = {}       # cache de perfis: uid -> (t, dados)
DESP = {}      # (desafiante, desafiado) -> desafio pendente
PRESENTES = ('flores', 'chocolate', 'gasosa', 'perfume', 'relogio', 'pano', 'telemovel', 'carro')
DESAFIOS = ('braco', 'quiz', 'danca', 'corrida')
TREND_LOCK = threading.RLock()   # serializa actualizações do quadro no processo; o PostgreSQL também bloqueia a linha partilhada
TREND_EMOTE_WINDOW = 120
TREND_EMOTE_NAMES = {'kuduro': 'a dança de Kuduro'}
TREND_PLACES = {
    # Os pontos de rua espelham LOC_POS em city.js; os interiores usam os IDs de mpRoom().
    'mercado': {'name': 'Mercado do Roque', 'kind': 'street', 'x': -30.0, 'z': 16.8, 'radius': 28.0},
    'praia': {'name': 'Praia da Ilha', 'kind': 'street', 'x': -100.0, 'z': -133.0, 'radius': 30.0},
    'welcome': {'name': 'Welcome · Centro da Comunidade', 'kind': 'street', 'x': 15.0, 'z': 51.2, 'radius': 24.0},
    'obras': {'name': 'Terrenos & Obras · Viana', 'kind': 'street', 'x': -90.0, 'z': 116.8, 'radius': 28.0},
    'farra': {'name': 'Discoteca Kizomba · Ilha', 'kind': 'interior'},
    'empresa': {'name': 'Torre Empresarial · Baixa', 'kind': 'interior'},
    'emprego': {'name': 'Centro de Emprego · Mutamba', 'kind': 'interior'},
    'escola': {'name': 'Escola & Universidade · Mutamba', 'kind': 'interior'},
    'igreja': {'name': 'Igreja · Rangel', 'kind': 'interior'},
    'ginasio': {'name': 'Ginásio & Estádio · Talatona', 'kind': 'interior'},
    'shopping': {'name': 'Kianda Mall · Talatona', 'kind': 'interior'},
    'casa': {'name': 'Uma casa com acesso autorizado', 'kind': 'home'},
}
TREND_CHALLENGES = (
    {'id': 'kuduro', 'tag': '#KuduroChallenge', 'title': 'Passinho do Candongueiro', 'ico': '💃',
     'format': 'Dança / coreografia curta', 'inspiration': 'Dance challenge', 'mode': 'solo_group', 'place': 'farra', 'emote': 'kuduro',
     'prompt': 'Na Discoteca Kizomba, abre Gestos e Danças (G no PC ou 🕺 no telemóvel), escolhe Kuduro e cria o teu passinho. Num dueto, cada participante faz o gesto. Mantém os movimentos seguros.'},
    {'id': 'humor', 'tag': '#HumorAO', 'title': 'A vida na banda', 'ico': '😂',
     'format': 'Storytime / humor', 'inspiration': 'Storytime', 'mode': 'solo_group',
     'prompt': 'Conta uma história engraçada da vida em Angola, sem expor nomes ou conversas privadas.'},
    {'id': 'luanda', 'tag': '#LuandaVibes', 'title': 'O teu canto favorito', 'ico': '🌅',
     'format': 'POV / lugar favorito', 'inspiration': 'POV e location check', 'mode': 'solo_group',
     'prompt': 'Descreve um momento do teu dia e o lugar do jogo onde aconteceu.'},
    {'id': 'carreira', 'tag': '#CarreiraAO', 'title': 'Dica de carreira', 'ico': '💡',
     'format': 'Dica rápida', 'inspiration': 'Dica em 15 segundos', 'mode': 'solo_group', 'place': 'emprego',
     'prompt': 'Partilha uma dica que aprendeste na escola ou no trabalho, em três frases curtas.'},
    {'id': 'estrada', 'tag': '#AngolaEmRota', 'title': 'Angola em rota', 'ico': '🧭',
     'format': 'Mini travel-vlog', 'inspiration': 'Travel challenge', 'mode': 'solo',
     'prompt': 'Faz uma viagem no jogo e descreve a província, o prato ou o marco que mais te chamou a atenção.', 'travel': True},
    {'id': 'kamba', 'tag': '#PasseioComKambas', 'title': 'Dueto com um kamba', 'ico': '🤝',
     'format': 'Dueto / chamada e resposta', 'inspiration': 'Duet challenge', 'mode': 'duo', 'friend': True,
     'prompt': 'Encontra um kamba online perto de ti e escreve uma chamada e resposta para fazerem juntos.'},
    {'id': 'roque', 'tag': '#SaborDaBanda', 'title': 'Review do Roque', 'ico': '🥘',
     'format': 'Review de comida', 'inspiration': 'Food review', 'mode': 'solo_group', 'place': 'mercado',
     'prompt': 'Faz uma mini-review de um prato angolano que pedirias no Mercado do Roque. Não exponhas outras pessoas.'},
    {'id': 'ilha', 'tag': '#IlhaSlowMo', 'title': 'Transição da Ilha', 'ico': '🏖️',
     'format': 'Slow-motion / transição', 'inspiration': 'Before-and-after transition', 'mode': 'solo_group', 'place': 'praia',
     'prompt': 'Descreve uma transição antes/depois na Praia da Ilha. Fica no passeio e não te aproximes da água.'},
    {'id': 'fitcheck', 'tag': '#KiandaFitCheck', 'title': 'Look sem comprar', 'ico': '🧢',
     'format': 'Fit check / OOTD', 'inspiration': 'Outfit transition', 'mode': 'solo_group', 'place': 'shopping',
     'prompt': 'Monta um look com roupa que já tens e descreve a transição no Kianda Mall. Não é preciso comprar nada.'},
    {'id': 'study', 'tag': '#EstudaComigoAO', 'title': 'Estuda comigo', 'ico': '📚',
     'format': 'Study with me', 'inspiration': 'Study vlog', 'mode': 'solo_group', 'place': 'escola',
     'prompt': 'Partilha um mini-plano de estudo em três passos na Escola & Universidade.'},
    {'id': 'skills', 'tag': '#SkillsNoEstadio', 'title': 'Skill seguro', 'ico': '⚽',
     'format': 'Desafio de habilidade', 'inspiration': 'Football skills challenge', 'mode': 'group', 'place': 'ginasio',
     'group': {'min': 1, 'max': 3},
     'prompt': 'Com 1–3 kambas no Ginásio & Estádio, inventem uma skill simples com bola. Sem acrobacias ou desafios perigosos.'},
    {'id': 'passa', 'tag': '#PassaAMeta', 'title': 'Passa a meta', 'ico': '📲',
     'format': 'Passa-o-telemóvel / corrente', 'inspiration': 'Pass-the-phone challenge', 'mode': 'group', 'place': 'welcome',
     'group': {'min': 1, 'max': 3},
     'prompt': 'Tu e 1–3 kambas completam: “a meta que passo ao próximo é…”. Uma meta curta por pessoa.'},
    {'id': 'casa', 'tag': '#CantoDaCasa', 'title': 'O meu cantinho', 'ico': '🏠',
     'format': 'Room tour / rotina', 'inspiration': 'Room tour', 'mode': 'solo_group', 'place': 'casa',
     'prompt': 'Descreve o teu canto favorito em casa sem revelar morada, número do prédio ou dados privados.'},
)


def _trend_place_matches(place_id, player, now=None):
    """Confirma no estado multiplayer que o jogador está no local pedido pelo desafio."""
    spec = TREND_PLACES.get(str(place_id or ''))
    if not spec or not isinstance(player, dict):
        return False
    now = time.time() if now is None else float(now)
    if now - float(player.get('t') or 0) > MP_TIMEOUT:
        return False
    room = str(player.get('room') or '')
    if not _mp_is_luanda(room):
        return False
    base = _mp_room_base(room)
    kind = spec.get('kind')
    if kind == 'interior':
        return base == 'iv:' + str(place_id)
    if kind == 'home':
        return bool(re.fullmatch(r'casa#[1-9][0-9]*', base))
    if kind == 'street':
        if base != 'rua':
            return False
        try:
            dist = math.hypot(float(player.get('x') or 0) - float(spec['x']),
                              float(player.get('z') or 0) - float(spec['z']))
        except (KeyError, TypeError, ValueError):
            return False
        return dist <= float(spec.get('radius') or 24)
    return False


def _trend_emote_recent(emote, player, place_id='', now=None):
    if not emote or not isinstance(player, dict):
        return False
    now = time.time() if now is None else float(now)
    seen = player.get('trendEmotes') if isinstance(player.get('trendEmotes'), dict) else {}
    record = seen.get(str(emote))
    if not isinstance(record, dict):
        return False
    try:
        if now - float(record.get('t') or 0) > TREND_EMOTE_WINDOW:
            return False
    except (TypeError, ValueError):
        return False
    current_room = str(player.get('room') or '')
    record_room = str(record.get('room') or '')
    if not current_room or record_room != current_room:
        return False
    spec = TREND_PLACES.get(str(place_id or ''))
    if not spec:
        return True
    if not _mp_is_luanda(record_room):
        return False
    base = _mp_room_base(record_room)
    if spec.get('kind') == 'interior':
        return base == 'iv:' + str(place_id)
    if spec.get('kind') == 'home':
        return bool(re.fullmatch(r'casa#[1-9][0-9]*', base))
    if spec.get('kind') == 'street' and base == 'rua':
        try:
            dist = math.hypot(float(record.get('x') or 0) - float(spec['x']),
                              float(record.get('z') or 0) - float(spec['z']))
        except (KeyError, TypeError, ValueError):
            return False
        return dist <= float(spec.get('radius') or 24)
    return False


def _trend_participant_limits(trend):
    group = trend.get('group')
    if isinstance(group, dict):
        low = int(_num(group.get('min'), 1, 3))
        high = int(_num(group.get('max'), low, 3))
        return low, high
    if trend.get('friend'):
        return 1, 1
    return (0, 3) if trend.get('mode') == 'solo_group' else (0, 0)


SOC_ACOES = ('acenar', 'abracar', 'dancar', 'respeito', 'bebida', 'elogio', 'visita')
KZ_MAX, KZ_DIA = 5_000_000, 20_000_000
IPSALT = os.environ.get('IP_SALT', 'pe3d-kianda-ao')   # sal para não guardar IPs em claro
ADMIN_KEY = os.environ.get('ADMIN_KEY', '')            # chave do painel de auditoria (definir no Northflank)
ADMIN_EMAILS = set(e.strip().lower() for e in os.environ.get('ADMIN_EMAILS', '').split(',') if e.strip())  # estas contas entram sempre como admin
DEV_EMAIL = os.environ.get('DEV_EMAIL', 'dono@proximaencarnacao.ao').strip().lower()   # conta do criador do jogo (sempre admin)
DEV_SENHA = os.environ.get('DEV_SENHA', '')            # senha inicial da conta do criador; vazia = gerada e mostrada 1 vez no registo
DEV_NOME = os.environ.get('DEV_NOME', 'Criador')[:24]
IDENTC = {}   # uid -> (dev, iph) em cache; a gravação na base só acontece quando muda
KZIP = {}     # (uid, fid) -> (dia, total) transferências entre contas no mesmo IP
KZIP_DIA = 2_000_000   # teto diário entre contas que partilham IP
TRF_DIAS = 3   # contas novas só enviam dinheiro após 3 dias reais (anti conta-fantasma)
UAGE = {}    # uid -> ts de criação da conta (cache)
PAT_T = [(1e9, 'Bilionário(a)'), (1e8, 'Milionário(a)'), (2e7, 'Rico(a)'), (3e6, 'Confortável'), (3e5, 'Remediado(a)'), (-1e18, 'Humilde')]


def _pf_extract(sv):
    """resumo público da vida de um jogador, tirado da gravação (nunca mostra valores exatos de dinheiro)"""
    try:
        g = json.loads(sv) if sv else None
    except Exception:
        g = None
    if not isinstance(g, dict):
        return None
    st = g.get('stats') or {}
    ims = [i for i in (g.get('imoveis') or []) if isinstance(i, dict)]
    pat = _num(g.get('dinheiro'), -1e15, 1e15) + _num(g.get('poupanca'), -1e15, 1e15) + sum(_num(i.get('valor'), 0, 1e13) for i in ims)
    casa = g.get('casa') if isinstance(g.get('casa'), dict) else {}
    cid_ = None
    if casa.get('tipo') == 'arrendada':
        cid_ = casa.get('id')
    elif casa.get('tipo') == 'propria':
        try:
            cid_ = ims[int(casa.get('idx') or 0)].get('id')
        except Exception:
            cid_ = None
    em = g.get('emprego') if isinstance(g.get('emprego'), dict) else None
    par = g.get('parceiro') if isinstance(g.get('parceiro'), dict) else None
    vr = g.get('vr') if isinstance(g.get('vr'), dict) else {}
    v3 = g.get('v3') if isinstance(g.get('v3'), dict) else {}
    cidade = g.get('cidade') if isinstance(g.get('cidade'), dict) else {}
    est = g.get('estudo') if isinstance(g.get('estudo'), dict) else None
    sv_ = lambda x, n=40: str(x)[:n] if x is not None else None
    return {
        'vivo': bool(g.get('vivo', True)), 'idade': int(_num(g.get('idade'), 0, 130)), 'genero': sv_(g.get('genero'), 2),
        'prov': sv_(cidade.get('prov')), 'mun': sv_(cidade.get('mun')), 'classe': sv_(g.get('classe'), 12), 'origem': sv_(g.get('origem'), 12),
        'casa': {'tipo': sv_(casa.get('tipo'), 12), 'id': sv_(cid_, 16)}, 'emprego': {'id': sv_(em.get('id'), 20), 'nivel': int(_num(em.get('nivel'), 0, 9))} if em else None,
        'reformado': bool(g.get('reformado')), 'estudo': sv_(est.get('t'), 60) if est else None, 'edu': int(_num(g.get('edu'), 0, 9)),
        'cursos': [sv_(c, 20) for c in (g.get('cursosFeitos') or [])[:8]], 'mestrado': bool(g.get('mestrado')), 'tecnicos': len(g.get('tecnicos') or []),
        'fama': int(_num(st.get('fama'), 0, 100)), 'karma': int(_num(st.get('karma'), 0, 100)), 'aparencia': int(_num(st.get('aparencia'), 0, 100)),
        'negocios': len(g.get('negocios') or []),
        'grupoEmp': sv_((g.get('grupo') or {}).get('nome'), 40) if isinstance(g.get('grupo'), dict) else None, 'imoveis': len(ims),
        'bens': [sv_(b, 16) for b in (g.get('bens') or [])[:40]], 'tel': int(_num(g.get('tel'), 0, 9)),
        'parceiro': {'nome': sv_(par.get('nome'), 30), 'casado': bool(par.get('casado')), 'uid': int(_num(par.get('uid'), 0, 1e12)) or None} if par else None,
        'filhos': len(g.get('filhos') or []), 'conq': len(g.get('conq') or []), 'pat': next(t for v, t in PAT_T if pat >= v),
        'crimes': int(_num(vr.get('crimes'), 0, 1e6)), 'prisoes': int(_num(vr.get('prisoes'), 0, 1e6)), 'presos': int(_num(vr.get('presosFeitos'), 0, 1e6)),
        'diplomas': sum(1 for n in (v3.get('cur') or {}).values() if _num(n, 0, 99) >= 10) if isinstance(v3.get('cur'), dict) else 0,
        'talento': sv_(g.get('talento'), 16), 'avatar': g.get('avatar') if isinstance(g.get('avatar'), dict) and len(json.dumps(g.get('avatar'))) < 3000 else None,
        'roupa': sv_(g.get('roupa'), 20),
    }


def _rep_get(c, uid):
    r = c.execute('SELECT v FROM kv WHERE k=?', (f'rep:{uid}',)).fetchone()
    try:
        d = json.loads(r[0]) if r else {}
    except Exception:
        d = {}
    return d if isinstance(d, dict) else {}

# ----- modo cluster: vários processos/máquinas, cada um dono de algumas cidades paralelas -----
# NODE=i NODES=K  ->  este processo é dono das cidades s com (s-1) % K == i-1 (o nginx encaminha por ?sh=)
NODE = int(os.environ.get('NODE', 1))
NODES = max(1, int(os.environ.get('NODES', 1)))
CLUSTER = NODES > 1
CL = {'t': 0, 'sh': {}, 'online': 0, 'pol': None, 'gt': 0, 'on': set()}
EVCHK = {}


def _owner(s_):
    return ((int(s_) - 1) % NODES) + 1


ALIVE_S = 10           # um nó sem sinal há mais de 10 s é dado como em baixo
GSYS_OUT = deque(maxlen=12)   # avisos globais deste nó (eleições, grupos, anúncios) -> copiados para os outros nós
GSEQ = [0]
GSEEN = {}


def _gsys(txt):
    """aviso de sistema para TODAS as cidades (todos os nós)"""
    _sys(txt)
    if CLUSTER:
        GSEQ[0] += 1
        GSYS_OUT.append((GSEQ[0], time.time(), txt))


def _cluster(now):
    """(compatibilidade) a sincronização corre agora em _cluster_loop, num fio separado"""
    return


def _cluster_sync():
    """de 2 em 2 s: publica as contagens deste nó, lê as dos outros, eventos entre nós, avisos globais, versão dos anúncios"""
    now = time.time()
    with MP_LOCK:
        mine = {}
        for o in PLAYERS.values():
            mine[o.get('sh', 1)] = mine.get(o.get('sh', 1), 0) + 1
        local = set(PLAYERS.keys())
        me_row = json.dumps({'t': now, 'sh': mine, 'u': list(local), 'g': list(GSYS_OUT)})
        pol_row = json.dumps({'ronda': POL['ronda'], 'fim': POL['fim'], 'n': len(POL['cands'])}) if NODE == 1 else None
    evs, gtags = {}, None
    with db() as c:
        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'node:{NODE}', me_row))
        if pol_row:
            c.execute("INSERT OR REPLACE INTO kv VALUES('pol', ?)", (pol_row,))
        rows = c.execute("SELECT k, v FROM kv WHERE k LIKE 'node:%' OR k IN ('pol', 'gov')").fetchall()
        mx = c.execute('SELECT MAX(id) FROM ads').fetchone()[0] or 0
        # eventos deixados por outros nós para jogadores que estão aqui (1 consulta por nó, não por jogador)
        if CL.get('evid') is None:
            CL['evid'] = c.execute('SELECT MAX(id) FROM evq').fetchone()[0] or 0
        rs = c.execute('SELECT id, uid, e FROM evq WHERE id>? ORDER BY id LIMIT 2000', (CL['evid'],)).fetchall()
        apagar = []
        for r in rs:
            CL['evid'] = max(CL['evid'], r[0])
            if r[1] in local:
                evs.setdefault(r[1], []).append(json.loads(r[2]))
                apagar.append(r[0])
        for i in range(0, len(apagar), 500):
            part = apagar[i:i + 500]
            c.execute(f"DELETE FROM evq WHERE id IN ({','.join('?' * len(part))})", part)
        if now - CL['gt'] > 30 and local:   # grupos podem mudar noutro nó: recarrega as etiquetas de uma vez
            CL['gt'] = now
            ids = list(local)[:3000]
            gtags = {u: None for u in ids}
            for i in range(0, len(ids), 500):
                part = ids[i:i + 500]
                for r in c.execute(f"SELECT m.uid, g.tag, g.id, g.tipo FROM membros m JOIN grupos g ON g.id=m.gid WHERE m.uid IN ({','.join('?' * len(part))})", part).fetchall():
                    gtags[r[0]] = (r[1], r[2], r[3])
        if NODE == 1 and now - CL.get('limpo', 0) > 600:   # limpeza periódica (só o nó 1)
            CL['limpo'] = now
            c.execute('DELETE FROM evq WHERE t<?', (now - 900,))
            c.execute('DELETE FROM sessions WHERE criado<?', (now - 60 * 86400,))
            c.execute("DELETE FROM kv WHERE k LIKE 'node:%' AND k NOT IN (" + ','.join(f"'node:{i}'" for i in range(1, NODES + 1)) + ")")
    tot, sh, on, alive, gnew, pol, gov = 0, {}, set(), {NODE}, [], None, None
    for k, v in rows:
        v = json.loads(v)
        if k.startswith('node:'):
            if k == f'node:{NODE}' or now - v.get('t', 0) > ALIVE_S:
                continue
            try:
                alive.add(int(k[5:]))
            except ValueError:
                pass
            for a, b in v.get('sh', {}).items():
                sh[int(a)] = sh.get(int(a), 0) + b
                tot += b
            on.update(v.get('u', []))
            last = GSEEN.get(k)
            for seq, t, txt in v.get('g', []):
                if last is not None and seq > last and now - t < 60:
                    gnew.append(txt)
                GSEEN[k] = max(GSEEN.get(k) or 0, seq)
            if last is None:
                GSEEN[k] = max([g[0] for g in v.get('g', [])] or [0])
        elif k == 'pol' and NODE != 1:
            pol = v
        elif k == 'gov' and NODE != 1:
            gov = v
    with MP_LOCK:
        for a, b in mine.items():
            sh[a] = sh.get(a, 0) + b
        CL.update({'sh': sh, 'online': tot + len(PLAYERS), 'on': on, 'alive': alive, 't': now})
        if pol:
            CL['pol'] = pol
        if gov is not None:
            GOV[0] = gov
        if mx > ADS_V[0]:
            ADS_V[0] = mx
        for txt in gnew:
            _sys(txt)
        for uid, lst in evs.items():
            q = EVQ.setdefault(uid, [])
            q.extend(lst)
            del q[:-20]
        if gtags is not None:
            GTAG.update(gtags)


def _cluster_loop():
    while True:
        time.sleep(2)
        try:
            _cluster_sync()
        except Exception as e:
            print(f'[nó {NODE}] sincronização do cluster falhou: {e!r}', flush=True)
            time.sleep(3)


def _expire(now):
    if now - LASTEXP[0] < 1:
        return
    LASTEXP[0] = now
    if now - CL.get('cx', 0) > 120:   # caches por jogador: sem crescer para sempre com milhares de contas
        CL['cx'] = now
        for t in [t for t, h in TOKC.items() if now - h[2] > 120]:
            TOKC.pop(t, None)
        for d_ in (NICKC, KZH, LASTMSG, LASTCRIME, LASTAD, LASTDED, STRIKES, EVCHK):
            if len(d_) > 4 * max(100, len(PLAYERS)):
                for u in [u for u in list(d_) if u not in PLAYERS][:len(d_) // 2]:
                    d_.pop(u, None)
        for u in [u for u, c_ in CRIM.items() if u not in PLAYERS and c_.get('wl', 0) == 0 and c_.get('cad', 0) < now]:
            CRIM.pop(u, None)
        if len(GTAG) > 4 * max(100, len(PLAYERS)):
            GTAG.clear()
    for uid in [u for u, p in PLAYERS.items() if now - p['t'] > MP_TIMEOUT]:
        p = PLAYERS.pop(uid)
        _sys(f"{p['nick']} saiu da cidade", p.get('sh'))


PS_MARCA = '\x00PS'
PS_MARCA_J = '"players":' + json.dumps(PS_MARCA)
_CJ = (',', ':')


def _cartao(o):
    """o que os outros recebem deste jogador, em JSON pronto (sem campos vazios). Feito 1 vez por atualização
    dele, em vez de 1 vez por cada jogador que o vê (até 24x por pedido)."""
    q = {k: o.get(k) for k in ('id', 'nick', 'x', 'z', 'yaw', 'mv', 'cv')}
    for k in ('em', 'mu', 'vh', 'wl', 'pol', 'gt', 'cad', 'job', 'adm'):
        v = o.get(k)
        if v:
            q[k] = v
    j = json.dumps(q, ensure_ascii=False, separators=_CJ)
    o['_pj'] = j
    cfg = o.get('cfg')
    if cfg is not None:
        if o.get('_cfgv') != o.get('cv'):
            o['_cfgj'] = json.dumps(cfg, ensure_ascii=False, separators=_CJ); o['_cfgv'] = o.get('cv')
        o['_pjc'] = j[:-1] + ',"cfg":' + o['_cfgj'] + '}'
    else:
        o['_pjc'] = j


def _agg(now):
    if now - AGG['t'] < 1:
        return AGG
    chs, sh, pol = {}, {}, 0
    for o in PLAYERS.values():
        if o.get('ch'):
            chs[o['ch']] = chs.get(o['ch'], 0) + 1
        sh[o.get('sh', 1)] = sh.get(o.get('sh', 1), 0) + 1
        pol += 1 if o.get('pol') else 0
    AGG.update({'t': now, 'chs': chs, 'pol': pol, 'sh': sh})
    return AGG


def _shard(want=None):
    cnt = dict(_agg(time.time())['sh'])
    if CLUSTER:
        for a, b in CL['sh'].items():
            if _owner(a) != NODE:
                cnt[a] = b
    i = 0
    vivos = CL.get('alive') if CLUSTER else None   # nós com sinal nos últimos 10 s
    if want and 1 <= want <= 99 and cnt.get(want, 0) < SHARD_CAP and (not vivos or _owner(want) in vivos):
        i = want
    elif CLUSTER and want and 1 <= want <= 99 and _owner(want) == NODE:
        i = want                      # chegou a este nó: fica numa das cidades dele (sem ping-pong entre nós)
        while cnt.get(i, 0) >= SHARD_CAP:
            i += NODES
    else:
        i = 1
        while cnt.get(i, 0) >= SHARD_CAP or (vivos and _owner(i) not in vivos and i < 99):
            i += 1
    if not CLUSTER or _owner(i) == NODE:
        AGG['sh'][i] = AGG['sh'].get(i, 0) + 1   # conta já, para picos de entradas não encherem demais
    return i


def _batota(uid, nick, kz, now):
    """anti-batota básico: dinheiro absurdo ou saltos impossíveis marcam a conta"""
    kz = _num(kz, -1e15, 1e15)
    prev = KZH.get(uid)
    KZH[uid] = (now, kz)
    if ADMC.get(uid):   # a conta do Criador pode ter dinheiro infinito
        return kz
    if uid in SUS:
        return kz
    if kz > 5e11:
        SUS[uid] = 'dinheiro impossível'
    elif prev and kz - prev[1] > 2e9 and now - prev[0] < 20:
        SUS[uid] = f'salto de {kz - prev[1]:,.0f} Kz em {now - prev[0]:.0f}s'
    if uid in SUS:
        try:
            with open(os.path.join(DATA, 'batota.log'), 'a', encoding='utf-8') as f:
                f.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")}\t{uid}\t{nick}\t{SUS[uid]}\n')
        except Exception:
            pass
    return kz


def _aud(u, txt):
    """registo de auditoria das ações de administração (admin.log)"""
    try:
        with open(os.path.join(DATA, 'admin.log'), 'a', encoding='utf-8') as f:
            f.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")}\t{u["id"]}\t{u["nome"]}\t{txt}\n')
    except Exception:
        pass


def _iph(h):
    """hash do IP (X-Forwarded-For atrás de proxy) — privacidade: nunca guardamos o IP em claro"""
    ip = (h.headers.get('X-Forwarded-For') or '').split(',')[0].strip() or (h.client_address[0] if h.client_address else '?')
    return hashlib.sha256((ip + IPSALT).encode()).hexdigest()[:16]


def _stat(k, n=1, c=None):
    """métricas diárias do jogo (kv stats:AAAA-MM-DD = JSON) — alimenta o separador 📈 do admin.
    Passa o cursor aberto (c) quando já estás dentro de um `with db()` para não abrir outra ligação."""
    try:
        if c is None:
            with db() as c2:
                _stat(k, n, c2)
            return
        key = 'stats:' + time.strftime('%Y-%m-%d')
        r = c.execute('SELECT v FROM kv WHERE k=?', (key,)).fetchone()
        try:
            st = json.loads(r[0]) if r else {}
        except Exception:
            st = {}
        st[k] = int(st.get(k, 0)) + n
        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (key, json.dumps(st, separators=(',', ':'))))
    except Exception:
        pass


def _ban_info(c, uid):
    """lê o ban de um jogador: None ou {'motivo':..., 'exp':...} — expira sozinho"""
    r = c.execute('SELECT v FROM kv WHERE k=?', ('ban:' + str(uid),)).fetchone()
    if not r:
        return None
    try:
        b = json.loads(r[0])
    except Exception:
        b = {'ts': float(r[0] or 0), 'motivo': '', 'exp': 0}   # formato antigo: só timestamp
    if b.get('exp') and time.time() > b['exp']:
        c.execute('DELETE FROM kv WHERE k=?', ('ban:' + str(uid),))
        return None
    return b


def _ident_get(c, uid):
    r = c.execute('SELECT v FROM kv WHERE k=?', (f'ident:{uid}',)).fetchone()
    try:
        return json.loads(r[0]) if r else {}
    except Exception:
        return {}


def _ident_note(self, c, uid, dev, now):
    """regista aparelho + hash do IP de uma conta (só grava quando muda)"""
    iph = _iph(self)
    dev = (dev or '')[:32]
    cur = IDENTC.get(uid)
    if cur and cur[0] == dev and cur[1] == iph:
        return
    IDENTC[uid] = (dev, iph)
    try:
        idn = _ident_get(c, uid)
        ips = idn.get('ips') or []
        if iph not in ips:
            ips = (ips + [iph])[-8:]
        if dev and idn.get('dev') != dev:
            idn['devs'] = ((idn.get('devs') or []) + [idn.get('dev')])[-3:] if idn.get('dev') else []
            idn['dev'] = dev
        elif dev:
            idn['dev'] = dev
        idn['ips'] = ips
        idn['t'] = now
        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'ident:{uid}', json.dumps(idn)))
    except Exception:
        pass


def _ident_mem(uid):
    return IDENTC.get(uid, ('', ''))


def _funil_check(uid, fid, v, now):
    """regras anti conta-fantasma para QUALQUER dinheiro entre jogadores. None = pode seguir."""
    if uid in SUS:
        return 'A tua conta está em revisão: transferências bloqueadas.'
    cri = UAGE.get(uid)
    if not cri:
        try:
            with db() as c2:
                r2 = c2.execute('SELECT criado FROM users WHERE id=?', (uid,)).fetchone()
            cri = float(r2[0]) if r2 else now
            if now - cri >= TRF_DIAS * 86400:
                UAGE[uid] = cri   # cache só das contas já livres (a idade da conta só cresce)
        except Exception:
            cri = now
    if now - cri < TRF_DIAS * 86400:
        falta = TRF_DIAS - int((now - cri) // 86400)
        return f'⏳ Contas novas só movimentam dinheiro entre jogadores após {TRF_DIAS} dias de vida (falta {falta} dia{"s" if falta > 1 else ""}).'
    devA, ipA = _ident_mem(uid); devB, ipB = _ident_mem(fid)
    if not ipB:
        try:
            with db() as c2:
                idb = _ident_get(c2, fid)
            ipB = (idb.get('ips') or [''])[-1]; devB = devB or idb.get('dev', '')
        except Exception:
            pass
    if devA and devB and devA == devB:
        return 'Não podes movimentar dinheiro entre contas do mesmo aparelho.'
    if ipA and ipB and ipA == ipB:
        dia = time.strftime('%Y-%m-%d')
        par = KZIP.get((uid, fid))
        totp = par[1] if par and par[0] == dia else 0
        if totp + v > KZIP_DIA:
            SUS[uid] = 'funil de Kz entre contas no mesmo IP'
            return f'Contas na mesma rede podem trocar no máximo {KZIP_DIA:,} Kz/dia.'.replace(',', ' ')
    return None


def _funil_book(uid, fid, v):
    """regista o valor no teto diário por IP — só quando o dinheiro muda mesmo de mãos"""
    _, ipA = _ident_mem(uid); _, ipB = _ident_mem(fid)
    if ipA and ipB and ipA == ipB:
        dia = time.strftime('%Y-%m-%d')
        par = KZIP.get((uid, fid))
        KZIP[(uid, fid)] = (dia, (par[1] if par and par[0] == dia else 0) + v)


def db():
    return pedb.connect(DB_PATH)


def _home_json(raw):
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw:
        try:
            value = json.loads(raw)
            return value if isinstance(value, dict) else None
        except Exception:
            return None
    return None


def _home_clone(value):
    try:
        return json.loads(json.dumps(value, ensure_ascii=False))
    except Exception:
        return None


def _home_items(raw):
    if not isinstance(raw, list):
        return []
    out, seen = [], set()
    for item in raw:
        if isinstance(item, str) and item in HOME_FURNITURE and item not in seen:
            seen.add(item)
            out.append(item)
    return out


def _home_active(save):
    if not isinstance(save, dict):
        return None, None
    casa = save.get('casa') or {}
    if not isinstance(casa, dict):
        return None, None
    tipo = str(casa.get('tipo') or '')
    if tipo == 'arrendada':
        home_id = str(casa.get('id') or '')
        if home_id not in HOME_HOUSE_TIERS:
            return None, None
        return home_id, f'arrendada:{home_id}'
    if tipo == 'propria':
        imoveis = save.get('imoveis') if isinstance(save.get('imoveis'), list) else []
        try:
            idx = int(casa.get('idx'))
        except (TypeError, ValueError):
            return None, None
        if idx < 0 or idx >= len(imoveis) or not isinstance(imoveis[idx], dict):
            return None, None
        home_id = str(imoveis[idx].get('id') or '')
        if home_id not in HOME_HOUSE_TIERS:
            return None, None
        return home_id, f'propria:{idx}:{home_id}'
    return None, None


def _home_security(save):
    v6 = save.get('v6') if isinstance(save, dict) else None
    casa = v6.get('casa') if isinstance(v6, dict) and isinstance(v6.get('casa'), dict) else {}
    points = (25 if _num(casa.get('fechadura'), 0, 1) > 0 else 0)
    points += (35 if _num(casa.get('alarme'), 0, 1) > 0 else 0)
    points += (20 if _num(casa.get('cctv'), 0, 1) > 0 else 0)
    return max(0, min(80, points))


def _home_rev(save):
    if not isinstance(save, dict):
        return 0
    return int(_num(save.get('mpHomeRev'), 0, 1_000_000_000))


def _home_signature(save):
    if not isinstance(save, dict):
        save = {}
    v6 = save.get('v6') if isinstance(save.get('v6'), dict) else {}
    v6home = v6.get('casa') if isinstance(v6.get('casa'), dict) else {}
    doc = {
        'identity': _home_active(save)[1],
        'casa': save.get('casa') if isinstance(save.get('casa'), dict) else {},
        'imoveis': save.get('imoveis') if isinstance(save.get('imoveis'), list) else [],
        'moveis': _home_items(save.get('moveis')),
        'stash': _home_items(save.get('moveisRoubo')),
        'v6casa': v6home,
    }
    raw = json.dumps(doc, ensure_ascii=False, sort_keys=True, separators=(',', ':'), default=str)
    return hashlib.sha256(raw.encode('utf-8')).hexdigest()


def _home_read_user(c, uid):
    row = c.execute('SELECT id, nome, save FROM users WHERE id=?', (int(uid),)).fetchone()
    if not row:
        return None
    return {'id': row['id'], 'nome': row['nome'], 'raw': row['save'], 'save': _home_json(row['save'])}


def _home_door_key(uid):
    return HOME_DOOR_PREFIX + str(int(uid))


def _home_visit_key(visitor, owner):
    return f'mp:home:visit:{int(visitor)}:{int(owner)}'


def _home_read_door(c, uid):
    row = c.execute('SELECT v FROM kv WHERE k=?', (_home_door_key(uid),)).fetchone()
    if not row or not row[0]:
        return None
    try:
        value = json.loads(row[0])
        return value if isinstance(value, dict) else None
    except Exception:
        return None


def _home_door_open(door, save):
    home_id, identity = _home_active(save)
    return bool(door and door.get('open') and home_id and identity and door.get('identity') == identity)


def _home_close_door(c, uid):
    c.execute('DELETE FROM kv WHERE k=?', (_home_door_key(uid),))
    _home_invalidate(uid)


def _home_invalidate(uid):
    try:
        owner = int(uid)
        with HOME_ACCESS_LOCK:
            HOME_ACCESS_CACHE.pop(owner, None)
            for key in [key for key in HOME_VISIT_CACHE if key[1] == owner]:
                HOME_VISIT_CACHE.pop(key, None)
    except Exception:
        pass


def _home_snapshot(c, uid, user=None, cleanup=False):
    user = user or _home_read_user(c, uid)
    save = user.get('save') if user else None
    home_id, identity = _home_active(save)
    door = _home_read_door(c, uid)
    opened = _home_door_open(door, save)
    if cleanup and door and door.get('open') and not opened:
        _home_close_door(c, uid)
    return {
        'owner': int(uid), 'nick': str(user.get('nome') if user else f'Jogador{uid}')[:24],
        'homeId': home_id, 'identity': identity, 'tier': HOME_HOUSE_TIERS.get(home_id, 'bairro'),
        'hasHome': bool(home_id), 'open': opened,
        'moveis': _home_items(save.get('moveis') if isinstance(save, dict) else []),
        'stash': _home_items(save.get('moveisRoubo') if isinstance(save, dict) else []),
        'security': _home_security(save), 'rev': _home_rev(save),
    }


def _home_access_open(uid, now=None):
    now = time.time() if now is None else now
    uid = int(uid)
    with HOME_ACCESS_LOCK:
        cached = HOME_ACCESS_CACHE.get(uid)
        if cached and now - cached[0] < 0.8:
            return bool(cached[1])
    opened = False
    try:
        with db() as c:
            user = _home_read_user(c, uid)
            opened = bool(user and _home_door_open(_home_read_door(c, uid), user.get('save')))
    except Exception:
        opened = False  # falha fechada: sem confirmar a porta, não há entrada
    with HOME_ACCESS_LOCK:
        HOME_ACCESS_CACHE[uid] = (now, opened)
    return opened


def _home_visit_valid(visitor, owner, ticket, now=None):
    """Valida um passe de visita contra a porta aberta e a identidade actual da casa."""
    now = time.time() if now is None else now
    visitor, owner, ticket = int(visitor), int(owner), str(ticket or '')[:128]
    if not ticket or visitor == owner:
        return False
    cache_key = (visitor, owner, ticket)
    with HOME_ACCESS_LOCK:
        cached = HOME_VISIT_CACHE.get(cache_key)
        if cached and now - cached[0] < 0.8:
            return bool(cached[1])
    valid = False
    try:
        with db() as c:
            user = _home_read_user(c, owner)
            door = _home_read_door(c, owner)
            row = c.execute('SELECT v FROM kv WHERE k=?', (_home_visit_key(visitor, owner),)).fetchone()
            try:
                visit = json.loads(row[0]) if row and row[0] else {}
            except Exception:
                visit = {}
            save = user.get('save') if user else None
            _, identity = _home_active(save)
            valid = bool(
                user and _home_door_open(door, save) and identity
                and visit.get('ticket') == ticket
                and float(visit.get('exp') or 0) > now
                and visit.get('identity') == identity
                and visit.get('doorToken') == door.get('token')
            )
    except Exception:
        valid = False  # falha fechada: não confirmar um passe sem ler a BD
    with HOME_ACCESS_LOCK:
        if len(HOME_VISIT_CACHE) >= 20_000:
            for key, value in list(HOME_VISIT_CACHE.items()):
                if now - value[0] >= 1.6:
                    HOME_VISIT_CACHE.pop(key, None)
            if len(HOME_VISIT_CACHE) >= 20_000:
                oldest = min(HOME_VISIT_CACHE, key=lambda key: HOME_VISIT_CACHE[key][0])
                HOME_VISIT_CACHE.pop(oldest, None)
        HOME_VISIT_CACHE[cache_key] = (now, valid)
    return valid


def _home_copy_critical(dst, src):
    for key in ('casa', 'imoveis', 'moveis', 'moveisRoubo'):
        if isinstance(src, dict) and key in src:
            dst[key] = _home_clone(src[key])
        else:
            dst.pop(key, None)
    src_v6 = src.get('v6') if isinstance(src, dict) and isinstance(src.get('v6'), dict) else {}
    dst_v6 = dst.get('v6') if isinstance(dst.get('v6'), dict) else {}
    dst_v6 = dict(dst_v6)
    if 'casa' in src_v6:
        dst_v6['casa'] = _home_clone(src_v6['casa'])
    else:
        dst_v6.pop('casa', None)
    if dst_v6 or isinstance(dst.get('v6'), dict):
        dst['v6'] = dst_v6
    else:
        dst.pop('v6', None)


def _home_save_merge(c, uid, incoming):
    user = _home_read_user(c, uid)
    if not user:
        raise RuntimeError('Conta inexistente.')
    current = user.get('save')
    if incoming is None:
        if _home_active(current)[1]:
            _home_close_door(c, uid)
        c.execute('UPDATE users SET save=NULL WHERE id=?', (int(uid),))
        _home_invalidate(uid)
        return None
    if not isinstance(incoming, dict):
        raise ValueError('Save inválido.')
    saved = _home_clone(incoming)
    if not isinstance(saved, dict):
        raise ValueError('Save inválido.')
    current_rev = _home_rev(current)
    client_rev = _home_rev(saved)
    if client_rev != current_rev:
        # /api/save é um save completo. Se a versão da mobília não coincide, só os
        # campos residenciais são reidratados do servidor; o resto do progresso pode gravar.
        _home_copy_critical(saved, current)
        saved['mpHomeRev'] = current_rev
    else:
        old_identity = _home_active(current)[1]
        new_identity = _home_active(saved)[1]
        if old_identity != new_identity:
            _home_close_door(c, uid)
        saved['moveis'] = _home_items(saved.get('moveis'))
        saved['moveisRoubo'] = _home_items(saved.get('moveisRoubo'))
        next_rev = current_rev + (1 if _home_signature(saved) != _home_signature(current) else 0)
        saved['mpHomeRev'] = next_rev
    saved['moveis'] = _home_items(saved.get('moveis'))
    saved['moveisRoubo'] = _home_items(saved.get('moveisRoubo'))
    if not isinstance(saved.get('mpHomeRev'), int):
        saved['mpHomeRev'] = _home_rev(saved)
    c.execute('UPDATE users SET save=? WHERE id=?', (json.dumps(saved, ensure_ascii=False, separators=(',', ':')), int(uid)))
    _home_invalidate(uid)
    return saved


def _home_pending(c):
    out = []
    rows = c.execute("SELECT k, v FROM kv WHERE k LIKE 'mp:home:transfer:%'").fetchall()
    for row in rows:
        try:
            rec = json.loads(row[1])
            if isinstance(rec, dict) and rec.get('state') == 'pending':
                out.append((str(row[0]), rec))
        except Exception:
            continue
    return out


def _home_finish_transfer(c, key, rec):
    owner, thief = int(rec.get('owner') or 0), int(rec.get('thief') or 0)
    item = str(rec.get('item') or '')
    if not owner or not thief or owner == thief or item not in HOME_FURNITURE:
        c.execute('DELETE FROM kv WHERE k=?', (key,))
        return None
    owner_user, thief_user = _home_read_user(c, owner), _home_read_user(c, thief)
    if not owner_user or not thief_user or not isinstance(owner_user.get('save'), dict) or not isinstance(thief_user.get('save'), dict):
        raise RuntimeError('Não foi possível recuperar o save de uma transferência pendente.')
    owner_save, thief_save = owner_user['save'], thief_user['save']
    owner_items = _home_items(owner_save.get('moveis'))
    if item in owner_items:
        owner_items = [x for x in owner_items if x != item]
        owner_save['moveis'] = owner_items
        owner_save['moveisRoubo'] = _home_items(owner_save.get('moveisRoubo'))
        owner_save['mpHomeRev'] = _home_rev(owner_save) + 1
        c.execute('UPDATE users SET save=? WHERE id=?', (json.dumps(owner_save, ensure_ascii=False, separators=(',', ':')), owner))
    thief_items = _home_items(thief_save.get('moveis'))
    thief_stash = _home_items(thief_save.get('moveisRoubo'))
    if item not in thief_items and item not in thief_stash:
        if _home_active(thief_save)[0]:
            thief_items.append(item)
        else:
            thief_stash.append(item)
        thief_save['moveis'] = thief_items
        thief_save['moveisRoubo'] = thief_stash
        thief_save['mpHomeRev'] = _home_rev(thief_save) + 1
        c.execute('UPDATE users SET save=? WHERE id=?', (json.dumps(thief_save, ensure_ascii=False, separators=(',', ':')), thief))
    c.execute('DELETE FROM kv WHERE k=?', (key,))
    _home_invalidate(owner); _home_invalidate(thief)
    return {'owner': owner, 'thief': thief, 'item': item,
            'ownerRev': _home_rev(owner_save), 'thiefRev': _home_rev(thief_save)}


def _home_run_locked(uids, action):
    """Run a home/save mutation after replaying any journal touching these accounts."""
    lock_ids = {int(x) for x in uids if str(x).isdigit()}
    for _ in range(8):
        expand = set()
        with db() as c:
            pending = _home_pending(c)
            for _, rec in pending:
                participants = {int(rec.get('owner') or 0), int(rec.get('thief') or 0)}
                if participants & lock_ids:
                    lock_ids.update(x for x in participants if x)
            with pedb.home_lock(c, lock_ids):
                pending = _home_pending(c)
                relevant = []
                for key, rec in pending:
                    participants = {int(rec.get('owner') or 0), int(rec.get('thief') or 0)}
                    if participants & lock_ids:
                        missing = {x for x in participants if x and x not in lock_ids}
                        if missing:
                            expand.update(missing)
                        else:
                            relevant.append((key, rec))
                if not expand:
                    for key, rec in relevant:
                        _home_finish_transfer(c, key, rec)
                    return action(c)
        lock_ids.update(expand)
    raise RuntimeError('Não foi possível bloquear a transferência da mobília. Tenta outra vez.')


def _home_snapshot_for_save(save, uid, nick=''):
    save = save if isinstance(save, dict) else {}
    home_id, identity = _home_active(save)
    v6 = save.get('v6') if isinstance(save.get('v6'), dict) else {}
    return {'owner': int(uid), 'nick': str(nick or f'Jogador{uid}')[:24], 'homeId': home_id,
            'identity': identity, 'tier': HOME_HOUSE_TIERS.get(home_id, 'bairro'), 'hasHome': bool(home_id),
            'moveis': _home_items(save.get('moveis')), 'stash': _home_items(save.get('moveisRoubo')),
            'casa': _home_clone(save.get('casa')), 'imoveis': _home_clone(save.get('imoveis') if isinstance(save.get('imoveis'), list) else []),
            'v6Casa': _home_clone(v6.get('casa') if isinstance(v6.get('casa'), dict) else {}),
            'security': _home_security(save), 'rev': _home_rev(save)}


# ---------- arranque resiliente ----------
# Se a base de dados (PostgreSQL) ainda não estiver pronta no deploy — ou cair
# a meio — o processo NÃO morre: fica a servir /api/ping e responde 503 JSON
# nas outras rotas até a BD voltar (assim o router nunca vê 502 por backend morto).
DB_OK = False
LAST_DB_ERR = ''   # último erro da BD — exposto em /api/ping para diagnosticar sem abrir logs


def _db_boot_init():
    """cria o esquema e lê o estado inicial; devolve True se correu bem"""
    pedb.init_schema(DB_PATH)
    with db() as c:
        _g = c.execute("SELECT v FROM kv WHERE k='gov'").fetchone()
        if _g:
            try:
                GOV[0] = json.loads(_g[0])
            except Exception:
                GOV[0] = None
    return True


def _db_watchdog():
    """vigia eterno da BD: no arranque liga com espera progressiva; depois faz
    SELECT 1 periódico — se a BD cair, o jogo passa a 503 controlado e volta sozinho"""
    global DB_OK, LAST_DB_ERR
    espera = 2
    while True:
        try:
            if not DB_OK:
                _db_boot_init()
                DB_OK = True
                LAST_DB_ERR = ''
                espera = 2
                print('[bd] base de dados ligada — jogo online')
            else:
                with db() as c:
                    c.execute('SELECT 1').fetchone()
                time.sleep(15)
        except Exception as e:
            if DB_OK:
                print(f'[bd] ligação perdida ({type(e).__name__}: {e}) — modo degradado até voltar')
            DB_OK = False
            LAST_DB_ERR = f'{type(e).__name__}: {str(e)[:300]}'
            print(f'[bd] nova tentativa em {espera}s')
            time.sleep(espera)
            espera = min(30, espera * 2)


try:   # 1 tentativa direta; se falhar, o vigilante (fundo) trata — as portas abrem já
    _db_boot_init()
    DB_OK = True
except Exception as e:
    LAST_DB_ERR = f'{type(e).__name__}: {str(e)[:300]}'
    print(f'[bd] BD não respondeu no arranque: {LAST_DB_ERR}')
if not DB_OK:
    print('[bd] AVISO: a arrancar em modo degradado — /api/ping responde, o resto espera pela BD')
threading.Thread(target=_db_watchdog, daemon=True).start()


def _ev(uid, e):
    if CLUSTER and uid not in PLAYERS:   # o jogador está noutro nó: deixa o evento na base de dados
        try:
            with db() as c:
                c.execute('INSERT INTO evq(uid, e, t) VALUES(?,?,?)', (uid, json.dumps(e), time.time()))
        except Exception:
            pass
        return
    q = EVQ.setdefault(uid, [])
    q.append(e)
    del q[:-20]


def _d2(a, b):
    return (a['x'] - b['x']) ** 2 + (a['z'] - b['z']) ** 2


def _crim(uid, now):
    cr = CRIM.setdefault(uid, {'wl': 0, 'wlT': now, 'cad': 0})
    if cr['wl'] > 0 and now - cr['wlT'] > WL_DECAI:
        cr['wl'] -= 1
        cr['wlT'] = now
    return cr


def _gtag(c, uid):
    if uid not in GTAG:
        r = c.execute('SELECT g.tag, g.id, g.tipo FROM membros m JOIN grupos g ON g.id=m.gid WHERE m.uid=?', (uid,)).fetchone()
        GTAG[uid] = (r[0], r[1], r[2]) if r else None
    return GTAG[uid]


def _nome(c, uid):
    if uid in NICKC:
        return NICKC[uid][1]
    r = c.execute('SELECT nome FROM users WHERE id=?', (uid,)).fetchone()
    return (r[0] if r else f'Jogador{uid}')[:24]


def _pol_tick(now):
    if not POL['fim']:
        POL['fim'] = now + RONDA_S
        return
    if now < POL['fim']:
        return
    cs = sorted(POL['cands'].values(), key=lambda x: (-x['votos'], x['t']))
    if cs and cs[0]['votos'] > 0:
        w = cs[0]
        GOV[0] = {'uid': w['uid'], 'nick': w['nick'], 'partido': w['partido'], 'promessa': w['promessa'], 'orc': w['orc'],
                  'iva': w['iva'], 'votos': w['votos'], 'ronda': POL['ronda'], 'desde': now}
        with db() as c:
            c.execute("INSERT OR REPLACE INTO kv VALUES('gov', ?)", (json.dumps(GOV[0]),))
        _gsys(f"🗳 {w['nick']} ({w['partido']}) venceu a eleição e é o(a) novo(a) Governador(a) de Luanda com {w['votos']} voto(s)!")
        _ev(w['uid'], {'t': 'eleito', 'v': w['votos']})
    elif cs:
        _gsys('🗳 Eleição sem votos: o governo atual mantém-se.')
    POL.update({'ronda': POL['ronda'] + 1, 'fim': now + RONDA_S, 'cands': {}, 'votou': set()})


ADS_CACHE = [0, None, 0]


def ads_ativos(now=None):
    now = now or time.time()
    if ADS_CACHE[1] is not None and now - ADS_CACHE[0] < 5 and ADS_CACHE[2] == ADS_V[0]:
        return ADS_CACHE[1]   # milhares de jogadores pedem ao mesmo tempo quando sai um anúncio novo
    with db() as c:
        rs = c.execute('SELECT * FROM ads WHERE exp>? ORDER BY id DESC LIMIT 60', (now,)).fetchall()
    out = []
    for r in rs:
        a = json.loads(r['data'])
        a.update({'id': r['id'], 'nick': r['nick'], 'exp': r['exp'], 'criado': r['criado']})
        out.append(a)
    ADS_CACHE[:] = [now, out, ADS_V[0]]
    return out


def hash_pw(senha, salt):
    return hashlib.pbkdf2_hmac('sha256', senha.encode(), bytes.fromhex(salt), 150_000).hex()


def public(u):
    try:
        adm = bool(u['adm'])
    except Exception:
        adm = False
    return {'id': u['id'], 'nome': u['nome'], 'email': u['email'], 'adulto': bool(u['adulto']),
            'adm': adm, 'avatar': json.loads(u['avatar'] or '{}')}


GZ = {}   # cache de ficheiros comprimidos: caminho -> (mtime, bytes)
GZ_EXT = ('.js', '.html', '.css', '.json', '.svg', '.txt')


# ---------- anti-robô: captcha matemático (verificado no servidor) + limite de tentativas ----------
# A pergunta é gerada no servidor e a resposta fica na BD partilhada (kv) durante 10 min —
# assim funciona com vários processos/nós e o cliente nunca vê a resposta.
_RL = {}            # 'rota|ip' -> [timestamps]  (limite por processo; janelas curtas)
_LOGIN_FAILS = {}   # ip -> nº de falhas seguidas (a partir de 3, o login exige captcha)


def _rl_ok(rota, ip, maxn, win):
    now = time.time()
    k = rota + '|' + ip
    lst = [t for t in _RL.get(k, []) if now - t < win]
    if len(lst) >= maxn:
        _RL[k] = lst
        return False
    lst.append(now)
    _RL[k] = lst
    return True


RESET_TOKEN_TTL = 30 * 60
RESET_KV_PREFIX = 'password-reset:'
RESET_GENERIC_MESSAGE = 'Se existir uma conta com este e-mail, receberás um link de recuperação. Verifica também a pasta de spam; o link expira em 30 minutos.'
DEFAULT_PUBLIC_BASE_URL = 'https://web--pe-game--f5dq7fptkmfj.code.run'


def _smtp_settings():
    """Configuração SMTP opcional; credenciais vêm apenas do ambiente do serviço."""
    host = os.environ.get('SMTP_HOST', '').strip()
    sender = os.environ.get('SMTP_FROM', '').strip()
    user = (os.environ.get('SMTP_USER') or os.environ.get('SMTP_USERNAME') or '').strip()
    password = os.environ.get('SMTP_PASSWORD') or os.environ.get('SMTP_PASS') or ''
    try:
        port = int(os.environ.get('SMTP_PORT', '587'))
        timeout = max(3.0, min(30.0, float(os.environ.get('SMTP_TIMEOUT', '12'))))
    except (TypeError, ValueError):
        return None
    if not (1 <= port <= 65535) or not host or not sender:
        return None
    if bool(user) != bool(password):
        return None
    if any('\r' in value or '\n' in value for value in (host, sender, user, password)):
        return None
    ssl_raw = os.environ.get('SMTP_USE_SSL')
    use_ssl = (port == 465) if ssl_raw is None else ssl_raw.strip().lower() in ('1', 'true', 'yes', 'on')
    base_url = (os.environ.get('PUBLIC_BASE_URL') or os.environ.get('APP_PUBLIC_URL') or DEFAULT_PUBLIC_BASE_URL).strip().rstrip('/')
    try:
        parsed = urlsplit(base_url)
        valid_base = (parsed.scheme.lower() == 'https' and bool(parsed.netloc)
                      and not parsed.username and not parsed.password
                      and not parsed.query and not parsed.fragment)
    except Exception:
        valid_base = False
    if not valid_base:
        return None
    return {'host': host, 'port': port, 'user': user, 'password': password,
            'from': sender, 'use_ssl': use_ssl, 'timeout': timeout, 'base_url': base_url}


def _password_reset_email_bodies(reset_url):
    """Texto simples + HTML compatível com clientes de e-mail, sem imagens externas/tracking."""
    safe_url = _html_escape(reset_url, quote=True)
    text = (
        'PRÓXIMA ENCARNAÇÃO — SEGURANÇA DA CONTA\n\n'
        'Recebemos um pedido para redefinir a senha da tua conta.\n\n'
        'Para escolher uma nova senha, abre este link:\n'
        f'{reset_url}\n\n'
        'O link é de utilização única e expira em 30 minutos.\n\n'
        'Se não pediste esta alteração, ignora esta mensagem. A tua senha actual continua válida; '
        'ela só muda depois de escolheres e guardares uma nova senha no site.\n\n'
        'Por segurança, não partilhes este link com ninguém.\n\n'
        'Próxima Encarnação · Luanda, Angola\n'
        'Mensagem automática — não respondas a este e-mail.'
    )
    html_body = f'''<!doctype html>
<html lang="pt-AO">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f1f2f5;font-family:Arial,Helvetica,sans-serif;color:#20212a;">
  <div style="display:none;font-size:1px;color:#f1f2f5;line-height:1px;max-height:0;max-width:0;opacity:0;overflow:hidden;mso-hide:all;">
    O link seguro expira em 30 minutos. Se não pediste, ignora esta mensagem.
  </div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background-color:#f1f2f5;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="600" cellspacing="0" cellpadding="0" border="0" style="width:100%;max-width:600px;background-color:#ffffff;border:1px solid #e5e5e9;border-radius:16px;overflow:hidden;">
        <tr><td style="background-color:#8f1025;padding:25px 28px;border-bottom:4px solid #ffcb00;">
          <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>
            <td width="46" height="46" align="center" valign="middle" style="width:46px;height:46px;background-color:#ffcb00;border-radius:12px;color:#5c0b19;font-size:16px;font-weight:bold;letter-spacing:1px;">PE</td>
            <td style="padding-left:13px;color:#ffffff;font-size:18px;font-weight:bold;letter-spacing:.3px;">PRÓXIMA ENCARNAÇÃO<br><span style="font-size:10px;font-weight:normal;letter-spacing:2px;color:#f5d9df;">SEGURANÇA DA CONTA</span></td>
          </tr></table>
        </td></tr>
        <tr><td style="padding:32px 28px 22px;">
          <p style="margin:0 0 9px;color:#8f1025;font-size:12px;font-weight:bold;letter-spacing:1.5px;text-transform:uppercase;">Pedido de recuperação</p>
          <h1 style="margin:0 0 16px;color:#20212a;font-size:27px;line-height:1.25;">Redefine a tua senha</h1>
          <p style="margin:0 0 18px;color:#4b4c55;font-size:16px;line-height:1.65;">Recebemos um pedido para criar uma nova senha para a tua conta da Próxima Encarnação.</p>
          <p style="margin:0 0 24px;color:#4b4c55;font-size:16px;line-height:1.65;">Clica no botão abaixo para escolher uma nova senha:</p>
          <table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 24px;"><tr><td align="center" bgcolor="#c8102e" style="border-radius:10px;">
            <a href="{safe_url}" target="_blank" style="display:inline-block;padding:15px 25px;border:1px solid #c8102e;border-radius:10px;background-color:#c8102e;color:#ffffff;font-size:16px;font-weight:bold;text-decoration:none;">Criar nova senha</a>
          </td></tr></table>
          <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 21px;background-color:#fff8e5;border:1px solid #f0dfad;border-radius:10px;"><tr><td style="padding:13px 15px;color:#5b4a20;font-size:14px;line-height:1.55;">
            <strong>Link de uso único · válido por 30 minutos.</strong><br>Por segurança, não partilhes este link. A senha actual só muda depois de guardares uma nova no site.
          </td></tr></table>
          <p style="margin:0 0 7px;color:#6a6b73;font-size:13px;line-height:1.6;">Se o botão não funcionar, copia e cola este endereço no navegador:</p>
          <p style="margin:0 0 22px;word-break:break-all;color:#8f1025;font-size:12px;line-height:1.6;"><a href="{safe_url}" style="color:#8f1025;text-decoration:underline;">{safe_url}</a></p>
          <p style="margin:0;color:#4b4c55;font-size:14px;line-height:1.65;">Se não pediste a recuperação, ignora esta mensagem. Não alteraremos a tua senha sem que concluas o processo.</p>
        </td></tr>
        <tr><td style="padding:18px 28px;background-color:#f7f7f9;border-top:1px solid #e9e9ed;color:#777882;font-size:12px;line-height:1.6;">
          <strong style="color:#4b4c55;">Próxima Encarnação</strong> · Luanda, Angola<br>Mensagem automática — não respondas a este e-mail.
        </td></tr>
      </table>
      <p style="margin:15px 0 0;color:#858690;font-size:11px;line-height:1.5;">Se não pediste esta alteração, podes apagar esta mensagem com segurança.</p>
    </td></tr>
  </table>
</body>
</html>'''
    return text, html_body


def _send_password_reset_email(recipient, reset_url, cfg):
    text_body, html_body = _password_reset_email_bodies(reset_url)
    msg = EmailMessage()
    msg['Subject'] = 'Redefine a tua senha — Próxima Encarnação'
    msg['From'] = cfg['from']
    msg['To'] = recipient
    msg['Auto-Submitted'] = 'auto-generated'
    msg['X-Auto-Response-Suppress'] = 'All'
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype='html')
    conn = None
    try:
        if cfg['use_ssl']:
            conn = smtplib.SMTP_SSL(cfg['host'], cfg['port'], timeout=cfg['timeout'], context=ssl.create_default_context())
        else:
            conn = smtplib.SMTP(cfg['host'], cfg['port'], timeout=cfg['timeout'])
            conn.ehlo()
            conn.starttls(context=ssl.create_default_context())
            conn.ehlo()
        if cfg['user']:
            conn.login(cfg['user'], cfg['password'])
        conn.send_message(msg)
    finally:
        if conn is not None:
            try:
                conn.quit()
            except Exception:
                try:
                    conn.close()
                except Exception:
                    pass


def _password_reset_mail_worker(recipient, key, reset_url, cfg):
    try:
        _send_password_reset_email(recipient, reset_url, cfg)
    except Exception as exc:
        # Não manter um token utilizável quando o envio falhou; nunca registar e-mail, URL ou credenciais.
        try:
            with db() as c:
                c.execute('DELETE FROM kv WHERE k=?', (key,))
        except Exception:
            pass
        print(f'[email] envio de recuperação falhou ({type(exc).__name__})', flush=True)


def _cleanup_password_reset_tokens(c, now):
    try:
        rows = c.execute("SELECT k, v FROM kv WHERE k LIKE 'password-reset:%'").fetchall()
    except Exception:
        return
    for row in rows:
        try:
            key = str(row[0])
            expires = float((json.loads(row[1] or '{}') or {}).get('exp') or 0)
        except Exception:
            key, expires = '', 0
        if key and expires <= now:
            c.execute('DELETE FROM kv WHERE k=?', (key,))


def _password_forgot(handler, data):
    cfg = _smtp_settings()
    if not cfg:
        return handler.send_json(503, {'erro': 'A recuperação por e-mail ainda não está configurada. Tenta mais tarde.'})
    email = str(data.get('email') or '').strip().lower()[:120]
    ip = str(handler.client_address[0] or 'unknown')
    if not _rl_ok('password-forgot-ip', ip, 8, 900):
        return handler.send_json(429, {'erro': 'Muitos pedidos seguidos. Aguarda alguns minutos e tenta novamente.'})
    email_key = hashlib.sha256(email.encode('utf-8')).hexdigest()
    if not _rl_ok('password-forgot-email', email_key, 3, 3600) or not EMAIL_RE.fullmatch(email):
        return handler.send_json(200, {'ok': True, 'mensagem': RESET_GENERIC_MESSAGE})
    job = None
    try:
        now = time.time()
        with db() as c:
            _cleanup_password_reset_tokens(c, now)
            user = c.execute('SELECT id FROM users WHERE email=?', (email,)).fetchone()
            if user:
                uid = int(user[0])
                token = secrets.token_urlsafe(32)
                key = RESET_KV_PREFIX + hashlib.sha256(token.encode('ascii')).hexdigest()
                record = json.dumps({'uid': uid, 'exp': now + RESET_TOKEN_TTL}, separators=(',', ':'))
                c.execute('INSERT OR REPLACE INTO kv VALUES(?,?)', (key, record))
                reset_url = cfg['base_url'] + '/recuperar.html#token=' + quote(token, safe='')
                job = (email, key, reset_url, cfg)
    except Exception as exc:
        print(f'[auth] pedido de recuperação falhou ({type(exc).__name__})', flush=True)
        return handler.send_json(503, {'erro': 'Não foi possível processar o pedido agora. Tenta mais tarde.'})
    if job:
        try:
            threading.Thread(target=_password_reset_mail_worker, args=job, daemon=True,
                             name='password-reset-email').start()
        except Exception:
            _password_reset_mail_worker(*job)
    return handler.send_json(200, {'ok': True, 'mensagem': RESET_GENERIC_MESSAGE})


def _password_reset(handler, data):
    ip = str(handler.client_address[0] or 'unknown')
    if not _rl_ok('password-reset-ip', ip, 12, 900):
        return handler.send_json(429, {'erro': 'Muitas tentativas seguidas. Aguarda alguns minutos e pede um novo link.'})
    token = data.get('token') if isinstance(data.get('token'), str) else ''
    password = data.get('password', data.get('senha', ''))
    password = password if isinstance(password, str) else ''
    token = token.strip()
    if not re.fullmatch(r'[A-Za-z0-9_-]{40,64}', token):
        return handler.send_json(400, {'erro': 'O link de recuperação é inválido ou expirou. Pede um novo link.'})
    if len(password) < 8 or len(password) > 128 or not password.strip():
        return handler.send_json(400, {'erro': 'A nova senha deve ter entre 8 e 128 caracteres.'})
    key = RESET_KV_PREFIX + hashlib.sha256(token.encode('ascii')).hexdigest()
    changed = False
    try:
        now = time.time()
        with db() as c:
            row = c.execute('SELECT v FROM kv WHERE k=?', (key,)).fetchone()
            if row:
                try:
                    record = json.loads(row[0] or '{}')
                    uid = int(record.get('uid') or 0)
                    expires = float(record.get('exp') or 0)
                except Exception:
                    uid, expires = 0, 0
                if expires > now and uid > 0:
                    # A eliminação é atómica no MongoDB e o rowcount impede reutilização do mesmo link.
                    if c.execute('DELETE FROM kv WHERE k=?', (key,)).rowcount == 1:
                        user = c.execute('SELECT id FROM users WHERE id=?', (uid,)).fetchone()
                        if user:
                            salt = secrets.token_hex(16)
                            result = c.execute('UPDATE users SET salt=?, hash=? WHERE id=?',
                                               (salt, hash_pw(password, salt), uid))
                            if result.rowcount:
                                c.execute('DELETE FROM sessions WHERE user_id=?', (uid,))
                                changed = True
                else:
                    c.execute('DELETE FROM kv WHERE k=?', (key,))
    except Exception as exc:
        print(f'[auth] redefinição de senha falhou ({type(exc).__name__})', flush=True)
        return handler.send_json(503, {'erro': 'Não foi possível alterar a senha agora. Pede um novo link e tenta novamente.'})
    if not changed:
        return handler.send_json(400, {'erro': 'O link de recuperação é inválido ou expirou. Pede um novo link.'})
    return handler.send_json(200, {'ok': True, 'mensagem': 'Senha alterada. Já podes iniciar sessão novamente.'})


COMMUNITY_EMAIL_DEFAULTS = {
    'community_invites': False,
    'game_updates': False,
    'birthday_messages': False,
    'community_activity': False,
    'game_alerts': False,
}
COMMUNITY_REACTIONS = frozenset(('👍', '❤️', '😂', '🔥', '👏', '🙏', '🎉'))
COMMUNITY_VOICE_LOCK = threading.Lock()


def _community_name_key(value):
    plain = unicodedata.normalize('NFKD', str(value or '')).encode('ascii', 'ignore').decode('ascii').lower()
    return re.sub(r'[^a-z0-9]+', ' ', plain).strip()


def _community_member(c, cid, uid):
    return c.execute('SELECT role,status FROM community_members WHERE community_id=? AND uid=?',
                     (cid, uid)).fetchone()


def _community_is_admin(c, uid):
    row = c.execute('SELECT adm FROM users WHERE id=?', (uid,)).fetchone()
    return bool(row and row[0])


def _community_can_moderate(c, cid, uid):
    member = _community_member(c, cid, uid)
    return bool((member and member['status'] == 'active' and member['role'] in ('owner', 'moderator'))
                or _community_is_admin(c, uid))


def _community_clean(value, limit, label):
    raw = str(value or '').strip()[:limit]
    if not raw:
        return '', f'Escreve {label}.'
    clean, hits, blocked, reason = filtrar(raw)
    if hits or blocked:
        return '', 'Esse texto foi recusado pelo filtro de segurança.'
    clean = str(clean or '').strip()[:limit]
    if not clean:
        return '', f'Escreve {label}.'
    return clean, ''


def _community_email_preferences(c, uid):
    row = c.execute('SELECT categories FROM community_email_prefs WHERE uid=?', (uid,)).fetchone()
    prefs = dict(COMMUNITY_EMAIL_DEFAULTS)
    if row:
        try:
            saved = json.loads(row[0] or '{}')
            if isinstance(saved, dict):
                for key in prefs:
                    if type(saved.get(key)) is bool:
                        prefs[key] = saved[key]
        except Exception:
            pass
    return prefs


def _community_invite_email_worker(uid, community_name, inviter_name):
    """Deliver only when the player opted into community invitation emails."""
    try:
        with db() as c:
            row = c.execute('SELECT u.email,p.categories FROM users u LEFT JOIN community_email_prefs p ON p.uid=u.id WHERE u.id=?',
                            (uid,)).fetchone()
            if not row or not row['email']:
                return
            try:
                prefs = json.loads(row['categories'] or '{}') if row['categories'] else {}
            except Exception:
                prefs = {}
            if prefs.get('community_invites') is not True:
                return
            recipient = str(row['email'])
        cfg = _smtp_settings()
        if not cfg:
            return
        msg = EmailMessage()
        msg['Subject'] = f'Convite para {community_name[:48]} — Próxima Encarnação'
        msg['From'] = cfg['from']
        msg['To'] = recipient
        msg['Auto-Submitted'] = 'auto-generated'
        msg.set_content(
            f'{inviter_name[:24]} convidou-te para a comunidade "{community_name[:48]}" no jogo.\n\n'
            'Abre o Próxima Encarnação, entra na app Comunidades e aceita o convite.\n'
            'Se não esperavas este convite, podes ignorar esta mensagem.'
        )
        safe_name = _html_escape(community_name[:48])
        safe_inviter = _html_escape(inviter_name[:24])
        safe_url = _html_escape(cfg['base_url'] + '/', quote=True)
        msg.add_alternative(
            '<!doctype html><html lang="pt-AO"><meta charset="utf-8">'
            '<body style="margin:0;background:#f1f2f5;font-family:Arial,sans-serif;color:#20212a">'
            '<div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #e5e5e9;border-radius:16px;overflow:hidden">'
            '<header style="padding:22px 26px;background:#8f1025;border-bottom:4px solid #ffcb00;color:#fff;font-weight:bold">'
            'PRÓXIMA ENCARNAÇÃO · COMUNIDADES</header><main style="padding:28px">'
            f'<p>{safe_inviter} convidou-te para <strong>{safe_name}</strong>.</p>'
            '<p>Abre o jogo, entra na app Comunidades e aceita o convite. Se não esperavas este convite, ignora esta mensagem.</p>'
            f'<p><a href="{safe_url}" style="display:inline-block;padding:13px 19px;border-radius:9px;background:#c8102e;color:#fff;text-decoration:none;font-weight:bold">Abrir o jogo</a></p>'
            '</main><footer style="padding:16px 26px;background:#f7f7f9;color:#777882;font-size:12px">'
            'Só receberás convites por e-mail se tiveres ativado essa preferência no jogo.</footer></div></body></html>',
            subtype='html')
        conn = None
        try:
            if cfg['use_ssl']:
                conn = smtplib.SMTP_SSL(cfg['host'], cfg['port'], timeout=cfg['timeout'], context=ssl.create_default_context())
            else:
                conn = smtplib.SMTP(cfg['host'], cfg['port'], timeout=cfg['timeout'])
                conn.ehlo()
                conn.starttls(context=ssl.create_default_context())
                conn.ehlo()
            if cfg['user']:
                conn.login(cfg['user'], cfg['password'])
            conn.send_message(msg)
        finally:
            if conn is not None:
                try:
                    conn.quit()
                except Exception:
                    try:
                        conn.close()
                    except Exception:
                        pass
        print('[email] convite de comunidade aceite pelo relay SMTP', flush=True)
    except Exception as exc:
        print(f'[email] convite de comunidade falhou ({type(exc).__name__})', flush=True)


def _community_api(handler, data, uid, nick, now=None):
    """Community spaces are independent from gameplay guilds; every operation is member-checked."""
    if not isinstance(data, dict):
        return handler.send_json(400, {'ok': False, 'erro': 'Pedido inválido.'})
    now = float(now or time.time())
    op = str(data.get('op') or '').strip()[:32]
    ok = lambda **payload: handler.send_json(200, {'ok': True, **payload})
    err = lambda message: handler.send_json(200, {'ok': False, 'erro': message})

    def limited(action, count, window):
        return _rl_ok('community:' + action, 'uid:' + str(uid), count, window)

    def cid_value():
        return int(_num(data.get('community_id', data.get('id')), 1, 1e12))

    def active_member(c, cid):
        member = _community_member(c, cid, uid)
        if not member or member['status'] != 'active':
            return None
        return member

    def community_row(c, cid):
        return c.execute("SELECT * FROM communities WHERE id=? AND status='active'", (cid,)).fetchone()

    def summary(c, row, role=None):
        cid = int(row['id'])
        count = c.execute("SELECT COUNT(*) FROM community_members WHERE community_id=? AND status='active'", (cid,)).fetchone()[0]
        return {'id': cid, 'name': row['name'], 'description': row['description'],
                'visibility': row['visibility'], 'members': int(count), 'owner': _nome(c, row['owner_uid']),
                'role': role, 'capacity': int(row['capacity'])}

    try:
        if op == 'list':
            q = _community_name_key(str(data.get('q') or '')[:64])
            with db() as c:
                rows = c.execute("SELECT x.*, (SELECT COUNT(*) FROM community_members m WHERE m.community_id=x.id AND m.status='active') AS member_count, (SELECT role FROM community_members mine WHERE mine.community_id=x.id AND mine.uid=? AND mine.status='active') AS my_role FROM communities x WHERE x.status='active' AND x.visibility='public' AND x.name_key LIKE ? ORDER BY x.updated DESC LIMIT 50",
                                 (uid, '%' + q + '%')).fetchall()
                items = [{'id': int(r['id']), 'name': r['name'], 'description': r['description'],
                          'visibility': r['visibility'], 'members': int(r['member_count'] or 0),
                          'owner': _nome(c, r['owner_uid']), 'role': r['my_role'],
                          'capacity': int(r['capacity'])} for r in rows]
            return ok(communities=items)

        if op == 'mine':
            with db() as c:
                rows = c.execute("SELECT x.*,m.role,(SELECT COUNT(*) FROM community_members n WHERE n.community_id=x.id AND n.status='active') AS member_count FROM communities x JOIN community_members m ON m.community_id=x.id WHERE m.uid=? AND m.status='active' AND x.status='active' ORDER BY x.updated DESC LIMIT 50",
                                 (uid,)).fetchall()
                items = [{'id': int(r['id']), 'name': r['name'], 'description': r['description'],
                          'visibility': r['visibility'], 'members': int(r['member_count'] or 0),
                          'owner': _nome(c, r['owner_uid']), 'role': r['role'],
                          'capacity': int(r['capacity'])} for r in rows]
            return ok(communities=items)

        if op == 'invites':
            with db() as c:
                rows = c.execute("SELECT i.id,i.community_id,i.inviter_uid,i.created,x.name,x.description,x.visibility FROM community_invites i JOIN communities x ON x.id=i.community_id WHERE i.invitee_uid=? AND i.status='pending' AND x.status='active' ORDER BY i.created DESC LIMIT 40",
                                 (uid,)).fetchall()
                items = [{'id': int(r['id']), 'community_id': int(r['community_id']),
                          'name': r['name'], 'description': r['description'],
                          'visibility': r['visibility'], 'from': _nome(c, r['inviter_uid']),
                          'created': float(r['created'])} for r in rows]
            return ok(invites=items)

        if op == 'create':
            if not limited('create', 4, 86400):
                return err('Já criaste várias comunidades hoje. Tenta amanhã.')
            name, problem = _community_clean(data.get('name'), 32, 'um nome para a comunidade')
            if problem:
                return err(problem)
            key = _community_name_key(name)
            if len(key) < 3:
                return err('O nome precisa de pelo menos 3 letras ou números.')
            description = str(data.get('description') or '').strip()[:220]
            if description:
                description, problem = _community_clean(description, 220, 'uma descrição válida')
                if problem:
                    return err(problem)
            visibility = str(data.get('visibility') or 'public').lower()
            if visibility not in ('public', 'private'):
                return err('Escolhe uma comunidade pública ou privada.')
            with db() as c:
                created = c.execute("SELECT COUNT(*) FROM communities WHERE owner_uid=? AND status='active'", (uid,)).fetchone()[0]
                if created >= 4:
                    return err('Cada jogador pode criar até 4 comunidades ativas.')
                if c.execute('SELECT 1 FROM communities WHERE name_key=?', (key,)).fetchone():
                    return err('Já existe uma comunidade com esse nome.')
                cur = c.execute('INSERT INTO communities(name,name_key,description,visibility,owner_uid,capacity,created,updated,status) VALUES(?,?,?,?,?,?,?,?,?)',
                                (name, key, description, visibility, uid, 200, now, now, 'active'))
                community_id = int(cur.lastrowid or 0)
                if not community_id:
                    raise RuntimeError('community id unavailable')
                c.execute('INSERT INTO community_members(community_id,uid,role,status,joined) VALUES(?,?,?,?,?)',
                          (community_id, uid, 'owner', 'active', now))
                if visibility == 'private':
                    access_code = secrets.token_hex(8).upper()
                    c.execute('INSERT INTO community_access_codes(community_id,code) VALUES(?,?)',
                              (community_id, access_code))
            return ok(community_id=community_id, message='Comunidade criada.')

        if op == 'open':
            access_code = str(data.get('join_code') or '').strip()[:32]
            with db() as c:
                if access_code:
                    row = c.execute("SELECT x.* FROM communities x JOIN community_access_codes a ON a.community_id=x.id WHERE upper(a.code)=upper(?) AND x.status='active'", (access_code,)).fetchone()
                    if not row:
                        return err('Código de comunidade inválido. Confirma-o com quem te convidou.')
                    cid = int(row['id'])
                else:
                    cid = cid_value()
                    row = community_row(c, cid)
                if not row:
                    return err('Comunidade não encontrada.')
                member = active_member(c, cid)
                any_member = _community_member(c, cid, uid)
                if row['visibility'] == 'private' and not member:
                    if not access_code:
                        return err('Comunidade privada: precisas do código partilhado pelo líder.')
                    if any_member and any_member['status'] == 'banned':
                        return err('Não podes pedir entrada nesta comunidade.')
                    req = c.execute('SELECT status,updated FROM community_join_requests WHERE community_id=? AND uid=?', (cid, uid)).fetchone()
                    info = summary(c, row)
                    request_status = req['status'] if req else ''
                    retry_in = max(0, 86400 - int(now - float(req['updated'] or 0))) if req and request_status == 'rejected' else 0
                    request_ready = request_status != 'pending' and retry_in <= 0
                    return ok(community=info, posts=[], members=[], can_join=False,
                              can_request=True, request_ready=request_ready,
                              request_retry_in=retry_in, request_status=request_status)
                info = summary(c, row, member['role'] if member else None)
                if not member:
                    return ok(community=info, posts=[], members=[], can_join=True)
                if row['visibility'] == 'private' and member['role'] == 'owner':
                    code_row = c.execute('SELECT code FROM community_access_codes WHERE community_id=?', (cid,)).fetchone()
                    if not code_row:
                        code = secrets.token_hex(8).upper()
                        c.execute('INSERT INTO community_access_codes(community_id,code) VALUES(?,?)', (cid, code))
                        info['join_code'] = code
                    else:
                        info['join_code'] = code_row['code']
                post_rows = c.execute("SELECT p.id,p.uid,p.body,p.created,u.nome AS nickname FROM community_posts p LEFT JOIN users u ON u.id=p.uid WHERE p.community_id=? AND p.status='active' ORDER BY p.id DESC LIMIT 20",
                                      (cid,)).fetchall()
                ids = [int(r['id']) for r in post_rows]
                comments_by_post, reactions_by_post, my_reactions = {}, {}, {}
                if ids:
                    marks = ','.join('?' for _ in ids)
                    crs = c.execute(f"SELECT x.id,x.post_id,x.uid,x.body,x.created,u.nome AS nickname FROM community_comments x LEFT JOIN users u ON u.id=x.uid WHERE x.community_id=? AND x.status='active' AND x.post_id IN ({marks}) ORDER BY x.id DESC LIMIT 100",
                                    (cid, *ids)).fetchall()
                    for r in crs:
                        arr = comments_by_post.setdefault(int(r['post_id']), [])
                        if len(arr) < 3:
                            arr.append({'id': int(r['id']), 'uid': int(r['uid']), 'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24],
                                        'body': r['body'], 'created': float(r['created'])})
                    rrs = c.execute(f'SELECT post_id,reaction,COUNT(*) AS n FROM community_reactions WHERE community_id=? AND post_id IN ({marks}) GROUP BY post_id,reaction',
                                    (cid, *ids)).fetchall()
                    for r in rrs:
                        reactions_by_post.setdefault(int(r['post_id']), {})[r['reaction']] = int(r['n'])
                    mrs = c.execute(f'SELECT post_id,reaction FROM community_reactions WHERE community_id=? AND uid=? AND post_id IN ({marks})',
                                    (cid, uid, *ids)).fetchall()
                    my_reactions = {int(r['post_id']): r['reaction'] for r in mrs}
                posts = [{'id': int(r['id']), 'uid': int(r['uid']),
                          'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24],
                          'body': r['body'], 'created': float(r['created']),
                          'comments': comments_by_post.get(int(r['id']), []),
                          'reactions': reactions_by_post.get(int(r['id']), {}),
                          'my_reaction': my_reactions.get(int(r['id']), '')} for r in post_rows]
                member_rows = c.execute("SELECT m.uid,m.role,u.nome AS nickname FROM community_members m LEFT JOIN users u ON u.id=m.uid WHERE m.community_id=? AND m.status='active' ORDER BY m.joined ASC LIMIT 60",
                                         (cid,)).fetchall()
                members = [{'id': int(r['uid']), 'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24],
                            'role': r['role']} for r in member_rows]
                info['can_invite'] = member['role'] in ('owner', 'moderator') or row['visibility'] == 'public'
                info['can_manage'] = _community_can_moderate(c, cid, uid)
            return ok(community=info, posts=posts, members=members, can_join=False)

        if op == 'join':
            cid = cid_value()
            with db() as c:
                row = community_row(c, cid)
                if not row or row['visibility'] != 'public':
                    return err('Esta comunidade não está aberta para entrada pública.')
                existing = _community_member(c, cid, uid)
                if existing and existing['status'] == 'banned':
                    return err('Não podes entrar nesta comunidade.')
                if existing and existing['status'] == 'active':
                    return ok(joined=True, community_id=cid)
                count = c.execute("SELECT COUNT(*) FROM community_members WHERE community_id=? AND status='active'", (cid,)).fetchone()[0]
                if count >= int(row['capacity']):
                    return err('Esta comunidade está cheia.')
                c.execute("INSERT INTO community_members(community_id,uid,role,status,joined) VALUES(?,?,?,?,?) ON CONFLICT(community_id,uid) DO UPDATE SET role='member',status='active',joined=excluded.joined",
                          (cid, uid, 'member', 'active', now))
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, cid))
                _ev(int(row['owner_uid']), {'t': 'community_join', 'communityId': cid, 'nick': str(nick)[:24]})
            return ok(joined=True, community_id=cid)

        if op == 'join_request':
            if not limited('join-request', 3, 3600):
                return err('Já enviaste pedidos suficientes. Tenta outra vez mais tarde.')
            access_code = str(data.get('join_code') or '').strip()[:32]
            if not access_code:
                return err('Escreve o código partilhado pelo líder da comunidade.')
            manager_ids = []
            with db() as c:
                row = c.execute("SELECT x.* FROM communities x JOIN community_access_codes a ON a.community_id=x.id WHERE upper(a.code)=upper(?) AND x.status='active'", (access_code,)).fetchone()
                if not row or row['visibility'] != 'private':
                    return err('Código inválido ou comunidade indisponível.')
                cid = int(row['id'])
                existing = _community_member(c, cid, uid)
                if existing and existing['status'] == 'active':
                    return err('Já és membro desta comunidade.')
                if existing and existing['status'] == 'banned':
                    return err('Não podes pedir entrada nesta comunidade.')
                previous = c.execute('SELECT status,updated FROM community_join_requests WHERE community_id=? AND uid=?', (cid, uid)).fetchone()
                if previous and previous['status'] == 'pending':
                    return ok(requested=True, pending=True, community_id=cid)
                if previous and previous['status'] == 'rejected' and now - float(previous['updated'] or 0) < 86400:
                    return err('O teu último pedido foi recusado. Podes voltar a pedir entrada amanhã.')
                c.execute("INSERT INTO community_join_requests(community_id,uid,status,message,created,updated,reviewer_uid,reviewed) VALUES(?,?,'pending','',?,?,0,0) ON CONFLICT(community_id,uid) DO UPDATE SET status='pending',message='',created=excluded.created,updated=excluded.updated,reviewer_uid=0,reviewed=0",
                          (cid, uid, now, now))
                manager_ids = [int(r['uid']) for r in c.execute("SELECT uid FROM community_members WHERE community_id=? AND status='active' AND role IN ('owner','moderator') LIMIT 20", (cid,)).fetchall()]
                event = {'t': 'community_join_request', 'communityId': cid, 'name': str(row['name'])[:32], 'nick': str(nick)[:24]}
            for manager_uid in manager_ids:
                _ev(manager_uid, event)
            return ok(requested=True, pending=True, community_id=cid)

        if op == 'join_request_cancel':
            cid = cid_value()
            with db() as c:
                cur = c.execute("UPDATE community_join_requests SET status='cancelled',updated=? WHERE community_id=? AND uid=? AND status='pending'", (now, cid, uid))
                if not cur.rowcount:
                    return err('Não tens um pedido pendente para cancelar.')
            return ok(cancelled=True)

        if op == 'join_requests':
            cid = cid_value()
            with db() as c:
                if not _community_can_moderate(c, cid, uid):
                    return err('Só líderes e moderadores podem ver os pedidos de entrada.')
                rows = c.execute("SELECT r.uid,r.message,r.created,u.nome AS nickname FROM community_join_requests r LEFT JOIN users u ON u.id=r.uid WHERE r.community_id=? AND r.status='pending' ORDER BY r.created ASC LIMIT 80", (cid,)).fetchall()
                requests = [{'uid': int(r['uid']), 'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24],
                             'message': str(r['message'] or '')[:180], 'created': float(r['created'])} for r in rows]
            return ok(requests=requests)

        if op == 'join_request_review':
            cid = cid_value()
            target_uid = int(_num(data.get('target_uid'), 1, 1e12))
            decision = str(data.get('decision') or '')
            if decision not in ('approve', 'reject'):
                return err('Escolhe aprovar ou recusar o pedido.')
            with db() as c:
                if not _community_can_moderate(c, cid, uid):
                    return err('Não tens permissões para analisar pedidos nesta comunidade.')
                row = community_row(c, cid)
                request = c.execute("SELECT * FROM community_join_requests WHERE community_id=? AND uid=? AND status='pending'", (cid, target_uid)).fetchone()
                if not row or not request:
                    return err('Este pedido já foi resolvido ou não existe.')
                if decision == 'approve':
                    existing = _community_member(c, cid, target_uid)
                    if existing and existing['status'] == 'banned':
                        return err('Este jogador está impedido de entrar na comunidade.')
                    count = c.execute("SELECT COUNT(*) FROM community_members WHERE community_id=? AND status='active'", (cid,)).fetchone()[0]
                    if count >= int(row['capacity']):
                        return err('A comunidade está cheia. Liberta espaço antes de aprovar novos membros.')
                    c.execute("INSERT INTO community_members(community_id,uid,role,status,joined) VALUES(?,?,'member','active',?) ON CONFLICT(community_id,uid) DO UPDATE SET role='member',status='active',joined=excluded.joined", (cid, target_uid, now))
                    new_status = 'approved'
                else:
                    new_status = 'rejected'
                c.execute('UPDATE community_join_requests SET status=?,updated=?,reviewer_uid=?,reviewed=? WHERE community_id=? AND uid=?',
                          (new_status, now, uid, now, cid, target_uid))
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, cid))
                target_name = _nome(c, target_uid)
                community_name = str(row['name'])[:32]
            _ev(target_uid, {'t': 'community_join_response', 'communityId': cid, 'name': community_name,
                             'approved': decision == 'approve', 'by': str(nick)[:24]})
            return ok(reviewed=True, approved=decision == 'approve', nick=target_name)

        if op in ('invite_accept', 'invite_decline'):
            invite_id = int(_num(data.get('invite_id'), 1, 1e12))
            with db() as c:
                invite = c.execute("SELECT i.*,x.status AS community_status,x.capacity,x.owner_uid FROM community_invites i JOIN communities x ON x.id=i.community_id WHERE i.id=? AND i.invitee_uid=? AND i.status='pending'",
                                   (invite_id, uid)).fetchone()
                if not invite or invite['community_status'] != 'active':
                    return err('Este convite já não está disponível.')
                if op == 'invite_decline':
                    c.execute("UPDATE community_invites SET status='declined',updated=? WHERE id=?", (now, invite_id))
                    return ok(declined=True)
                count = c.execute("SELECT COUNT(*) FROM community_members WHERE community_id=? AND status='active'", (invite['community_id'],)).fetchone()[0]
                if count >= int(invite['capacity']):
                    return err('A comunidade está cheia. Pede ao líder para libertar espaço.')
                existing = _community_member(c, int(invite['community_id']), uid)
                if existing and existing['status'] == 'banned':
                    return err('Não podes entrar nesta comunidade.')
                c.execute("INSERT INTO community_members(community_id,uid,role,status,joined) VALUES(?,?,?,?,?) ON CONFLICT(community_id,uid) DO UPDATE SET role='member',status='active',joined=excluded.joined",
                          (invite['community_id'], uid, 'member', 'active', now))
                c.execute("UPDATE community_invites SET status='accepted',updated=? WHERE id=?", (now, invite_id))
                c.execute("UPDATE community_join_requests SET status='approved',updated=?,reviewer_uid=?,reviewed=? WHERE community_id=? AND uid=? AND status='pending'",
                          (now, int(invite['owner_uid']), now, invite['community_id'], uid))
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, invite['community_id']))
                _ev(int(invite['owner_uid']), {'t': 'community_join', 'communityId': int(invite['community_id']), 'nick': str(nick)[:24]})
            return ok(joined=True, community_id=int(invite['community_id']))

        if op == 'invite':
            if not limited('invite', 10, 3600):
                return err('Atingiste o limite de convites por agora.')
            cid = cid_value()
            target_name = str(data.get('nickname') or '').strip()[:32]
            if len(target_name) < 2:
                return err('Escreve o nickname exato do jogador.')
            invite_email = None
            invite_event = None
            with db() as c:
                row = community_row(c, cid)
                member = active_member(c, cid)
                if not row or not member:
                    return err('Só membros ativos podem convidar.')
                if row['visibility'] == 'private' and member['role'] not in ('owner', 'moderator'):
                    return err('Numa comunidade privada, só o líder ou moderador pode convidar.')
                target = c.execute('SELECT id,nome,email FROM users WHERE lower(nome)=lower(?) LIMIT 1', (target_name,)).fetchone()
                if not target:
                    for candidate_uid, (_, cached_nick) in list(NICKC.items()):
                        if str(cached_nick).lower() == target_name.lower():
                            target = c.execute('SELECT id,nome,email FROM users WHERE id=?', (candidate_uid,)).fetchone()
                            if target:
                                break
                if not target:
                    return err('Não encontrei esse jogador. Confirma o nickname e tenta outra vez.')
                target_uid = int(target['id'])
                if target_uid == uid:
                    return err('Já és membro desta comunidade.')
                if _community_member(c, cid, target_uid) and _community_member(c, cid, target_uid)['status'] == 'active':
                    return err('Esse jogador já é membro.')
                c.execute("INSERT INTO community_invites(community_id,inviter_uid,invitee_uid,status,created,updated) VALUES(?,?,?,'pending',?,?) ON CONFLICT(community_id,invitee_uid) DO UPDATE SET inviter_uid=excluded.inviter_uid,status='pending',created=excluded.created,updated=excluded.updated",
                          (cid, uid, target_uid, now, now))
                invite_event = (target_uid, {'t': 'community_invite', 'communityId': cid,
                                             'name': str(row['name'])[:32], 'from': str(nick)[:24]})
                prefs = _community_email_preferences(c, target_uid)
                if prefs.get('community_invites') and target['email']:
                    invite_email = (target_uid, str(row['name']), str(nick))
            if invite_event:
                _ev(*invite_event)
            if invite_email:
                try:
                    threading.Thread(target=_community_invite_email_worker, args=invite_email,
                                     daemon=True, name='community-invite-email').start()
                except Exception:
                    pass
            return ok(invited=True)

        if op in ('leave', 'delete'):
            cid = cid_value()
            with db() as c:
                row = community_row(c, cid)
                member = active_member(c, cid)
                if not row or not member:
                    return err('Não és membro desta comunidade.')
                if op == 'delete':
                    if member['role'] != 'owner' and not _community_is_admin(c, uid):
                        return err('Só o líder pode encerrar a comunidade.')
                    c.execute("UPDATE communities SET status='closed',updated=? WHERE id=?", (now, cid))
                    c.execute('DELETE FROM community_voice_presence WHERE community_id=?', (cid,))
                    c.execute('DELETE FROM community_voice_signals WHERE community_id=?', (cid,))
                    return ok(closed=True)
                if member['role'] == 'owner':
                    successor = c.execute("SELECT uid FROM community_members WHERE community_id=? AND status='active' AND uid<>? ORDER BY joined ASC LIMIT 1",
                                          (cid, uid)).fetchone()
                    if not successor:
                        return err('És o único membro e líder. Encerra a comunidade se não quiseres mantê-la.')
                    c.execute('UPDATE communities SET owner_uid=?,updated=? WHERE id=?', (successor[0], now, cid))
                    c.execute("UPDATE community_members SET role='owner' WHERE community_id=? AND uid=?", (cid, successor[0]))
                c.execute('DELETE FROM community_members WHERE community_id=? AND uid=?', (cid, uid))
                c.execute('DELETE FROM community_voice_presence WHERE community_id=? AND uid=?', (cid, uid))
                c.execute('DELETE FROM community_voice_signals WHERE community_id=? AND (from_uid=? OR to_uid=?)', (cid, uid, uid))
            return ok(left=True)

        if op == 'post':
            if not limited('post', 5, 300):
                return err('Espera alguns minutos antes de publicares outra vez.')
            cid = cid_value()
            body, problem = _community_clean(data.get('body'), 1200, 'uma publicação')
            if problem:
                return err(problem)
            with db() as c:
                if not community_row(c, cid) or not active_member(c, cid):
                    return err('Só membros podem publicar nesta comunidade.')
                cur = c.execute("INSERT INTO community_posts(community_id,uid,body,created,updated,status) VALUES(?,?,?,?,?,'active')",
                                (cid, uid, body, now, now))
                post_id = int(cur.lastrowid or 0)
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, cid))
            return ok(post_id=post_id)

        if op == 'comment':
            if not limited('comment', 20, 300):
                return err('Espera um pouco antes de comentar novamente.')
            cid = cid_value()
            post_id = int(_num(data.get('post_id'), 1, 1e12))
            body, problem = _community_clean(data.get('body'), 500, 'um comentário')
            if problem:
                return err(problem)
            with db() as c:
                if not active_member(c, cid):
                    return err('Só membros podem comentar.')
                post = c.execute("SELECT id FROM community_posts WHERE id=? AND community_id=? AND status='active'", (post_id, cid)).fetchone()
                if not post:
                    return err('A publicação já não está disponível.')
                c.execute("INSERT INTO community_comments(post_id,community_id,uid,body,created,status) VALUES(?,?,?,?,?,'active')",
                          (post_id, cid, uid, body, now))
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, cid))
            return ok(commented=True)

        if op == 'react':
            cid = cid_value()
            post_id = int(_num(data.get('post_id'), 1, 1e12))
            reaction = str(data.get('reaction') or '')[:8]
            with db() as c:
                if not active_member(c, cid):
                    return err('Só membros podem reagir.')
                post = c.execute("SELECT id FROM community_posts WHERE id=? AND community_id=? AND status='active'", (post_id, cid)).fetchone()
                if not post:
                    return err('A publicação já não está disponível.')
                if not reaction:
                    c.execute('DELETE FROM community_reactions WHERE community_id=? AND post_id=? AND uid=?', (cid, post_id, uid))
                elif reaction in COMMUNITY_REACTIONS:
                    c.execute('INSERT INTO community_reactions(community_id,post_id,uid,reaction,created) VALUES(?,?,?,?,?) ON CONFLICT(community_id,post_id,uid) DO UPDATE SET reaction=excluded.reaction,created=excluded.created',
                              (cid, post_id, uid, reaction, now))
                else:
                    return err('Reação não suportada.')
                counts = c.execute('SELECT reaction,COUNT(*) AS n FROM community_reactions WHERE community_id=? AND post_id=? GROUP BY reaction',
                                   (cid, post_id)).fetchall()
            return ok(reactions={r['reaction']: int(r['n']) for r in counts})

        if op == 'message':
            if not limited('message', 30, 60):
                return err('Estás a enviar mensagens demasiado depressa.')
            cid = cid_value()
            body, problem = _community_clean(data.get('body'), 500, 'uma mensagem')
            if problem:
                return err(problem)
            with db() as c:
                if not community_row(c, cid) or not active_member(c, cid):
                    return err('Só membros ativos podem conversar.')
                cur = c.execute("INSERT INTO community_messages(community_id,uid,body,created,status) VALUES(?,?,?,?,'active')",
                                (cid, uid, body, now))
                message_id = int(cur.lastrowid or 0)
                c.execute('UPDATE communities SET updated=? WHERE id=?', (now, cid))
            return ok(message={'id': message_id, 'uid': uid, 'nick': str(nick)[:24], 'body': body, 'created': now})

        if op == 'messages':
            cid = cid_value()
            after = int(_num(data.get('after'), 0, 1e12))
            with db() as c:
                if not active_member(c, cid):
                    return err('Só membros podem ler a conversa.')
                if after:
                    rows = c.execute("SELECT m.id,m.uid,m.body,m.created,u.nome AS nickname FROM community_messages m LEFT JOIN users u ON u.id=m.uid WHERE m.community_id=? AND m.status='active' AND m.id>? ORDER BY m.id ASC LIMIT 50",
                                     (cid, after)).fetchall()
                else:
                    rows = c.execute("SELECT m.id,m.uid,m.body,m.created,u.nome AS nickname FROM community_messages m LEFT JOIN users u ON u.id=m.uid WHERE m.community_id=? AND m.status='active' ORDER BY m.id DESC LIMIT 40",
                                     (cid,)).fetchall()[::-1]
                messages = [{'id': int(r['id']), 'uid': int(r['uid']),
                             'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24],
                             'body': r['body'], 'created': float(r['created'])} for r in rows]
            return ok(messages=messages)

        if op == 'report':
            if not limited('report', 5, 3600):
                return err('Já enviaste várias denúncias. Aguarda antes de enviar outra.')
            cid = cid_value()
            target_type = str(data.get('target_type') or '')
            target_id = int(_num(data.get('target_id'), 0, 1e12))
            target_uid = int(_num(data.get('target_uid'), 0, 1e12))
            reason = str(data.get('reason') or '')[:32]
            allowed_reasons = {'spam', 'harassment', 'offensive', 'impersonation', 'other'}
            if target_type not in {'community', 'post', 'comment', 'message', 'member'} or reason not in allowed_reasons:
                return err('Escolhe um motivo válido para a denúncia.')
            details = str(data.get('details') or '').strip()[:240]
            if details:
                details, problem = _community_clean(details, 240, 'uma explicação válida')
                if problem:
                    return err(problem)
            with db() as c:
                if not community_row(c, cid) or not active_member(c, cid):
                    return err('Só membros ativos podem denunciar nesta comunidade.')
                if target_type == 'community':
                    target_id, target_uid = cid, 0
                elif target_type == 'member':
                    target_id = target_uid
                    if not _community_member(c, cid, target_uid):
                        return err('Esse membro não foi encontrado.')
                else:
                    table = {'post': 'community_posts', 'comment': 'community_comments', 'message': 'community_messages'}[target_type]
                    target = c.execute(f'SELECT uid FROM {table} WHERE id=? AND community_id=?', (target_id, cid)).fetchone()
                    if not target:
                        return err('O conteúdo não foi encontrado nesta comunidade.')
                    target_uid = int(target[0])
                if target_uid == uid and target_type != 'community':
                    return err('Não podes denunciar o teu próprio conteúdo.')
                c.execute("INSERT OR IGNORE INTO community_reports(community_id,reporter_uid,target_type,target_id,target_uid,reason,details,created,status) VALUES(?,?,?,?,?,?,?,?,'open')",
                          (cid, uid, target_type, target_id, target_uid, reason, details, now))
            return ok(reported=True, message='Denúncia enviada à equipa de moderação.')

        if op == 'reports':
            cid = cid_value()
            with db() as c:
                if not _community_can_moderate(c, cid, uid):
                    return err('Só moderadores e líderes podem ver as denúncias.')
                rows = c.execute("SELECT r.*,a.nome AS reporter_name,t.nome AS target_name FROM community_reports r LEFT JOIN users a ON a.id=r.reporter_uid LEFT JOIN users t ON t.id=r.target_uid WHERE r.community_id=? AND r.status='open' ORDER BY r.created ASC LIMIT 80",
                                 (cid,)).fetchall()
                reports = [{'id': int(r['id']), 'type': r['target_type'], 'target_id': int(r['target_id']),
                            'target_uid': int(r['target_uid']), 'reporter': str(r['reporter_name'] or f'Jogador{r["reporter_uid"]}')[:24],
                            'target': str(r['target_name'] or '')[:24], 'reason': r['reason'],
                            'details': r['details'], 'created': float(r['created'])} for r in rows]
            return ok(reports=reports)

        if op == 'moderate':
            cid = cid_value()
            report_id = int(_num(data.get('report_id'), 1, 1e12))
            action = str(data.get('action') or '')
            with db() as c:
                if not _community_can_moderate(c, cid, uid):
                    return err('Não tens permissões de moderação nesta comunidade.')
                report = c.execute("SELECT * FROM community_reports WHERE id=? AND community_id=? AND status='open'", (report_id, cid)).fetchone()
                if not report:
                    return err('A denúncia já foi resolvida ou não existe.')
                if action == 'dismiss':
                    c.execute("UPDATE community_reports SET status='resolved',reviewer_uid=?,reviewed=? WHERE id=?", (uid, now, report_id))
                elif action in ('remove', 'ban'):
                    typ = report['target_type']
                    if typ == 'community':
                        if not _community_is_admin(c, uid):
                            return err('Só a equipa do jogo pode fechar uma comunidade denunciada.')
                        c.execute("UPDATE communities SET status='closed',updated=? WHERE id=?", (now, cid))
                    elif typ == 'member' or action == 'ban':
                        target_uid = int(report['target_uid'])
                        row = community_row(c, cid)
                        if row and int(row['owner_uid']) == target_uid:
                            return err('O líder da comunidade não pode ser banido por esta ação.')
                        c.execute("UPDATE community_members SET status='banned' WHERE community_id=? AND uid=?", (cid, target_uid))
                        c.execute('DELETE FROM community_voice_presence WHERE community_id=? AND uid=?', (cid, target_uid))
                        c.execute('DELETE FROM community_voice_signals WHERE community_id=? AND (from_uid=? OR to_uid=?)', (cid, target_uid, target_uid))
                    elif typ == 'post':
                        c.execute("UPDATE community_posts SET status='removed',updated=? WHERE id=? AND community_id=?", (now, report['target_id'], cid))
                    elif typ == 'comment':
                        c.execute("UPDATE community_comments SET status='removed' WHERE id=? AND community_id=?", (report['target_id'], cid))
                    elif typ == 'message':
                        c.execute("UPDATE community_messages SET status='removed' WHERE id=? AND community_id=?", (report['target_id'], cid))
                    c.execute("UPDATE community_reports SET status='actioned',reviewer_uid=?,reviewed=? WHERE id=?", (uid, now, report_id))
                else:
                    return err('Ação de moderação inválida.')
            return ok(moderated=True)

        if op == 'email_prefs':
            categories = data.get('categories')
            if categories is None:
                with db() as c:
                    prefs = _community_email_preferences(c, uid)
                return ok(categories=prefs, security_emails=True)
            if not isinstance(categories, dict):
                return err('Preferências inválidas.')
            prefs = dict(COMMUNITY_EMAIL_DEFAULTS)
            for key in prefs:
                if key in categories:
                    prefs[key] = categories[key] is True
            with db() as c:
                c.execute('INSERT INTO community_email_prefs(uid,categories,updated) VALUES(?,?,?) ON CONFLICT(uid) DO UPDATE SET categories=excluded.categories,updated=excluded.updated',
                          (uid, json.dumps(prefs, separators=(',', ':')), now))
            return ok(categories=prefs, security_emails=True)

        if op in ('voice_join', 'voice_state', 'voice_leave', 'voice_signal'):
            cid = cid_value()
            try:
                last_signal = int(_num(data.get('last_signal'), 0, 1e12))
            except Exception:
                last_signal = 0
            if op == 'voice_signal' and not limited('voice-signal', 120, 60):
                return err('A sala está a receber demasiados sinais de ligação. Tenta novamente daqui a pouco.')
            with COMMUNITY_VOICE_LOCK:
                with db() as c:
                    row = community_row(c, cid)
                    if not row or not active_member(c, cid):
                        return err('Só membros ativos podem usar a sala de voz.')
                    c.execute('DELETE FROM community_voice_presence WHERE community_id=? AND updated<?', (cid, now - 18))
                    c.execute('DELETE FROM community_voice_signals WHERE created<?', (now - 600,))
                    if op == 'voice_leave':
                        c.execute('DELETE FROM community_voice_presence WHERE community_id=? AND uid=?', (cid, uid))
                        c.execute('DELETE FROM community_voice_signals WHERE community_id=? AND (from_uid=? OR to_uid=?)', (cid, uid, uid))
                        return ok(left=True)
                    if op == 'voice_signal':
                        current = c.execute('SELECT 1 FROM community_voice_presence WHERE community_id=? AND uid=? AND updated>=?',
                                            (cid, uid, now - 18)).fetchone()
                        if not current:
                            return err('Entra novamente na sala de voz antes de iniciar uma ligação.')
                        target_uid = int(_num(data.get('to_uid'), 1, 1e12))
                        kind = str(data.get('kind') or '')
                        payload = data.get('payload')
                        if kind not in ('offer', 'answer', 'candidate') or not isinstance(payload, dict):
                            return err('Sinal WebRTC inválido.')
                        if not _community_member(c, cid, target_uid) or _community_member(c, cid, target_uid)['status'] != 'active':
                            return err('Esse jogador já não é membro da comunidade.')
                        online = c.execute('SELECT 1 FROM community_voice_presence WHERE community_id=? AND uid=? AND updated>=?',
                                           (cid, target_uid, now - 18)).fetchone()
                        if not online:
                            return err('Esse jogador já saiu da sala de voz.')
                        if kind in ('offer', 'answer'):
                            sdp = str(payload.get('sdp') or '')
                            desc_type = str(payload.get('type') or kind)
                            if len(sdp) > 16000 or desc_type != kind or not sdp:
                                return err('Descrição de ligação inválida ou demasiado grande.')
                            clean_payload = {'type': kind, 'sdp': sdp}
                        else:
                            candidate = payload.get('candidate')
                            if not isinstance(candidate, str) or len(candidate) > 2048:
                                return err('Candidato de rede inválido.')
                            clean_payload = {'candidate': candidate,
                                             'sdpMid': str(payload.get('sdpMid') or '')[:64],
                                             'sdpMLineIndex': int(_num(payload.get('sdpMLineIndex'), 0, 128))}
                        encoded = json.dumps(clean_payload, ensure_ascii=False, separators=(',', ':'))
                        if len(encoded) > 17000:
                            return err('Sinal demasiado grande.')
                        c.execute('INSERT INTO community_voice_signals(community_id,from_uid,to_uid,kind,payload,created) VALUES(?,?,?,?,?,?)',
                                  (cid, uid, target_uid, kind, encoded, now))
                        return ok(sent=True)
                    if op == 'voice_join':
                        current = c.execute('SELECT 1 FROM community_voice_presence WHERE community_id=? AND uid=? AND updated>=?',
                                             (cid, uid, now - 18)).fetchone()
                        count = c.execute('SELECT COUNT(*) FROM community_voice_presence WHERE community_id=? AND updated>=?',
                                          (cid, now - 18)).fetchone()[0]
                        if not current and count >= 4:
                            return err('A sala chegou ao limite beta de 4 pessoas.')
                        c.execute('INSERT INTO community_voice_presence(community_id,uid,joined,updated) VALUES(?,?,?,?) ON CONFLICT(community_id,uid) DO UPDATE SET joined=excluded.joined,updated=excluded.updated',
                                  (cid, uid, now, now))
                        c.execute('DELETE FROM community_voice_signals WHERE community_id=? AND to_uid=? AND created<?', (cid, uid, now - 600))
                    else:
                        current = c.execute('SELECT 1 FROM community_voice_presence WHERE community_id=? AND uid=? AND updated>=?',
                                            (cid, uid, now - 18)).fetchone()
                        if not current:
                            return err('Entra novamente na sala de voz.')
                        c.execute('UPDATE community_voice_presence SET updated=? WHERE community_id=? AND uid=?', (now, cid, uid))
                    peer_rows = c.execute('SELECT p.uid,u.nome AS nickname FROM community_voice_presence p LEFT JOIN users u ON u.id=p.uid WHERE p.community_id=? AND p.uid<>? AND p.updated>=? ORDER BY p.joined ASC',
                                          (cid, uid, now - 18)).fetchall()
                    peers = [{'id': int(r['uid']), 'nick': str(r['nickname'] or f'Jogador{r["uid"]}')[:24]} for r in peer_rows]
                    if op == 'voice_join':
                        c.execute('DELETE FROM community_voice_signals WHERE community_id=? AND to_uid=?', (cid, uid))
                    signals = []
                    if op == 'voice_state':
                        signal_rows = c.execute('SELECT id,from_uid,kind,payload FROM community_voice_signals WHERE community_id=? AND to_uid=? AND id>? ORDER BY id ASC LIMIT 60',
                                                (cid, uid, last_signal)).fetchall()
                        for r in signal_rows:
                            try:
                                payload = json.loads(r['payload'])
                            except Exception:
                                continue
                            signals.append({'id': int(r['id']), 'from': int(r['from_uid']), 'kind': r['kind'], 'payload': payload})
            return ok(me=uid, peers=peers, signals=signals)

        return err('Operação de comunidade inválida.')
    except pedb.DBError as exc:
        print(f'[community] base de dados indisponível ({type(exc).__name__})', flush=True)
        return handler.send_json(503, {'ok': False, 'erro': 'Comunidades temporariamente indisponíveis.'})
    except Exception as exc:
        print(f'[community] pedido falhou ({type(exc).__name__})', flush=True)
        return handler.send_json(503, {'ok': False, 'erro': 'Não foi possível concluir o pedido. Tenta outra vez.'})


def _cap_nova(c):
    a, b = secrets.randbelow(8) + 2, secrets.randbelow(8) + 2
    if a < b:
        a, b = b, a
    if secrets.randbelow(2):
        q, r = f'{a} + {b}', a + b
    else:
        q, r = f'{a} − {b}', a - b
    cid = secrets.token_urlsafe(12)
    c.execute('INSERT OR REPLACE INTO kv VALUES(?,?)', ('cap:' + cid, json.dumps({'r': r, 'exp': time.time() + 600})))
    return {'id': cid, 'pergunta': f'Quanto é {q}?'}


def _cap_ok(c, d):
    cid = str(d.get('cap_id') or '')[:40]
    row = c.execute('SELECT v FROM kv WHERE k=?', ('cap:' + cid,)).fetchone() if cid else None
    if cid:
        try:
            c.execute('DELETE FROM kv WHERE k=?', ('cap:' + cid,))   # cada captcha é de uso único
        except Exception:
            pass
    if not row:
        return False
    try:
        j = json.loads(row[0])
    except Exception:
        return False
    return j.get('exp', 0) > time.time() and str(j.get('r')) == str(d.get('cap_res', '')).strip()


class H(SimpleHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'   # ligações reutilizadas (keep-alive): menos trabalho por pedido
    disable_nagle_algorithm = True   # TCP_NODELAY: sem os 40 ms de atraso (Nagle + ACK atrasado) em cada resposta

    def do_HEAD(self):
        return self.send_json(405, {'erro': 'Método não suportado'})

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=ROOT, **kw)

    def log_message(self, fmt, *args):
        pass

    def end_headers(self):
        path = self.path.split('?', 1)[0]
        if self.path.startswith('/api/') or path == '/recuperar.html':
            self.send_header('Cache-Control', 'no-store')
        # cabeçalhos de segurança (anti-clickjacking, anti-sniffing, etc.)
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('X-Frame-Options', 'SAMEORIGIN')
        self.send_header('Referrer-Policy', 'no-referrer' if path == '/recuperar.html' else 'strict-origin-when-cross-origin')
        if path == '/recuperar.html':
            self.send_header('X-Robots-Tag', 'noindex, nofollow')
        self.send_header('Permissions-Policy', 'microphone=(self), camera=()')
        super().end_headers()

    # ---------- utilitários ----------
    def send_json(self, code, obj):
        if getattr(self, '_defer', False):   # dentro do cadeado: guarda e envia depois de o largar
            self._out = (code, obj)
            return
        psj = obj.pop('_psj', None) if isinstance(obj, dict) else None
        b = json.dumps(obj, ensure_ascii=False, separators=(',', ':'))
        if psj is not None:   # lista de jogadores já em JSON (cartões em cache): cola no sítio da marca
            b = b.replace(PS_MARCA_J, '"players":' + psj, 1)
        b = b.encode()
        if len(b) > 1400 and 'gzip' in self.headers.get('Accept-Encoding', ''):
            b = gzip.compress(b, 1)   # nível 1: ~3x mais rápido que 4 e só ~8% maior
            self.send_response(code)
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Content-Length', str(len(b)))
            self.end_headers()
            self.wfile.write(b)
            return
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(b)))
        self.end_headers()
        self.wfile.write(b)

    def body(self):
        n = int(self.headers.get('Content-Length') or 0)
        if n > MAX_BODY:
            raise ValueError('Pedido demasiado grande')
        return json.loads(self.rfile.read(n) or b'{}') if n else {}

    def user(self, c, cols='u.*'):
        a = self.headers.get('Authorization', '')
        if not a.startswith('Bearer '):
            return None
        r = c.execute(f'SELECT {cols} FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?', (a[7:],)).fetchone()
        return r

    # ---------- multijogador ----------
    def mp_uid(self):
        a = self.headers.get('Authorization', '')
        if not a.startswith('Bearer '):
            return None
        tok, now = a[7:], time.time()
        hit = TOKC.get(tok)
        if hit and now - hit[2] < 60:
            return hit
        with db() as c:
            r = c.execute('SELECT u.id, u.nome FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token=?', (tok,)).fetchone()
        if not r:
            TOKC.pop(tok, None)
            return None
        TOKC[tok] = (r['id'], r['nome'], now)
        return TOKC[tok]

    def home(self, d):
        who = self.mp_uid()
        if not who:
            return self.send_json(401, {'ok': False, 'erro': 'Sessão inválida. Entra outra vez.'})
        uid, account_name = int(who[0]), str(who[1])
        now = time.time()
        if KICK.get(uid, 0) > now:
            return self.send_json(403, {'ok': False, 'erro': 'Foste expulso(a) da cidade.'})
        op = str(d.get('op') or 'status')[:16]
        try:
            if op == 'status':
                result = _home_run_locked([uid], lambda c: {'ok': True, 'home': _home_snapshot(c, uid, cleanup=True)})
                return self.send_json(200, result)

            if op == 'door':
                is_open = d.get('open') is True
                def set_door(c):
                    user = _home_read_user(c, uid)
                    home_id, identity = _home_active(user.get('save') if user else None)
                    if is_open and not home_id:
                        return {'ok': False, 'erro': 'Precisas de uma casa própria ou arrendada para abrir a porta.'}
                    if is_open:
                        record = {'open': True, 'homeId': home_id, 'identity': identity,
                                  'token': secrets.token_urlsafe(18), 'at': time.time()}
                        c.execute('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)',
                                  (_home_door_key(uid), json.dumps(record, separators=(',', ':'))))
                    else:
                        c.execute('DELETE FROM kv WHERE k=?', (_home_door_key(uid),))
                    _home_invalidate(uid)
                    return {'ok': True, 'home': _home_snapshot(c, uid, user=user, cleanup=True)}
                result = _home_run_locked([uid], set_door)
                return self.send_json(200, result)

            if op == 'list':
                homes = []
                with db() as c:
                    rows = c.execute("SELECT k, v FROM kv WHERE k LIKE 'mp:home:door:%'").fetchall()
                    for row in rows:
                        key = str(row[0])
                        tail = key[len(HOME_DOOR_PREFIX):] if key.startswith(HOME_DOOR_PREFIX) else ''
                        if not tail.isdigit():
                            continue
                        owner = int(tail)
                        if owner == uid:
                            continue
                        user = _home_read_user(c, owner)
                        if not user:
                            continue
                        home = _home_snapshot(c, owner, user=user, cleanup=False)
                        if not home['open'] or not home['hasHome']:
                            continue
                        homes.append(home)
                        if len(homes) >= 50:
                            break
                return self.send_json(200, {'ok': True, 'homes': homes})

            if op == 'visit':
                owner = int(_num(d.get('owner'), 0, 1_000_000_000_000))
                if not owner or owner == uid:
                    return self.send_json(200, {'ok': False, 'erro': 'Escolhe a casa aberta de outro jogador.'})
                def visit(c):
                    user = _home_read_user(c, owner)
                    if not user:
                        return {'ok': False, 'erro': 'Essa casa já não está disponível.'}
                    home = _home_snapshot(c, owner, user=user, cleanup=True)
                    door = _home_read_door(c, owner)
                    if not home['hasHome'] or not home['open'] or not door:
                        return {'ok': False, 'erro': 'A porta já não está aberta.'}
                    ticket = secrets.token_urlsafe(24)
                    record = {'ticket': ticket, 'identity': home['identity'], 'doorToken': door.get('token'),
                              'exp': time.time() + 1800}
                    c.execute('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)',
                              (_home_visit_key(uid, owner), json.dumps(record, separators=(',', ':'))))
                    home['ticket'] = ticket
                    return {'ok': True, 'home': home}
                result = _home_run_locked([uid, owner], visit)
                return self.send_json(200, result)

            if op == 'steal':
                owner = int(_num(d.get('owner'), 0, 1_000_000_000_000))
                item = str(d.get('item') or '')[:32]
                ticket = str(d.get('ticket') or '')[:128]
                if not owner or owner == uid or item not in HOME_FURNITURE or not ticket:
                    return self.send_json(200, {'ok': False, 'erro': 'Pedido de mobília inválido.'})
                with HOME_ACCESS_LOCK:
                    if now - HOME_STEAL_T.get(uid, 0) < .65:
                        return self.send_json(200, {'ok': False, 'erro': 'Espera um instante antes de outra tentativa.'})
                    HOME_STEAL_T[uid] = now
                expected_room = f'casa#{owner}'
                thief_nick = account_name
                with MP_LOCK:
                    st = PLAYERS.get(uid)
                    if (not st or now - st.get('t', 0) > MP_TIMEOUT
                            or _mp_room_base(st.get('room')) != expected_room):
                        return self.send_json(200, {'ok': False, 'erro': 'Entra primeiro na casa aberta.'})
                    thief_nick = str(st.get('nick') or account_name)[:24]

                def steal(c):
                    owner_user, thief_user = _home_read_user(c, owner), _home_read_user(c, uid)
                    if not owner_user or not thief_user or not isinstance(owner_user.get('save'), dict) or not isinstance(thief_user.get('save'), dict):
                        return {'ok': False, 'erro': 'Não foi possível carregar as duas casas.'}
                    owner_save, thief_save = owner_user['save'], thief_user['save']
                    home = _home_snapshot(c, owner, user=owner_user, cleanup=True)
                    door = _home_read_door(c, owner)
                    if not home['hasHome'] or not home['open'] or not door:
                        return {'ok': False, 'erro': 'A porta já não está aberta.'}
                    visit_row = c.execute('SELECT v FROM kv WHERE k=?', (_home_visit_key(uid, owner),)).fetchone()
                    try:
                        visit = json.loads(visit_row[0]) if visit_row and visit_row[0] else {}
                    except Exception:
                        visit = {}
                    if (not visit or visit.get('ticket') != ticket or visit.get('exp', 0) <= time.time()
                            or visit.get('identity') != home['identity'] or visit.get('doorToken') != door.get('token')):
                        return {'ok': False, 'erro': 'A visita expirou. Sai e entra novamente na casa.'}
                    owner_items = _home_items(owner_save.get('moveis'))
                    if item not in owner_items:
                        return {'ok': False, 'erro': 'Essa mobília já não está disponível.'}
                    thief_items, thief_stash = _home_items(thief_save.get('moveis')), _home_items(thief_save.get('moveisRoubo'))
                    if item in thief_items or item in thief_stash:
                        return {'ok': False, 'erro': 'Já tens essa mobília.'}
                    security = _home_security(owner_save)
                    if security and random.random() < security / 100:
                        home['security'] = security
                        return {'ok': False, 'blocked': True, 'security': security, 'home': home}
                    transfer_key = HOME_TRANSFER_PREFIX + secrets.token_hex(16)
                    transfer = {'state': 'pending', 'owner': owner, 'thief': uid, 'item': item, 'created': time.time()}
                    c.execute('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)',
                              (transfer_key, json.dumps(transfer, separators=(',', ':'))))
                    _home_finish_transfer(c, transfer_key, transfer)
                    owner_after = _home_read_user(c, owner)
                    thief_after = _home_read_user(c, uid)
                    home = _home_snapshot(c, owner, user=owner_after, cleanup=False)
                    thief_state = _home_snapshot_for_save(thief_after['save'], uid, thief_after['nome'])
                    return {'ok': True, 'home': home, 'moveis': thief_state['moveis'],
                            'stash': thief_state['stash'], 'rev': thief_state['rev']}

                result = _home_run_locked([uid, owner], steal)
                if result.get('blocked'):
                    with MP_LOCK:
                        _ev(owner, {'t': 'home_attempt', 'de': thief_nick, 'item': item, 'security': int(result.get('security') or 0)})
                elif result.get('ok'):
                    with MP_LOCK:
                        _ev(owner, {'t': 'home_stolen', 'de': thief_nick, 'item': item,
                                    'rev': int((result.get('home') or {}).get('rev') or 0)})
                return self.send_json(200, result)

            return self.send_json(400, {'ok': False, 'erro': 'Operação de casa desconhecida.'})
        except ValueError as e:
            return self.send_json(400, {'ok': False, 'erro': str(e) or 'Pedido inválido.'})
        except Exception as e:
            print(f'[home] {type(e).__name__}: {str(e)[:180]}', flush=True)
            return self.send_json(503, {'ok': False, 'erro': 'A casa está temporariamente indisponível. Tenta outra vez.'})

    def mp(self, p, d):
        self._defer, self._out = True, None
        try:
            self._mp(p, d)
        finally:
            self._defer = False
        if self._out:
            code, obj = self._out
            self._out = None
            self.send_json(code, obj)

    def static_gz(self):
        """serve ficheiros de texto comprimidos (gzip) com cache — o jogo descarrega ~4x mais depressa"""
        path = self.translate_path(self.path.split('?')[0])
        if os.path.isdir(path) and self.path.split('?')[0].endswith('/'):
            path = os.path.join(path, 'index.html')
        if not path.endswith(GZ_EXT) or not os.path.isfile(path) or 'gzip' not in self.headers.get('Accept-Encoding', ''):
            return False
        mt = os.path.getmtime(path)
        hit = GZ.get(path)
        if not hit or hit[0] != mt:
            with open(path, 'rb') as f:
                hit = GZ[path] = (mt, gzip.compress(f.read(), 6))
        etag = f'"{int(mt)}-{len(hit[1])}"'
        if self.headers.get('If-None-Match') == etag:
            self.send_response(304); self.send_header('ETag', etag); self.send_header('Content-Length', '0'); self.end_headers()
            return True
        self.send_response(200)
        self.send_header('Content-Type', self.guess_type(path))
        self.send_header('Content-Encoding', 'gzip')
        self.send_header('Content-Length', str(len(hit[1])))
        self.send_header('Cache-Control', 'public, max-age=300')
        self.send_header('ETag', etag)
        self.end_headers()
        self.wfile.write(hit[1])
        return True

    def _mp(self, p, d):
        who = self.mp_uid()
        if not who:
            return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
        uid, nome_conta = who[0], who[1]
        now = time.time()
        if KICK.get(uid, 0) > now:
            return self.send_json(403, {'erro': f'👑 O Criador expulsou-te da cidade. Volta daqui a {round(KICK[uid] - now)} s.'})
        evs = None
        if p == '/api/mp' and (uid not in GTAG or uid not in ADMC):   # consulta à base de dados FORA do cadeado (não bloqueia os outros)
            try:
                with db() as c:
                    if uid not in GTAG:
                        _gtag(c, uid)
                    if uid not in ADMC:
                        r = c.execute('SELECT adm FROM users WHERE id=?', (uid,)).fetchone()
                        ADMC[uid] = 1 if (r and r['adm']) else 0
            except pedb.DBError:
                pass
        if CLUSTER and p == '/api/mp' and uid not in PLAYERS and now - EVCHK.get(uid, 0) > 3:
            EVCHK[uid] = now   # acabou de chegar a este nó: recolhe o que outros nós lhe deixaram
            try:
                with db() as c:
                    rs = c.execute('SELECT id, e FROM evq WHERE uid=? ORDER BY id LIMIT 20', (uid,)).fetchall()
                    if rs:
                        c.execute('DELETE FROM evq WHERE uid=? AND id<=?', (uid, rs[-1][0]))
                        evs = [json.loads(r[1]) for r in rs]
            except Exception:
                evs = None
        if p == '/api/social' and str(d.get('op') or '') == 'perfil':
            return self.perfil(uid, int(_num(d.get('fid'), 0, 1e12)), now)
        home_room_owner, home_room_allowed = 0, False
        if p == '/api/mp':
            hinted_room = _mp_room(d.get('room'), bool(ADMC.get(uid)))
            hinted_match = re.fullmatch(r'casa#([1-9][0-9]*)', _mp_room_base(hinted_room))
            if hinted_match:
                home_room_owner = int(hinted_match.group(1))
                home_room_allowed = (home_room_owner == int(uid) or
                                     (_home_access_open(home_room_owner, now) and
                                      _home_visit_valid(uid, home_room_owner, d.get('homeTicket'), now)))
        with MP_LOCK:
            _expire(now)
            if evs:
                EVQ.setdefault(uid, []).extend(evs)
            if p == '/api/mp':
                raw = str(d.get('nick') or nome_conta)[:24]
                if NICKC.get(uid, (None,))[0] != raw:
                    ok_n, _ = validar_nome(raw)
                    if ok_n:
                        NICKC[uid] = (raw, limpar_nome(raw))
                    else:
                        ok_c, _ = validar_nome(nome_conta)
                        NICKC[uid] = (raw, limpar_nome(nome_conta) if ok_c else f'Jogador{uid}')
                nick = NICKC[uid][1]
                is_admin = bool(ADMC.get(uid))
                room = _mp_room(d.get('room'), is_admin)
                home_denied = False
                base_room = _mp_room_base(room)
                if base_room.startswith('casa#'):
                    match = re.fullmatch(r'casa#([1-9][0-9]*)', base_room)
                    province = room.rsplit('@', 1)[1] if '@' in room else MP_ACTIVE_PROVINCE
                    allowed = bool(match)
                    if match:
                        room_owner = int(match.group(1))
                        allowed = (room_owner == int(uid) or
                                   (home_room_owner == room_owner and home_room_allowed))
                        if allowed:
                            room = f'casa#{room_owner}@{province}'
                    if not allowed:
                        room = f'rua@{province}'
                        home_denied = True
                st = PLAYERS.get(uid)
                if not st:
                    s0 = _shard(int(_num(d.get('sh'), 0, 99)))
                    if CLUSTER and _owner(s0) != NODE:   # essa cidade vive noutro nó: o cliente volta a pedir com ?sh=
                        return self.send_json(200, {'move': s0, 'me': uid})
                    st = PLAYERS[uid] = {'id': uid, 'cfg': None, 'cv': None, 'sh': s0}
                    _sys(f'{nick} entrou na cidade', st['sh'])
                elif d.get('sh') and int(_num(d.get('sh'), 0, 99)) != st['sh']:
                    novo = _shard(int(_num(d.get('sh'), 0, 99)))
                    if CLUSTER and novo != st['sh'] and _owner(novo) != NODE:
                        PLAYERS.pop(uid, None)
                        _sys(f'{nick} mudou-se para Luanda {novo}', st['sh'])
                        return self.send_json(200, {'move': novo, 'me': uid})
                    if novo != st['sh']:
                        _sys(f'{nick} mudou-se para Luanda {novo}', st['sh'])
                        st['sh'] = novo
                        _sys(f'{nick} chegou de outra cidade', novo)
                cfg = d.get('cfg')
                if isinstance(cfg, dict):
                    cj = json.dumps(cfg, sort_keys=True)
                    if len(cj) < 6000:
                        st['cfg'] = cfg
                        st['cv'] = hashlib.md5(cj.encode()).hexdigest()[:10]
                if 'kz' in d:
                    _batota(uid, nick, d.get('kz'), now)
                    st['kz'] = max(0, KZH[uid][1])
                x, z = _mp_position(room, d.get('x'), d.get('z'))
                emote = (str(d.get('em') or '')[:12] if d.get('em') else None)
                st.update({'nick': nick, 'room': room,
                           'x': x, 'z': z,
                           'yaw': round(_num(d.get('yaw'), -100, 100), 3), 'mv': int(_num(d.get('mv'), 0, 2)),
                           'em': emote, 't': now})
                if emote in TREND_EMOTE_NAMES:
                    seen_emotes = st.setdefault('trendEmotes', {})
                    seen_emotes[emote] = {'t': now, 'room': room, 'x': x, 'z': z}
                # identidade anti-multiconta: aparelho + hash do IP (grava só quando muda)
                dv = str(d.get('dv') or '')[:32]
                iph = _iph(self)
                if IDENTC.get(uid) != (dv, iph):
                    try:
                        with db() as c2:
                            _ident_note(self, c2, uid, dv, now)
                    except Exception:
                        pass
                st['ch'] = str(d.get('ch') or '')[:24]
                st['pol'] = bool(d.get('pol'))
                st['job'] = re.sub(r'[^\w À-ÿ()-]', '', str(d.get('job') or ''))[:28]
                cr = _crim(uid, now)
                if cr['cad'] > now:
                    st['pol'] = False
                if uid in GTAG:
                    gt = GTAG[uid]
                else:
                    with db() as c:
                        gt = _gtag(c, uid)
                st['gt'] = gt[0] if gt else None
                st['adm'] = ADMC.get(uid) or None   # a coroa de administrador aparece na cidade
                st['wl'] = cr['wl']
                st['cad'] = cr['cad'] > now
                if NODE == 1:
                    _pol_tick(now)
                vh = d.get('vh')
                st['vh'] = re.sub(r'[^a-z0-9#:]', '', str(vh).lower())[:24] if vh else None
                if ADMC.get(uid):   # 👑 modo invisível: o Criador some da vista dos outros
                    st['inv'] = 1 if d.get('inv') else None
                mu = d.get('mu')
                st['mu'] = [int(_num(mu[0], 0, 50)), round(_num(mu[1], 0, 900), 1)] if isinstance(mu, list) and len(mu) == 2 else None
                _cartao(st)
                since = int(_num(d.get('since'), 0, 1e12))
                room, sh = st['room'], st['sh']
                is_street = _mp_is_street(room)
                need = set(int(_num(i, 0, 1e12)) for i in (d.get('need') or [])[:10]) if isinstance(d.get('need'), list) else set()
                full = not d.get('cv')   # clientes antigos recebem sempre a aparência completa
                v2 = VIEW * VIEW
                near = []
                for o in PLAYERS.values():
                    if o['id'] == uid or o['room'] != room or o.get('sh') != sh or not o.get('cfg'):
                        continue
                    if o.get('inv') and not ADMC.get(uid):   # o Criador invisível não aparece para os outros
                        continue
                    dd = (o['x'] - st['x']) ** 2 + (o['z'] - st['z']) ** 2
                    if is_street and dd > v2:
                        continue
                    near.append((dd, o))
                near.sort(key=lambda t: t[0])
                ps = []   # cartões JSON já prontos (com a aparência só para quem precisa)
                for dd, o in near[:MAX_PS]:
                    if '_pj' not in o:
                        _cartao(o)
                    ps.append(o['_pjc'] if (full or o['id'] in need) else o['_pj'])
                psj = '[' + ','.join(ps) + ']'
                def ve(m):  # mensagens "perto" só chegam a quem está a menos de PERTO metros
                    if m.get('_sh') and m['_sh'] != sh:
                        return False   # cada cidade paralela tem o seu chat
                    if m.get('sc') == 'grupo':
                        return bool(gt) and m.get('_g') == gt[1]
                    if m.get('sc') == 'sala':   # mensagens de sala: mesma sala (interior) ou perto, na rua
                        return m['uid'] == uid or (m['room'] == room and (not is_street or (m['_x'] - st['x']) ** 2 + (m['_z'] - st['z']) ** 2 <= PERTO ** 2))
                    if m.get('sc') != 'perto' or m['uid'] == uid:
                        return True
                    return m['room'] == room and (m['_x'] - st['x']) ** 2 + (m['_z'] - st['z']) ** 2 <= PERTO ** 2
                pool = [m for m in CHAT if m['id'] > since] if since else list(CHAT)
                chat = [{k: v for k, v in m.items() if k[0] != '_'} for m in pool if ve(m)][-40 if since else -15:]
                A = _agg(now)
                chs = A['chs']
                shc = CL['sh'] if CLUSTER and CL['sh'] else A['sh']
                el = CL['pol'] if CLUSTER and NODE != 1 and CL['pol'] else {'ronda': POL['ronda'], 'fim': POL['fim'], 'n': len(POL['cands'])}
                ds = int(_num(d.get('dsince'), 0, 1e12))
                ded = [x for x in DED if x['id'] > ds][-20:] if ds else list(DED)[-12:]
                return self.send_json(200, {'me': uid, 'nick': nick, 'online': max(len(PLAYERS), CL['online']) if CLUSTER else len(PLAYERS), 'players': PS_MARCA, '_psj': psj, 'sh': sh, 'shOn': A['sh'].get(sh, 1),
                                            'shards': sorted(shc.items())[:30], 'shCap': SHARD_CAP, 'needCfg': not st.get('cfg'), 'sus': uid in SUS,
                                            'homeDenied': bool(home_denied),
                                            'chat': chat, 'mute': max(0, round(MUTE.get(uid, 0) - now)),
                                            'srv': now, 'pm': POLL_MUL, 'chs': chs, 'ded': ded, 'adsV': ADS_V[0],
                                            'wl': cr['wl'], 'cad': max(0, round(cr['cad'] - now)), 'ev': EVQ.pop(uid, []),
                                            'gov': GOV[0], 'polOn': A['pol'],
                                            'eleicao': {'ronda': el['ronda'], 'fim': max(0, round(el['fim'] - now)), 'n': el['n']},
                                            'all': [{k: o.get(k) for k in ('id', 'nick', 'room', 'job', 'wl', 'pol', 'gt', 'cad', 'vh', 'x', 'z')}
                                                    for o in PLAYERS.values() if o.get('sh') == sh and (not o.get('inv') or ADMC.get(uid))][:200] if d.get('all') else None,
                                            'wx': WX['modo'] if WX['fim'] > now else 'auto'})
            nick = NICKC.get(uid, (None, nome_conta))[1]
            st = PLAYERS.get(uid)
            if p in ('/api/crime', '/api/prender', '/api/fianca', '/api/amigos', '/api/grupo', '/api/pol', '/api/social'):
                return self.vida(p, d, uid, nick, st, now)
            if p == '/api/ads/new':
                if MUTE.get(uid, 0) > now:
                    return self.send_json(200, {'ok': False, 'erro': f'Estás silenciado(a) por mais {round(MUTE[uid] - now)} s.'})
                if now - LASTAD.get(uid, 0) < 45:
                    return self.send_json(200, {'ok': False, 'erro': f'Espera {round(45 - (now - LASTAD[uid]))} s para publicar outro anúncio.'})
                fmt = str(d.get('fmt') or 'poster')
                if fmt not in AD_FMT:
                    return self.send_json(200, {'ok': False, 'erro': 'Formato inválido.'})
                campos = {}
                bad = []
                for k, mx in (('t', 28), ('s', 60), ('cta', 24), ('marca', 24)):
                    raw = str(d.get(k) or '').strip()[:mx]
                    limpo, hits, bloq, motivo = filtrar(raw) if raw else ('', 0, False, '')
                    if hits or bloq:
                        bad.append(motivo or 'ofensa')
                    campos[k] = limpo
                if bad:
                    s_ = [t for t in STRIKES.get(uid, []) if now - t < 300] + [now]; STRIKES[uid] = s_
                    if len(s_) >= 3:
                        MUTE[uid] = now + 90; STRIKES[uid] = []
                    return self.send_json(200, {'ok': False, 'erro': 'A agência recusou o anúncio: linguagem ofensiva, links ou contactos não são permitidos.'})
                if not campos['t']:
                    return self.send_json(200, {'ok': False, 'erro': 'O anúncio precisa de um título.'})
                with db() as c:
                    n = c.execute('SELECT COUNT(*) FROM ads WHERE uid=? AND exp>?', (uid, now)).fetchone()[0]
                    if n >= 4:
                        return self.send_json(200, {'ok': False, 'erro': 'Já tens 4 anúncios no ar. Espera que algum termine.'})
                    campos.update({'fmt': fmt, 'tpl': re.sub(r'[^a-z0-9]', '', str(d.get('tpl') or 'classico'))[:16],
                                   'cor': re.sub(r'[^#0-9a-fA-F]', '', str(d.get('cor') or '#c8102e'))[:7],
                                   'ico': re.sub(r'[^a-z0-9_]', '', str(d.get('ico') or 'megaphone'))[:20],
                                   'cat': re.sub(r'[^a-z]', '', str(d.get('cat') or 'pessoal'))[:12]})
                    nick = NICKC.get(uid, (None, nome_conta))[1]
                    cur = c.execute('INSERT INTO ads(uid,nick,data,criado,exp) VALUES(?,?,?,?,?)', (uid, nick, json.dumps(campos), now, now + AD_FMT[fmt][0]))
                    aid = cur.lastrowid
                LASTAD[uid] = now
                ADS_V[0] = max(ADS_V[0] + 1, aid or 0)
                _gsys(f'{nick} publicou um anúncio: “{campos["t"]}”')
                campos.update({'id': aid, 'nick': nick, 'exp': now + AD_FMT[fmt][0], 'criado': now})
                return self.send_json(200, {'ok': True, 'ad': campos})
            if p == '/api/ded':
                if MUTE.get(uid, 0) > now:
                    return self.send_json(200, {'ok': False, 'erro': f'Estás silenciado(a) por mais {round(MUTE[uid] - now)} s.'})
                if now - LASTDED.get(uid, 0) < 30:
                    return self.send_json(200, {'ok': False, 'erro': f'Espera {round(30 - (now - LASTDED[uid]))} s para fazer outra dedicatória.'})
                ch = str(d.get('ch') or '')[:24]
                para, hp, bp, _ = filtrar(str(d.get('para') or '')[:30])
                txt, ht, bt, motivo = filtrar(str(d.get('txt') or '')[:100])
                if hp or ht or bp or bt or not para or not ch:
                    if hp or ht:
                        s_ = [t for t in STRIKES.get(uid, []) if now - t < 300] + [now]; STRIKES[uid] = s_
                        if len(s_) >= 3:
                            MUTE[uid] = now + 90; STRIKES[uid] = []
                    return self.send_json(200, {'ok': False, 'erro': 'A rádio recusou a dedicatória: ' + (motivo if (bt and motivo and motivo != 'vazio') else 'linguagem ofensiva ou campos vazios.')})
                LASTDED[uid] = now
                DSEQ[0] += 1
                x = {'id': DSEQ[0], 'ch': ch, 'nick': NICKC.get(uid, (None, nome_conta))[1], 'para': para, 'txt': txt, 't': now}
                DED.append(x)
                return self.send_json(200, {'ok': True, 'ded': x})
            # ----- enviar mensagem -----
            if MUTE.get(uid, 0) > now:
                return self.send_json(200, {'ok': False, 'erro': f'Estás silenciado(a) por mais {round(MUTE[uid] - now)} s por linguagem ofensiva.', 'mute': round(MUTE[uid] - now)})
            txt = str(d.get('txt') or '')
            last = LASTMSG.get(uid)
            if last and now - last[1] < 1.2:
                return self.send_json(200, {'ok': False, 'erro': 'Calma! Espera um segundo entre mensagens.'})
            limpo, hits, bloq, motivo = filtrar(txt)
            if not bloq and last and last[0] == limpo.lower() and now - last[1] < 30:
                rep = last[2] + 1
                if rep >= 2:
                    return self.send_json(200, {'ok': False, 'erro': 'Não repitas a mesma mensagem (spam).'})
            else:
                rep = 0
            aviso = None
            if hits:
                s = [t for t in STRIKES.get(uid, []) if now - t < 300] + [now]
                STRIKES[uid] = s
                if len(s) >= 3:
                    MUTE[uid] = now + 90; STRIKES[uid] = []
                    return self.send_json(200, {'ok': False, 'erro': 'Foste silenciado(a) durante 90 s por linguagem ofensiva.', 'mute': 90})
                aviso = f'Linguagem ofensiva filtrada. Aviso {len(s)}/3: à terceira ficas silenciado(a).'
            if bloq:
                return self.send_json(200, {'ok': False, 'erro': motivo if motivo != 'vazio' else 'Mensagem vazia.', 'aviso': aviso})
            LASTMSG[uid] = (limpo.lower(), now, rep)
            st = PLAYERS.get(uid)
            nick = NICKC.get(uid, (None, nome_conta))[1]
            SEQ[0] += 1
            sc = d.get('scope') if d.get('scope') in ('perto', 'grupo') else 'todos'
            gt = GTAG.get(uid)
            if sc == 'grupo' and not gt:
                return self.send_json(200, {'ok': False, 'erro': 'Não pertences a nenhum grupo. Cria ou entra num grupo no painel Cidade.'})
            m = {'id': SEQ[0], 'uid': uid, 'nick': (f'[{gt[0]}] ' if sc == 'grupo' else '') + nick, 'txt': limpo, 'room': st['room'] if st else 'rua', 't': now, 'sc': sc,
                 '_x': st['x'] if st else 0, '_z': st['z'] if st else 0, '_g': gt[1] if gt else None, '_sh': (st.get('sh') if st and sc != 'grupo' else None)}
            CHAT.append(m)
            ouv = sum(1 for o in PLAYERS.values() if o['id'] != uid and st and o.get('sh') == st.get('sh') and o['room'] == st['room'] and (o['x'] - st['x']) ** 2 + (o['z'] - st['z']) ** 2 <= PERTO ** 2) if sc == 'perto' else None
            return self.send_json(200, {'ok': True, 'msg': {k: v for k, v in m.items() if k[0] != '_'}, 'aviso': aviso, 'ouvintes': ouv})

    # ---------- perfil público de um jogador ----------
    def perfil(self, uid, fid, now):
        if not fid:
            return self.send_json(200, {'ok': False, 'erro': 'Jogador(a) inválido(a).'})
        hit = PFC.get(fid)
        try:
            with db() as c:
                r = c.execute('SELECT id, nome, criado, adulto FROM users WHERE id=?', (fid,)).fetchone()
                if not r:
                    return self.send_json(200, {'ok': False, 'erro': 'Jogador(a) não encontrado(a).'})
                if not hit or now - hit[0] > 20:
                    sv = c.execute('SELECT save FROM users WHERE id=?', (fid,)).fetchone()
                    hit = PFC[fid] = (now, _pf_extract(sv[0] if sv else None))
                    if len(PFC) > 5000:
                        for k in sorted(PFC, key=lambda k: PFC[k][0])[:1000]:
                            PFC.pop(k, None)
                rp = _rep_get(c, fid)
                nam = c.execute('SELECT COUNT(*) FROM amigos WHERE uid=? AND ok=1', (fid,)).fetchone()[0]
                eu = c.execute('SELECT ok FROM amigos WHERE uid=? AND fid=?', (uid, fid)).fetchone()
                ele = c.execute('SELECT ok FROM amigos WHERE uid=? AND fid=?', (fid, uid)).fetchone()
                rel = 'amigos' if (eu and eu[0]) else 'enviado' if eu else 'pedido' if ele else 'nada'
                gm = c.execute('SELECT g.nome, g.tag, g.tipo, m.cargo FROM membros m JOIN grupos g ON g.id=m.gid WHERE m.uid=?', (fid,)).fetchone()
                nome = _nome(c, fid)
        except pedb.DBError:
            return self.send_json(200, {'ok': False, 'erro': 'Servidor ocupado, tenta outra vez.'})
        o = PLAYERS.get(fid)
        out = {'ok': True, 'id': fid, 'nick': nome, 'desde': r[2], 'adulto': bool(r[3]), 'on': bool(o) or fid in CL['on'],
               'room': o.get('room') if o else None, 'job': o.get('job') if o else None, 'wl': o.get('wl', 0) if o else 0, 'pol': bool(o and o.get('pol')),
               'sh': o.get('sh') if o else None, 'rep': int(rp.get('n') or 0), 'deiRep': rp.get('by', {}).get(str(uid)) == time.strftime('%Y-%m-%d'),
               'amigos': nam, 'rel': rel, 'eu': fid == uid,
               'grupo': {'nome': gm[0], 'tag': gm[1], 'tipo': gm[2], 'cargo': gm[3]} if gm else None, 'vida': hit[1]}
        return self.send_json(200, out)

    # ---------- vida real ----------
    def vida(self, p, d, uid, nick, st, now):
        J = lambda o: self.send_json(200, o)
        E = lambda t: self.send_json(200, {'ok': False, 'erro': t})
        cr = _crim(uid, now)
        if p == '/api/crime':
            if ADMC.get(uid):
                return E('👑 O Criador não precisa de crime — tens kumbu infinito.')
            if not st or st.get('room') is None:
                return E('Entra na cidade primeiro.')
            if cr['cad'] > now:
                return E(f'Estás preso(a)! Faltam {round(cr["cad"] - now)} s.')
            if st.get('pol'):
                return E('Um(a) agente em serviço não pode cometer crimes. Sai de serviço primeiro.')
            if now - LASTCRIME.get(uid, 0) < 8:
                return E(f'Calma! A cidade está atenta. Espera {round(8 - (now - LASTCRIME[uid]))} s.')
            tipo = str(d.get('tipo') or '')
            if tipo not in CRIME_T:
                return E('Crime desconhecido.')
            stars, pok, lo, hi, pnpc, tnome = CRIME_T[tipo]
            alvo, aid = None, 0
            if tipo in ('carteira', 'assalto'):
                aid = int(_num(d.get('alvo'), 0, 1e12))
                alvo = PLAYERS.get(aid)
                if not alvo or aid == uid or alvo.get('sh') != st.get('sh') or alvo['room'] != st['room'] or _d2(alvo, st) > 4.5 ** 2:
                    return E('A vítima tem de estar mesmo ao teu lado (menos de 4 m).')
                if CRIM.get(aid, {}).get('cad', 0) > now:
                    return E('Essa pessoa está presa.')
                if alvo.get('pol'):
                    return E('Não podes assaltar um(a) agente da polícia em serviço.')
            LASTCRIME[uid] = now
            pols = [o for o in PLAYERS.values() if o.get('pol') and o['id'] != uid and o.get('sh') == st.get('sh')]
            perto = [o for o in pols if o['room'] == st['room'] and _d2(o, st) < 30 ** 2]
            ok = random.random() < pok - (.25 if perto else 0)
            cr['wl'] = min(5, cr['wl'] + stars + (0 if ok else 1))
            cr['wlT'] = now
            seg = bool(GOV[0] and GOV[0].get('orc') == 'seguranca')
            pn = (pnpc + cr['wl'] * .04 + (.1 if seg else 0)) * (.35 if pols else 1)
            preso = random.random() < pn
            v = random.randint(lo, hi) if ok else 0
            if alvo:
                devA, ipA = _ident_mem(uid); devB, ipB = _ident_mem(aid)
                if devA and devB and devA == devB:
                    return E('Sem efeito: essa conta pertence ao mesmo aparelho.')
                if ipA and ipB and ipA == ipB:
                    v = min(v, 5000)   # mesma rede (família/café): saque simbólico
                v = min(v, int(alvo.get('kz', v)))   # não se rouba dinheiro que a vítima não tem
                _ev(aid, {'t': 'roubado' if ok else 'tentativa', 'de': nick, 'id': uid, 'v': v, 'tipo': tipo})
            secs, wl0 = 0, cr['wl']
            if preso:
                secs = CAD_POR_WL * cr['wl']
                cr['cad'] = now + secs
                cr['wl'] = 0
                _sys(f'🚔 A polícia apanhou {nick} em flagrante ({tnome}).', st.get('sh'))
            else:
                for o in pols:
                    _ev(o['id'], {'t': 'alerta', 'de': nick, 'id': uid, 'tipo': tipo, 'tn': tnome, 'wl': cr['wl'], 'x': st['x'], 'z': st['z'], 'room': st['room']})
            if v > 0 and (not alvo or not alvo.get('adm')):   # crimes contra a cidade não têm vítima; o Criador não pode ser roubado
                if alvo:
                    alvo['kz'] = max(0, int(_num(alvo.get('kz'), 0, 1e15)) - v)
                st['kz'] = min(1e15, int(_num(st.get('kz'), 0, 1e15)) + v)
            return J({'ok': True, 'sucesso': ok, 'v': v, 'wl': cr['wl'], 'wl0': wl0, 'preso': preso, 'secs': secs,
                      'pol': len(pols), 'perto': len(perto), 'seg': seg, 'vitima': alvo['nick'] if alvo else None})
        if p == '/api/prender':
            if not st or not st.get('pol'):
                return E('Só agentes em serviço podem prender.')
            aid = int(_num(d.get('alvo'), 0, 1e12))
            alvo, ca = PLAYERS.get(aid), CRIM.get(aid)
            if not alvo or alvo.get('sh') != st.get('sh') or alvo['room'] != st['room'] or _d2(alvo, st) > 5 ** 2:
                return E('Tens de estar ao lado do suspeito (menos de 5 m).')
            if ca:
                _crim(aid, now)
            if ca and ca['cad'] > now:
                return E('Essa pessoa já está presa.')
            if not ca or ca['wl'] <= 0:
                return E('Esta pessoa não é procurada. Prender inocentes é abuso de poder!')
            if alvo.get('adm') or ADMC.get(aid):
                return E('👑 O Criador não pode ser preso.')
            wl = ca['wl']
            secs = CAD_POR_WL * wl
            ca['cad'] = now + secs
            ca['wl'] = 0
            _ev(aid, {'t': 'preso', 'por': nick, 's': secs, 'wl': wl})
            _sys(f'🚔 {nick} prendeu {alvo["nick"]} ({wl} estrela(s) de procurado).', st.get('sh'))
            return J({'ok': True, 'wl': wl, 'premio': 15000 * wl, 'secs': secs, 'nick': alvo['nick']})
        if p == '/api/fianca':
            cr['cad'] = 0
            return J({'ok': True})
        if p == '/api/social':
            op = str(d.get('op') or '')
            fid = int(_num(d.get('fid'), 0, 1e12))
            if not fid or fid == uid:
                return E('Jogador(a) inválido(a).')
            on = fid in PLAYERS or fid in CL['on']
            if op == 'bloq_info':
                return J({'ok': True})
            if op == 'denuncia':
                rs = REPORTS.setdefault(fid, {})
                rs[uid] = now
                for k in [k for k, t in rs.items() if now - t > 600]:
                    rs.pop(k, None)
                motivo = re.sub(r'[^\w À-ÿ,.!?-]', '', str(d.get('motivo') or ''))[:60]
                try:
                    with open(os.path.join(DATA, 'denuncias.log'), 'a', encoding='utf-8') as f:
                        f.write(f'{time.strftime("%Y-%m-%d %H:%M:%S")}\t{uid}\t{nick}\t->\t{fid}\t{motivo}\n')
                except Exception:
                    pass
                if len(rs) >= 3:
                    MUTE[fid] = max(MUTE.get(fid, 0), now + 300)
                    REPORTS[fid] = {}
                return J({'ok': True})
            if not on:
                return E('Essa pessoa não está online agora.')
            if op == 'acao':
                a = str(d.get('a') or '')
                if a not in SOC_ACOES:
                    return E('Ação inválida.')
                k = (uid, fid, a)
                if now - SOCT.get(k, 0) < (10 if a != 'respeito' else 3):
                    return E('Calma! Espera uns segundos antes de repetir.')
                SOCT[k] = now
                if len(SOCT) > 50000:
                    for kk in [kk for kk, t in SOCT.items() if now - t > 120]:
                        SOCT.pop(kk, None)
                extra = {}
                if a == 'respeito':
                    hoje = time.strftime('%Y-%m-%d')
                    with db() as c:
                        rp = _rep_get(c, fid)
                        by = rp.get('by') or {}
                        if by.get(str(uid)) == hoje:
                            return E('Já deste respeito a esta pessoa hoje. Volta amanhã.')
                        by[str(uid)] = hoje
                        if len(by) > 400:
                            by = dict(sorted(by.items(), key=lambda t: t[1])[-300:])
                        rp = {'n': int(rp.get('n') or 0) + 1, 'by': by}
                        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'rep:{fid}', json.dumps(rp)))
                    extra['rep'] = rp['n']
                    PFC.pop(fid, None)
                _ev(fid, dict({'t': 'social', 'a': a, 'de': nick, 'id': uid}, **extra))
                return J(dict({'ok': True}, **extra))
            if op == 'kz':
                v = int(_num(d.get('v'), 0, KZ_MAX))
                if v < 100:
                    return E(f'Podes enviar entre 100 Kz e {KZ_MAX:,} Kz de cada vez.'.replace(',', ' '))
                if uid in SUS:
                    return E('A tua conta está em revisão: transferências bloqueadas.')
                ferr = _funil_check(uid, fid, v, now)
                if ferr:
                    return E(ferr)
                tem = KZH.get(uid, (0, 0))[1]
                if v > tem:
                    return E('Não tens esse dinheiro na carteira.')
                dia = time.strftime('%Y-%m-%d')
                dd_ = KZDAY.get(uid)
                tot = dd_[1] if dd_ and dd_[0] == dia else 0
                if tot + v > KZ_DIA:
                    return E(f'Limite diário de transferências: {KZ_DIA:,} Kz.'.replace(',', ' '))
                KZDAY[uid] = (dia, tot + v)
                _funil_book(uid, fid, v)   # só conta transferências que aconteceram
                KZH[uid] = (now, tem - v)
                if fid in KZH:
                    KZH[fid] = (KZH[fid][0], KZH[fid][1] + v)   # o salto na carteira de quem recebe não conta como batota
                _ev(fid, {'t': 'kz', 'v': v, 'de': nick, 'id': uid})
                return J({'ok': True, 'v': v})
            if op == 'presente':
                g = str(d.get('g') or '')
                if g not in PRESENTES:
                    return E('Presente inválido.')
                if now - SOCT.get((uid, fid, 'pr'), 0) < 8:
                    return E('Calma! Espera uns segundos antes de oferecer outro presente.')
                SOCT[(uid, fid, 'pr')] = now
                _ev(fid, {'t': 'presente', 'g': g, 'de': nick, 'id': uid})
                return J({'ok': True})
            if op in ('emp_conv', 'emp_ok', 'emp_nao'):
                if op == 'emp_conv':
                    if now - SOCT.get((uid, fid, 'emp'), 0) < 30:
                        return E('Já convidaste esta pessoa há pouco.')
                    SOCT[(uid, fid, 'emp')] = now
                emp = re.sub(r'[^\w À-ÿ&.,()-]', '', str(d.get('emp') or ''))[:40] or 'a minha empresa'
                _ev(fid, {'t': op, 'de': nick, 'id': uid, 'emp': emp, 'sal': int(_num(d.get('sal'), 0, 2e7))})
                return J({'ok': True})
            if op == 'desafio':
                tp = str(d.get('tipo') or '')
                if tp not in DESAFIOS:
                    return E('Desafio inválido.')
                ap = int(_num(d.get('aposta'), 0, 1_000_000))
                if ap and KZH.get(uid, (0, 0))[1] < ap:
                    return E('Não tens dinheiro para essa aposta.')
                if ap:
                    ferr = _funil_check(uid, fid, ap, now)
                    if ferr:
                        return E(ferr)
                if now - SOCT.get((uid, fid, 'des'), 0) < 20:
                    return E('Já desafiaste esta pessoa há pouco. Espera pela resposta.')
                SOCT[(uid, fid, 'des')] = now
                DESP[(uid, fid)] = {'t': now, 'tipo': tp, 'ap': ap, 'st': int(_num(d.get('st'), 0, 100)), 'nick': nick}
                if len(DESP) > 20000:
                    for k in [k for k, v in DESP.items() if now - v['t'] > 300]:
                        DESP.pop(k, None)
                _ev(fid, {'t': 'desafio', 'tipo': tp, 'aposta': ap, 'de': nick, 'id': uid})
                return J({'ok': True})
            if op in ('desafio_ok', 'desafio_nao'):
                ds = DESP.pop((fid, uid), None)
                if not ds or now - ds['t'] > 300:
                    return E('Esse desafio já expirou.')
                if op == 'desafio_nao':
                    _ev(fid, {'t': 'desafio_nao', 'de': nick, 'id': uid, 'tipo': ds['tipo']})
                    return J({'ok': True})
                ap = ds['ap']
                if ap and (KZH.get(uid, (0, 0))[1] < ap or KZH.get(fid, (0, 0))[1] < ap):
                    _ev(fid, {'t': 'desafio_nao', 'de': nick, 'id': uid, 'tipo': ds['tipo'], 'sem': 1})
                    return E('Alguém já não tem dinheiro para a aposta. O desafio foi cancelado.')
                meu = int(_num(d.get('st'), 0, 100))
                pa = max(.12, min(.88, .5 + (ds['st'] - meu) / 220))   # probabilidade de o desafiante ganhar
                ganhou_a = random.random() < pa
                if ap:
                    ferr = _funil_check(fid, uid, ap, now) or _funil_check(uid, fid, ap, now)
                    if ferr:
                        return E(ferr)
                    a0, b0 = KZH.get(fid, (now, 0)), KZH.get(uid, (now, 0))
                    KZH[fid] = (a0[0], a0[1] + (ap if ganhou_a else -ap))
                    KZH[uid] = (b0[0], b0[1] + (-ap if ganhou_a else ap))
                    _funil_book(uid, fid, ap) if ganhou_a else _funil_book(fid, uid, ap)
                sa, sb = ds['st'], meu
                _ev(fid, {'t': 'desafio_res', 'win': ganhou_a, 'v': ap, 'tipo': ds['tipo'], 'vs': nick, 'id': uid, 'eu': sa, 'ele': sb})
                return J({'ok': True, 'win': not ganhou_a, 'v': ap, 'tipo': ds['tipo'], 'vs': ds['nick'], 'eu': sb, 'ele': sa})
            if op == 'grupo_conv':
                gt = GTAG.get(uid)
                if not gt:
                    return E('Não pertences a nenhum grupo.')
                if now - SOCT.get((uid, fid, 'gc'), 0) < 30:
                    return E('Já convidaste esta pessoa há pouco.')
                SOCT[(uid, fid, 'gc')] = now
                _ev(fid, {'t': 'grupo_conv', 'de': nick, 'id': uid, 'gid': gt[1], 'tag': gt[0]})
                return J({'ok': True})
            if op in ('namoro', 'namoro_ok', 'namoro_nao', 'namoro_fim', 'casou'):
                info = d.get('info') if isinstance(d.get('info'), dict) else {}
                info = {'idade': int(_num(info.get('idade'), 0, 130)), 'g': 'F' if info.get('g') == 'F' else 'M', 'cls': int(_num(info.get('cls'), 0, 5)),
                        'job': re.sub(r'[^\w À-ÿ()-]', '', str(info.get('job') or ''))[:30] or None}
                if op in ('namoro', 'namoro_ok'):
                    with db() as c:
                        ad = c.execute('SELECT adulto FROM users WHERE id IN (?, ?)', (uid, fid)).fetchall()
                    if len(ad) < 2 or not all(x[0] for x in ad):
                        return E('Namoros só entre contas +18.')
                if op == 'namoro':
                    if now - SOCT.get((uid, fid, 'nam'), 0) < 60:
                        return E('Já fizeste o pedido. Espera pela resposta.')
                    SOCT[(uid, fid, 'nam')] = now
                    NAMP[(uid, fid)] = {'t': now, 'info': info}
                    _ev(fid, {'t': 'namoro', 'de': nick, 'id': uid, 'info': info})
                    return J({'ok': True})
                if op in ('namoro_ok', 'namoro_nao'):
                    pend = NAMP.pop((fid, uid), None)
                    if not pend or now - pend['t'] > 900:
                        return E('Esse pedido já expirou.')
                    _ev(fid, {'t': op, 'de': nick, 'id': uid, 'info': info})
                    return J({'ok': True, 'info': pend['info']})
                _ev(fid, {'t': op, 'de': nick, 'id': uid})
                return J({'ok': True})
            return E('Operação inválida.')
        if p == '/api/amigos':
            op = str(d.get('op') or 'list')
            with db() as c:
                if op == 'invite':
                    own_key = f'amigo:convite_uid:{uid}'
                    saved = c.execute('SELECT v FROM kv WHERE k=?', (own_key,)).fetchone()
                    token, expires = '', 0.0
                    try:
                        old = json.loads(saved[0]) if saved and saved[0] else {}
                        token, expires = str(old.get('token') or ''), float(old.get('exp') or 0)
                    except Exception:
                        pass
                    if token and expires <= now:
                        c.execute('DELETE FROM kv WHERE k=?', ('amigo:convite:' + token,))
                    if not token or expires <= now:
                        token = secrets.token_urlsafe(16)
                        expires = now + 30 * 86400
                        payload = json.dumps({'uid': uid, 'exp': expires}, separators=(',', ':'))
                        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('amigo:convite:' + token, payload))
                        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (own_key, json.dumps({'token': token, 'exp': expires}, separators=(',', ':'))))
                    return J({'ok': True, 'token': token, 'exp': expires, 'nick': _nome(c, uid)})
                if op in ('add', 'del'):
                    fid = int(_num(d.get('fid'), 0, 1e12))
                    if not fid and d.get('nick'):
                        n = str(d['nick']).strip().lower()
                        fid = next((o['id'] for o in PLAYERS.values() if o['nick'].lower() == n), 0)
                        if not fid:   # está noutra cidade paralela / noutro nó: procura pelo nome da conta
                            r_ = c.execute('SELECT id FROM users WHERE lower(nome)=lower(?) ORDER BY id LIMIT 1', (n,)).fetchone()
                            fid = r_[0] if r_ else 0
                    if not fid or fid == uid or not c.execute('SELECT 1 FROM users WHERE id=?', (fid,)).fetchone():
                        return E('Jogador(a) não encontrado(a). Tem de estar online.')
                    if op == 'del':
                        c.execute('DELETE FROM amigos WHERE (uid=? AND fid=?) OR (uid=? AND fid=?)', (uid, fid, fid, uid))
                        return J({'ok': True})
                    if c.execute('SELECT 1 FROM amigos WHERE uid=? AND fid=?', (fid, uid)).fetchone():
                        c.execute('INSERT OR REPLACE INTO amigos VALUES(?,?,1,?)', (uid, fid, now))
                        c.execute('UPDATE amigos SET ok=1 WHERE uid=? AND fid=?', (fid, uid))
                        _ev(fid, {'t': 'amigo_ok', 'de': nick, 'id': uid})
                        return J({'ok': True, 'estado': 'amigos', 'nick': _nome(c, fid)})
                    c.execute('INSERT OR IGNORE INTO amigos VALUES(?,?,0,?)', (uid, fid, now))
                    _ev(fid, {'t': 'pedido', 'de': nick, 'id': uid})
                    return J({'ok': True, 'estado': 'pedido', 'nick': _nome(c, fid)})
                mine = c.execute('SELECT fid, ok FROM amigos WHERE uid=?', (uid,)).fetchall()
                inc = c.execute('SELECT uid FROM amigos WHERE fid=? AND ok=0', (uid,)).fetchall()
                mf = {r[0] for r in mine}
                def info(i):
                    o = PLAYERS.get(i)
                    return {'id': i, 'nick': _nome(c, i), 'on': bool(o) or i in CL['on'], 'room': o['room'] if o else None, 'job': o.get('job') if o else None,
                            'wl': o.get('wl') if o else 0, 'gt': o.get('gt') if o else None}
                return J({'ok': True, 'amigos': [info(r[0]) for r in mine if r[1]], 'enviados': [info(r[0]) for r in mine if not r[1]],
                          'pedidos': [info(r[0]) for r in inc if r[0] not in mf]})
        if p == '/api/grupo':
            op = str(d.get('op') or 'meu')
            with db() as c:
                gt = _gtag(c, uid)
                if op == 'lista':
                    rs = c.execute('SELECT g.*, (SELECT COUNT(*) FROM membros m WHERE m.gid=g.id) n FROM grupos g ORDER BY n DESC, g.id LIMIT 40').fetchall()
                    out = []
                    for r in rs:
                        ids = [x[0] for x in c.execute('SELECT uid FROM membros WHERE gid=?', (r['id'],)).fetchall()]
                        out.append({'id': r['id'], 'nome': r['nome'], 'tag': r['tag'], 'tipo': r['tipo'], 'lema': r['lema'], 'n': r['n'],
                                    'on': sum(1 for i in ids if i in PLAYERS or i in CL['on']), 'dono': _nome(c, r['dono'])})
                    return J({'ok': True, 'grupos': out, 'meu': gt[1] if gt else None})
                if op == 'meu':
                    if not gt:
                        return J({'ok': True, 'grupo': None})
                    g = c.execute('SELECT * FROM grupos WHERE id=?', (gt[1],)).fetchone()
                    ms = c.execute('SELECT uid, cargo, desde FROM membros WHERE gid=? ORDER BY desde', (gt[1],)).fetchall()
                    mem = [{'id': m[0], 'nick': _nome(c, m[0]), 'cargo': m[1], 'on': m[0] in PLAYERS or m[0] in CL['on'],
                            'room': PLAYERS[m[0]]['room'] if m[0] in PLAYERS else None, 'job': PLAYERS[m[0]].get('job') if m[0] in PLAYERS else None} for m in ms]
                    return J({'ok': True, 'grupo': {'id': g['id'], 'nome': g['nome'], 'tag': g['tag'], 'tipo': g['tipo'], 'lema': g['lema'],
                                                    'lider': g['dono'] == uid, 'membros': mem}})
                if op == 'criar':
                    if gt:
                        return E('Já pertences a um grupo. Sai primeiro.')
                    nome, h1, b1, _ = filtrar(str(d.get('nome') or '').strip()[:24])
                    lema, h2, b2, _ = filtrar(str(d.get('lema') or '').strip()[:60]) if d.get('lema') else ('', 0, False, '')
                    tag = re.sub(r'[^A-Z0-9]', '', str(d.get('tag') or '').upper())[:4]
                    tipo = str(d.get('tipo') or 'clube')
                    if h1 or h2 or b1 or b2:
                        return E('Nome ou lema recusado: linguagem ofensiva, links ou contactos.')
                    if len(nome) < 3 or len(tag) < 2 or tipo not in GTIPOS:
                        return E('O grupo precisa de nome (3+ letras), sigla (2 a 4 letras) e tipo.')
                    if c.execute('SELECT 1 FROM grupos WHERE nome=? COLLATE NOCASE OR tag=?', (nome, tag)).fetchone():
                        return E('Já existe um grupo com esse nome ou sigla.')
                    gid = c.execute('INSERT INTO grupos(nome,tag,tipo,dono,lema,criado) VALUES(?,?,?,?,?,?)', (nome, tag, tipo, uid, lema, now)).lastrowid
                    c.execute('INSERT OR REPLACE INTO membros VALUES(?,?,?,?)', (uid, gid, 'líder', now))
                    GTAG[uid] = (tag, gid, tipo)
                    _gsys(f'👥 {nick} fundou o grupo [{tag}] {nome}.')
                    return J({'ok': True, 'gid': gid, 'tag': tag})
                if op == 'entrar':
                    if gt:
                        return E('Já pertences a um grupo. Sai primeiro.')
                    gid = int(_num(d.get('gid'), 0, 1e12))
                    g = c.execute('SELECT * FROM grupos WHERE id=?', (gid,)).fetchone()
                    if not g:
                        return E('Grupo não encontrado.')
                    if c.execute('SELECT COUNT(*) FROM membros WHERE gid=?', (gid,)).fetchone()[0] >= 30:
                        return E('Este grupo já está cheio (30 membros).')
                    c.execute('INSERT OR REPLACE INTO membros VALUES(?,?,?,?)', (uid, gid, 'membro', now))
                    GTAG[uid] = (g['tag'], gid, g['tipo'])
                    _ev(g['dono'], {'t': 'grupo_entrou', 'de': nick})
                    return J({'ok': True, 'tag': g['tag']})
                if op in ('sair', 'expulsar'):
                    if not gt:
                        return E('Não pertences a nenhum grupo.')
                    g = c.execute('SELECT * FROM grupos WHERE id=?', (gt[1],)).fetchone()
                    quem = uid
                    if op == 'expulsar':
                        quem = int(_num(d.get('uid'), 0, 1e12))
                        if g['dono'] != uid or quem == uid:
                            return E('Só o(a) líder pode expulsar membros.')
                        if not c.execute('SELECT 1 FROM membros WHERE uid=? AND gid=?', (quem, gt[1])).fetchone():
                            return E('Essa pessoa não é do teu grupo.')
                        _ev(quem, {'t': 'expulso', 'g': g['nome']})
                    c.execute('DELETE FROM membros WHERE uid=?', (quem,))
                    GTAG.pop(quem, None)
                    if g['dono'] == quem:
                        nx = c.execute('SELECT uid FROM membros WHERE gid=? ORDER BY desde LIMIT 1', (g['id'],)).fetchone()
                        if nx:
                            c.execute('UPDATE grupos SET dono=? WHERE id=?', (nx[0], g['id']))
                            c.execute("UPDATE membros SET cargo='líder' WHERE uid=?", (nx[0],))
                        else:
                            c.execute('DELETE FROM grupos WHERE id=?', (g['id'],))
                    return J({'ok': True})
            return E('Operação inválida.')
        if p == '/api/pol':
            _pol_tick(now)
            op = str(d.get('op') or 'estado')
            if op == 'candidatar':
                if cr['wl'] > 0 or cr['cad'] > now:
                    return E('Procurados ou presos não se podem candidatar. Limpa o teu nome primeiro.')
                if uid in SUS:
                    return E('A tua conta está em revisão por suspeita de batota. Não te podes candidatar.')
                if uid in POL['cands']:
                    return E('Já és candidato(a) nesta eleição.')
                if len(POL['cands']) >= 12:
                    return E('Já há 12 candidatos nesta eleição. Tenta na próxima.')
                partido, h1, b1, _ = filtrar(str(d.get('partido') or '').strip()[:24])
                prom, h2, b2, _ = filtrar(str(d.get('promessa') or '').strip()[:90])
                if h1 or h2 or b1 or b2 or len(partido) < 2 or len(prom) < 4:
                    return E('Partido e promessa são obrigatórios e não podem ter ofensas, links ou contactos.')
                orc = d.get('orc') if d.get('orc') in ORCS else 'economia'
                POL['cands'][uid] = {'uid': uid, 'nick': nick, 'partido': partido, 'promessa': prom, 'orc': orc,
                                     'iva': int(_num(d.get('iva'), 7, 20)), 'votos': 0, 't': now}
                _gsys(f'🗳 {nick} ({partido}) é candidato(a) a Governador(a): “{prom}”')
            elif op == 'votar':
                cid = int(_num(d.get('cid'), 0, 1e12))
                if cid not in POL['cands']:
                    return E('Candidato(a) inválido(a).')
                if uid in POL['votou']:
                    return E('Já votaste nesta eleição. Um voto por pessoa!')
                if uid in SUS:
                    return E('A tua conta está em revisão por suspeita de batota.')
                if cr['cad'] > now:
                    return E('Presos não votam.')
                POL['votou'].add(uid)
                POL['cands'][cid]['votos'] += 1
            elif op == 'desistir':
                POL['cands'].pop(uid, None)
            cs = sorted(POL['cands'].values(), key=lambda x: (-x['votos'], x['t']))
            return J({'ok': True, 'gov': GOV[0], 'ronda': POL['ronda'], 'fim': max(0, round(POL['fim'] - now)),
                      'cands': [{k: v for k, v in x.items() if k != 't'} for x in cs], 'votei': uid in POL['votou'], 'souCand': uid in POL['cands']})
        return E('Rota desconhecida.')

    # ---------- rotas ----------
    def do_GET(self):
        if self.path.startswith('/api/') and not DB_OK and self.path.split('?')[0] != '/api/ping':
            return self.send_json(503, {'erro': 'O servidor está a ligar à base de dados. Tenta outra vez dentro de segundos.', 'degradado': True})
        if self.path.startswith('/api/') and '?' in self.path:
            self.path = self.path.split('?')[0]
        if self.path == '/api/captcha':
            with db() as c:
                return self.send_json(200, _cap_nova(c))
        if self.path == '/api/ping':
            pj = {'ok': True, 'jogo': 'Próxima Encarnação', 'no': NODE, 'save_s': SAVE_S, 'pm': POLL_MUL,
                  'agora': time.time(), 'db': 'ok' if DB_OK else 'a_ligar'}
            if not DB_OK and LAST_DB_ERR:
                pj['db_erro'] = LAST_DB_ERR   # causa exata da falha (para diagnóstico rápido)
            return self.send_json(200, pj)
        if self.path == '/api/news':
            now = time.time()
            with MP_LOCK:
                on = sum(1 for v in PLAYERS.values() if now - v.get('t', 0) < MP_TIMEOUT)
                items = [{'n': x['n'], 't': x['t'], 'ts': x['ts']} for x in list(NEWS)[-25:]]
                deds = [{'nick': x.get('nick'), 'para': x.get('para'), 'txt': x.get('txt')} for x in list(DED)[-6:]]
            top = sorted(LEAD.values(), key=lambda r: r[1], reverse=True)[:5]
            fam = sorted(LEAD.values(), key=lambda r: r[2], reverse=True)[:5]
            return self.send_json(200, {'on': on, 'items': items, 'deds': deds,
                                        'top': [{'n': r[0], 'kz': r[1]} for r in top if r[1] > 0],
                                        'fam': [{'n': r[0], 'f': r[2]} for r in fam if r[2] > 0]})
        if self.path == '/api/me':
            who = self.mp_uid()
            if not who:
                return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
            try:
                _home_run_locked([int(who[0])], lambda c: None)  # recupera uma transferência interrompida antes de devolver o save
            except Exception:
                return self.send_json(503, {'erro': 'A conta está temporariamente indisponível. Tenta outra vez.'})
            with db() as c:
                u = self.user(c)
                if not u:
                    return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
                return self.send_json(200, {'user': public(u), 'save': json.loads(u['save']) if u['save'] else None,
                                            'meta': json.loads(u['meta']) if u['meta'] else None})
        if self.path == '/api/admin/painel':
            now = time.time()
            with db() as c:
                u = self.user(c, 'u.id, u.nome, u.adm')
                if not u or not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                contas = c.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']
                ultimos = [{'id': r['id'], 'nome': r['nome'], 'email': r['email'], 'criado': r['criado']} for r in c.execute('SELECT id, nome, email, criado FROM users ORDER BY id DESC LIMIT 12').fetchall()]
                bans, binfo = [], {}
                for r in c.execute("SELECT k, v FROM kv WHERE k LIKE 'ban:%'").fetchall():
                    try:
                        bid = int(r[0][4:])
                        bi = _ban_info(c, bid)
                        if bi:
                            bans.append(bid)
                            binfo[bid] = {'motivo': bi.get('motivo') or '', 'exp': bi.get('exp') or 0}
                    except Exception:
                        pass
                ids = set(SUS.keys()) | set(bans) | {s2.get('id') for s2 in PLAYERS.values()}
                nomes = {}
                if ids:
                    q = ','.join('?' * len(ids))
                    for r in c.execute('SELECT id, nome FROM users WHERE id IN (' + q + ')', list(ids)).fetchall():
                        nomes[r['id']] = r['nome']
            sus = [{'id': i, 'nome': nomes.get(i, '?'), 'motivo': m} for i, m in SUS.items()]
            online = [{'id': s2.get('id'), 'nome': nomes.get(s2.get('id'), '?'), 'kz': int(_num(s2.get('kz'), 0, 1e15)), 'sala': str(s2.get('room') or ''), 'sus': s2.get('id') in SUS,
                       'x': round(_num(s2.get('x'), 0, 1e5), 1), 'z': round(_num(s2.get('z'), 0, 1e5), 1), 'inv': 1 if s2.get('inv') else 0, 'cad': max(0, round(CRIM.get(s2.get('id'), {}).get('cad', 0) - now))} for s2 in list(PLAYERS.values())[:80]]
            return self.send_json(200, {'ok': True, 'contas': contas, 'online': online, 'sus': sus,
                                        'banidos': [{'id': b, 'nome': nomes.get(b, '?'), 'motivo': binfo.get(b, {}).get('motivo', ''), 'exp': binfo.get(b, {}).get('exp', 0)} for b in bans],
                                        'ultimos': ultimos, 'no': NODE})
        if self.path == '/api/admin/metricas':
            now = time.time()
            with db() as c:
                u = self.user(c, 'u.id, u.nome, u.adm')
                if not u or not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                adms = [{'id': r['id'], 'nome': r['nome'], 'email': r['email'], 'dev': (r['email'] or '').lower() == DEV_EMAIL} for r in c.execute('SELECT id, nome, email FROM users WHERE adm=1').fetchall()]
                dias = []
                for r in c.execute("SELECT k, v FROM kv WHERE k LIKE 'stats:%'").fetchall():
                    try:
                        st = json.loads(r[1])
                        st['dia'] = r[0][6:]
                        dias.append(st)
                    except Exception:
                        pass
                vidas = sum(1 for _ in c.execute('SELECT id FROM users WHERE save IS NOT NULL').fetchall())
                ads_on = sum(1 for r in c.execute('SELECT exp FROM ads WHERE exp>?', (now,)).fetchall())
            dias.sort(key=lambda x: x['dia'])
            return self.send_json(200, {'ok': True, 'adms': adms, 'dias': dias[-14:], 'vidas': vidas, 'ads_on': ads_on, 'online': len(PLAYERS)})
        if self.path == '/api/admin/denuncias':
            with db() as c:
                u = self.user(c, 'u.id, u.nome, u.adm')
                if not u or not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                ids = set(REPORTS.keys()) | {a for rs in REPORTS.values() for a in rs}
                nomes = {}
                if ids:
                    q = ','.join('?' * len(ids))
                    for r in c.execute('SELECT id, nome FROM users WHERE id IN (' + q + ')', list(ids)).fetchall():
                        nomes[r['id']] = r['nome']
            den = []
            now = time.time()
            for fid, rs in REPORTS.items():
                rs2 = {a: t for a, t in rs.items() if now - t < 600}
                if rs2 != rs:
                    REPORTS[fid] = rs2
                if not rs2:
                    continue
                den.append({'id': fid, 'nome': nomes.get(fid, '?'), 'n': len(rs2),
                            'den': [{'id': a, 'nome': nomes.get(a, '?'), 't': t} for a, t in sorted(rs2.items(), key=lambda x: -x[1])][:12]})
            den.sort(key=lambda x: -x['n'])
            try:
                with open(os.path.join(DATA, 'denuncias.log'), 'r', encoding='utf-8') as f:
                    linhas = [ln.rstrip('\n') for ln in f.readlines()[-80:] if ln.strip()]
                linhas.reverse()
            except Exception:
                linhas = []
            return self.send_json(200, {'ok': True, 'denuncias': den, 'log': linhas, 'no': NODE})
        if self.path == '/api/admin/anunciosreais':
            with db() as c:
                u = self.user(c, 'u.id, u.nome, u.adm')
                if not u or not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                rs = c.execute('SELECT * FROM ads WHERE uid=? ORDER BY id DESC LIMIT 100', (0,)).fetchall()
                rj = c.execute('SELECT * FROM ads WHERE uid>? ORDER BY id DESC LIMIT 60', (0,)).fetchall()
            now = time.time()
            out = []
            for r in rs:
                a = json.loads(r['data'])
                a.update({'id': r['id'], 'marca': r['nick'], 'criado': r['criado'], 'exp': r['exp'],
                          'ativo': bool(a.get('aprov')) and r['exp'] > now})
                out.append(a)
            out.sort(key=lambda a: (not a.get('pend'), -a['criado']))
            jog = []
            for r in rj:
                a = json.loads(r['data'])
                jog.append({'id': r['id'], 'uid': r['uid'], 'nick': r['nick'], 't': a.get('t'), 's': a.get('s'), 'marca': a.get('marca'),
                            'fmt': a.get('fmt'), 'exp': r['exp'], 'criado': r['criado'], 'ativo': r['exp'] > now, 'imp': int(a.get('imp') or 0)})
            return self.send_json(200, {'ok': True, 'ads': out, 'jog': jog})
        if self.path == '/api/admin/contas':
            if not (ADMIN_KEY and self.headers.get('X-Admin-Key', '') == ADMIN_KEY):
                with db() as c:
                    _a = self.user(c, 'u.adm')
                if not _a or not _a['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
            grupos = {}
            with db() as c:
                for k, v in c.execute("SELECT k, v FROM kv WHERE k LIKE 'ident:%'").fetchall():
                    try:
                        uid = int(k.split(':')[1]); idn = json.loads(v)
                    except Exception:
                        continue
                    for chave in ([('dev', idn['dev'])] if idn.get('dev') else []) + [('ip', i) for i in (idn.get('ips') or [])]:
                        grupos.setdefault(chave, []).append(uid)
                sus = []
                for (tipo, hv), uids in grupos.items():
                    if len(set(uids)) > 1:
                        nomes = {r[0]: r[1] for r in c.execute('SELECT id, nome FROM users WHERE id IN (%s)' % ','.join('?' * len(set(uids))), tuple(set(uids))).fetchall()}
                        sus.append({'tipo': tipo, 'contas': [{'id': u, 'nome': nomes.get(u, '?'), 'suspeita': u in SUS} for u in sorted(set(uids))]})
            return self.send_json(200, {'grupos': sus, 'sus': SUS, 'agora': time.time()})
        if self.path == '/api/ads':
            return self.send_json(200, {'ads': ads_ativos(), 'v': ADS_V[0], 'srv': time.time()})
        if self.path.startswith('/api/'):
            return self.send_json(404, {'erro': 'Rota desconhecida'})
        raw_path = self.path.split('?', 1)[0]
        # Os ficheiros públicos têm nomes ASCII simples; rejeitar escapes evita que %2e%2e
        # contorne a allowlist e normalize para fora de /audio, /media ou /img.
        if '%' in raw_path or chr(92) in raw_path:
            return self.send_json(404, {'erro': 'Não encontrado'})
        low = raw_path.lower()
        if '..' in low or '/.' in low:
            return self.send_json(404, {'erro': 'Não encontrado'})
        # Compatibilidade com links antigos: o cliente saiu de /3d/ para a raiz.
        legacy_root = low in ('/3d', '/3d/', '/3d/index.html')
        legacy_asset = low.startswith('/3d/')
        if legacy_root or legacy_asset:
            has_query = '?' in self.path
            query = self.path.split('?', 1)[1] if has_query else ''
            # A página antiga vai à raiz; assets antigos mantêm o restante do caminho.
            suffix = '' if legacy_root else raw_path[4:]
            target = '/' + suffix + (('?' + query) if has_query else '')
            self.send_response(301)
            self.send_header('Location', target)
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        root_script = low.count('/') == 1 and low.endswith('.js')
        public_dir = low.startswith(('/img/', '/audio/', '/media/'))
        public_page = low in ('/', '', '/index.html', '/inicio.html', '/proxima-encarnacao-standalone.html', '/proxima-encarnacao.html', '/proxima-encarnacao-3d-standalone.html', '/favicon.ico', '/favicon.svg', '/robots.txt', '/sitemap.xml', '/manifest.webmanifest', '/anunciar.html', '/recuperar.html')
        if not (public_page or root_script or public_dir) or '..' in low or '/.' in low:
            return self.send_json(404, {'erro': 'Não encontrado'})
        if raw_path in ('/', ''):
            self.path = '/index.html'   # o jogo 3D está na raiz; a página institucional está em /inicio.html
        if self.static_gz():
            return
        return super().do_GET()

    def do_POST(self):
        if self.path.split('?', 1)[0] == '/api/voz':
            # Rejeita sem interpretar nem guardar áudio. Descarta apenas corpos JSON bounded
            # para preservar keep-alive; em pedidos grandes/chunked fecha a ligação.
            try:
                n = int(self.headers.get('Content-Length') or 0)
                if self.headers.get('Transfer-Encoding') or n < 0 or n > MAX_BODY:
                    self.close_connection = True
                elif n:
                    self.rfile.read(n)
            except Exception:
                self.close_connection = True
            return self.send_json(410, {'ok': False, 'erro': 'A comunicação por voz foi desativada. Usa o chat de texto.'})
        if self.path.startswith('/api/') and not DB_OK:
            return self.send_json(503, {'erro': 'O servidor está a ligar à base de dados. Tenta outra vez dentro de segundos.', 'degradado': True})
        try:
            d = self.body()
        except Exception as e:
            return self.send_json(400, {'erro': str(e) or 'JSON inválido'})
        p = self.path.split('?')[0]
        self.path = p
        if p == '/api/password/forgot':
            return _password_forgot(self, d)
        if p == '/api/password/reset':
            return _password_reset(self, d)
        if p == '/api/community':
            who = self.mp_uid()
            if not who:
                return self.send_json(401, {'ok': False, 'erro': 'Sessão inválida. Entra outra vez.'})
            uid = int(who[0])
            if KICK.get(uid, 0) > time.time():
                return self.send_json(403, {'ok': False, 'erro': 'Foste temporariamente afastado(a) do jogo.'})
            active_nick = NICKC.get(uid, (None, who[1]))[1]
            return _community_api(self, d, uid, str(active_nick)[:24], time.time())
        if p == '/api/ads/view':   # 👁️ impressão de anúncio (placa/telemóvel/PC) — estatística para o anunciante
            aid = int(_num(d.get('id'), 0, 1e12))
            if not aid:
                return self.send_json(200, {'ok': False})
            key = _iph(self) + ':' + str(aid)
            nowv = time.time()
            if nowv - REALAD_RL.get('v' + key, 0) < 300:
                return self.send_json(200, {'ok': True})   # já contada há pouco
            REALAD_RL['v' + key] = nowv
            try:
                with db() as c:
                    r = c.execute('SELECT * FROM ads WHERE id=?', (aid,)).fetchone()
                    if r and r['exp'] > nowv:
                        a = json.loads(r['data'])
                        a['imp'] = int(a.get('imp') or 0) + 1
                        c.execute('UPDATE ads SET data=?, exp=? WHERE id=?', (json.dumps(a, separators=(',', ':')), r['exp'], aid))
            except Exception:
                pass
            return self.send_json(200, {'ok': True})
        if p == '/api/anuncio-real':   # 📢 publicidade do MUNDO REAL: pedido público; entra no ar só depois de aprovado no painel admin
            ip = _iph(self)
            nowr = time.time()
            if nowr - REALAD_RL.get(ip, 0) < 600:
                return self.send_json(200, {'ok': False, 'erro': 'Já recebemos um pedido deste endereço há pouco. Tenta daqui a alguns minutos.'})
            marca = str(d.get('marca') or '').strip()[:30]
            tit = str(d.get('t') or '').strip()[:40]
            txt = str(d.get('s') or '').strip()[:120]
            cta = str(d.get('cta') or '').strip()[:24]
            url = str(d.get('url') or '').strip()[:120]
            contacto = str(d.get('contacto') or '').strip()[:60]
            fmt = str(d.get('fmt') or 'placa')
            if fmt not in AD_FMT:
                fmt = 'placa'
            dias = int(_num(d.get('dias') or 7, 1, 30))
            if len(marca) < 2 or len(tit) < 4 or len(txt) < 10 or len(contacto) < 5:
                return self.send_json(200, {'ok': False, 'erro': 'Preenche a marca, o título, o texto e o contacto (WhatsApp ou e-mail).'})
            for campo in (marca, tit, txt, cta):
                if not campo:
                    continue
                _l, _h, bloq, motivo = filtrar(campo)
                if bloq:
                    return self.send_json(200, {'ok': False, 'erro': 'O texto foi recusado pelo filtro (' + (motivo or 'conteúdo') + ').'})
            if url and not re.match(r'^https?://[A-Za-z0-9.\-]+', url):
                return self.send_json(200, {'ok': False, 'erro': 'O link tem de começar por http:// ou https://'})
            cor = (re.sub(r'[^#0-9a-fA-F]', '', str(d.get('cor') or ''))[:7] or '#c8102e')
            with db() as c:
                pend = [r for r in c.execute('SELECT data FROM ads WHERE uid=? ORDER BY id DESC LIMIT 100', (0,)).fetchall()
                        if json.loads(r['data']).get('pend')]
                if len(pend) >= 30:
                    return self.send_json(200, {'ok': False, 'erro': 'Temos muitos pedidos em fila de aprovação. Tenta amanhã, por favor.'})
                c.execute('INSERT INTO ads(uid,nick,data,criado,exp) VALUES(?,?,?,?,?)',
                          (0, marca, json.dumps({'real': 1, 'pend': 1, 'fmt': fmt, 'tpl': 'classico', 't': tit, 's': txt, 'cta': cta, 'url': url, 'contacto': contacto, 'cor': cor, 'ico': 'megaphone', 'cat': 'real', 'dias': dias}, separators=(',', ':')), nowr, 0))
            REALAD_RL[ip] = nowr
            return self.send_json(200, {'ok': True})
        if p == '/api/home':
            return self.home(d)
        if p in ('/api/mp', '/api/chat', '/api/ded', '/api/ads/new', '/api/crime', '/api/prender', '/api/fianca', '/api/amigos', '/api/grupo', '/api/pol', '/api/social'):
            return self.mp(p, d)
        if p == '/api/save':   # save completo: os campos residenciais são fundidos com revisão do servidor
            who = self.mp_uid()
            if not who:
                return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
            uid = int(who[0])
            try:
                _sv = json.dumps(d.get('save') or {}, separators=(',', ':'))
                _mt = json.dumps(d.get('meta') or {}, separators=(',', ':'))
                if len(_sv) > 600_000 or len(_mt) > 200_000:
                    return self.send_json(413, {'erro': 'Save demasiado grande. Limpa o diário ou os bens.'})
            except Exception:
                return self.send_json(400, {'erro': 'Save inválido.'})
            if 'save' in d and d['save'] is not None and not isinstance(d['save'], dict):
                return self.send_json(400, {'erro': 'Save inválido.'})
            try:
                def store_save(c):
                    if 'save' in d:
                        saved = _home_save_merge(c, uid, d.get('save'))
                    else:
                        user = _home_read_user(c, uid)
                        saved = user.get('save') if user else None
                    if 'meta' in d:
                        c.execute('UPDATE users SET meta=? WHERE id=?', (json.dumps(d['meta'], ensure_ascii=False, separators=(',', ':')), uid))
                    home = _home_snapshot_for_save(saved, uid, who[1])
                    home['open'] = _home_door_open(_home_read_door(c, uid), saved)
                    return {'ok': True, 'home': home}
                response = _home_run_locked([uid], store_save)
            except ValueError as e:
                return self.send_json(400, {'erro': str(e) or 'Save inválido.'})
            except Exception as e:
                print(f'[save] {type(e).__name__}: {str(e)[:160]}', flush=True)
                return self.send_json(503, {'erro': 'Não foi possível guardar agora. Tenta outra vez.'})
            try:   # quadro dos mais ricos/famosos para o telejornal e a rádio (a conta do Criador não entra: seria batota)
                sv = d.get('save') or {}
                adm = ADMC.get(uid)
                if adm is None:
                    try:
                        with db() as c:
                            r = c.execute('SELECT adm FROM users WHERE id=?', (uid,)).fetchone()
                        adm = ADMC[uid] = 1 if (r and r['adm']) else 0
                    except Exception:
                        adm = 0
                if not adm and isinstance(sv, dict) and ('dinheiro' in sv or 'stats' in sv):
                    LEAD[uid] = [who[1], int(sv.get('dinheiro') or 0) + int(sv.get('poupanca') or 0),
                                 int((sv.get('stats') or {}).get('fama') or 0)]
            except Exception:
                pass
            return self.send_json(200, response)
        if p == '/api/ano':   # cadência de idade: 3/dia e 20 min antes dos 18; 31 dias por ano depois
            who = self.mp_uid()
            if not who:
                return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
            uid = who[0]; now = time.time(); hoje = time.strftime('%Y-%m-%d')
            with db() as c:
                r = c.execute('SELECT dia,n,ts FROM anos WHERE uid=?', (uid,)).fetchone()
                dia, n, ts = (r[0], int(r[1]), float(r[2])) if r else (None, 0, 0)
                svrow = c.execute('SELECT save FROM users WHERE id=?', (uid,)).fetchone()
                saved_age = 0
                if svrow and svrow[0]:
                    try:
                        saved_age = int(_num(json.loads(svrow[0]).get('idade'), 0, 150))
                    except Exception:
                        saved_age = 0
                try:
                    requested_age = int(_num(d.get('idade', saved_age), 0, 150))
                except Exception:
                    requested_age = saved_age
                age = max(saved_age, requested_age)
                if dia != hoje:
                    n = 0
                if age >= 18:
                    if ts and now - ts < ANO_ADULT_GAP:
                        return self.send_json(200, {'ok': 0, 'adulto': 1, 'idade': age,
                                                    'espera': int(ANO_ADULT_GAP - (now - ts)), 'dias': 31})
                else:
                    if n >= 3:
                        return self.send_json(200, {'ok': 0, 'n': n, 'max': 3})
                    if ts and now - ts < ANO_GAP:
                        return self.send_json(200, {'ok': 0, 'cedo': 1, 'espera': int(ANO_GAP - (now - ts))})
                c.execute('INSERT INTO anos(uid,dia,n,ts) VALUES(?,?,?,?) ON CONFLICT(uid) DO UPDATE SET dia=?,n=?,ts=?', (uid, hoje, n + 1, now, hoje, n + 1, now))
            return self.send_json(200, {'ok': 1, 'n': n + 1, 'idade': age})
        with db() as c:
            if p == '/api/register':
                if not _rl_ok('reg', self.client_address[0], 5, 600):
                    return self.send_json(429, {'erro': '⏳ Muitas contas criadas seguidas deste aparelho. Espera uns minutos e tenta outra vez.'})
                if not _cap_ok(c, d):
                    return self.send_json(400, {'erro': '🤖 A verificação anti-robô falhou ou expirou. Responde à pergunta outra vez.', 'captcha': 1})
                nome = limpar_nome(d.get('nome', ''))
                email = str(d.get('email', '')).strip().lower()[:120]
                senha = str(d.get('senha', ''))
                ok_n, erro_n = validar_nome(nome)
                if not ok_n:
                    return self.send_json(400, {'erro': erro_n})
                if not EMAIL_RE.match(email):
                    return self.send_json(400, {'erro': 'E-mail inválido.'})
                if len(senha) < 6:
                    return self.send_json(400, {'erro': 'A senha precisa de pelo menos 6 caracteres.'})
                if c.execute('SELECT 1 FROM users WHERE email=?', (email,)).fetchone():
                    return self.send_json(409, {'erro': 'Já existe uma conta com este e-mail.'})
                if c.execute('SELECT 1 FROM users WHERE nome=? COLLATE NOCASE', (nome,)).fetchone():
                    return self.send_json(409, {'erro': 'Este nome já está a ser usado por outro jogador. Tenta %s_2 ou %s_7.' % (nome, nome)})
                salt = secrets.token_hex(16)
                hp = hash_pw(senha, salt)
                try:
                    cur = c.execute('INSERT INTO users(nome,email,salt,hash,adulto,avatar,criado) VALUES(?,?,?,?,?,?,?)',
                                    (nome, email, salt, hp, 1 if d.get('adulto') else 0,
                                     json.dumps(d.get('avatar') or {}), time.time()))
                except pedb.IntegrityError:
                    return self.send_json(409, {'erro': 'Já existe uma conta com este e-mail.'})
                new_uid = cur.lastrowid
                tok = secrets.token_urlsafe(32)
                c.execute('INSERT INTO sessions VALUES(?,?,?)', (tok, new_uid, time.time()))
                _ident_note(self, c, new_uid, str(d.get('dv') or '')[:32], time.time())
                invite_from = None
                invite_code = re.sub(r'[^A-Za-z0-9_-]', '', str(d.get('convite') or ''))[:64]
                if invite_code:
                    inv = c.execute('SELECT v FROM kv WHERE k=?', ('amigo:convite:' + invite_code,)).fetchone()
                    try:
                        invd = json.loads(inv[0]) if inv and inv[0] else {}
                        inviter = int(invd.get('uid') or 0)
                        expires = float(invd.get('exp') or 0)
                    except Exception:
                        inviter, expires = 0, 0
                    if inviter and inviter != new_uid and expires > time.time() and not c.execute('SELECT 1 FROM amigos WHERE (uid=? AND fid=?) OR (uid=? AND fid=?)', (new_uid, inviter, inviter, new_uid)).fetchone():
                        dono = c.execute('SELECT id,nome FROM users WHERE id=?', (inviter,)).fetchone()
                        if dono:
                            created = c.execute('INSERT OR IGNORE INTO amigos(uid,fid,ok,criado) VALUES(?,?,0,?)', (new_uid, inviter, time.time()))
                            invite_from = dono['nome']
                            if created.rowcount:
                                ev = {'t': 'pedido', 'de': nome, 'id': new_uid}
                                if inviter in PLAYERS:
                                    q = EVQ.setdefault(inviter, []); q.append(ev); del q[:-20]
                                elif CLUSTER:
                                    c.execute('INSERT INTO evq(uid,e,t) VALUES(?,?,?)', (inviter, json.dumps(ev, ensure_ascii=False), time.time()))
                if email in ADMIN_EMAILS or email == DEV_EMAIL:
                    c.execute('UPDATE users SET adm=1 WHERE id=?', (new_uid,))
                    ADMC.pop(new_uid, None)
                u = c.execute('SELECT * FROM users WHERE id=?', (new_uid,)).fetchone()
                _stat('reg', 1, c)
                return self.send_json(200, {'token': tok, 'user': public(u), 'save': None, 'meta': None, 'invite_from': invite_from})
            if p == '/api/login':
                ip = self.client_address[0]
                if not _rl_ok('log', ip, 10, 300):
                    return self.send_json(429, {'erro': '⏳ Muitas tentativas de entrada seguidas. Espera uns minutos e tenta outra vez.'})
                if _LOGIN_FAILS.get(ip, 0) >= 3 and not _cap_ok(c, d):
                    return self.send_json(401, {'erro': '🤖 Confirma que és pessoa: responde à pergunta de segurança.', 'captcha': 1})
                email = str(d.get('email', '')).strip().lower()
                u = c.execute('SELECT * FROM users WHERE email=?', (email,)).fetchone()
                if not u or not hmac.compare_digest(u['hash'], hash_pw(str(d.get('senha', '')), u['salt'])):
                    _LOGIN_FAILS[ip] = _LOGIN_FAILS.get(ip, 0) + 1
                    r401 = {'erro': 'E-mail ou senha incorretos.'}
                    if _LOGIN_FAILS[ip] >= 3:
                        r401['captcha'] = 1
                        r401['erro'] += ' 🤖 Na próxima tentativa tens de responder à pergunta de segurança.'
                    return self.send_json(401, r401)
                _LOGIN_FAILS.pop(ip, None)
                ban = _ban_info(c, u['id'])
                if ban:
                    falta = ''
                    if ban.get('exp'):
                        secs = ban['exp'] - time.time()
                        falta = ' Podes voltar ' + (f'daqui a {round(secs/3600)} h.' if secs < 172800 else f'em {round(secs/86400)} dias.')
                    mot = (' Motivo: <b>' + str(ban.get('motivo'))[:140] + '</b>.') if ban.get('motivo') else ''
                    return self.send_json(403, {'erro': '🚫 Esta conta foi suspensa pela administração do jogo.' + mot + falta})
                try:
                    _home_run_locked([int(u['id'])], lambda c2: None)  # recuperar uma entrega pendente antes do primeiro save devolvido no login
                except Exception:
                    return self.send_json(503, {'erro': 'A conta está temporariamente indisponível. Tenta outra vez.'})
                u = c.execute('SELECT * FROM users WHERE id=?', (u['id'],)).fetchone()
                if (email in ADMIN_EMAILS or email == DEV_EMAIL) and not u['adm']:
                    c.execute('UPDATE users SET adm=1 WHERE id=?', (u['id'],))
                    ADMC.pop(u['id'], None)
                    u = c.execute('SELECT * FROM users WHERE id=?', (u['id'],)).fetchone()
                if u['adm']:
                    ADMC[u['id']] = 1   # cache do Criador ativa já no login (crime, prisão, anti-batota)
                tok = secrets.token_urlsafe(32)
                c.execute('INSERT INTO sessions VALUES(?,?,?)', (tok, u['id'], time.time()))
                _ident_note(self, c, u['id'], str(d.get('dv') or '')[:32], time.time())
                _stat('login', 1, c)
                aviso = None
                rav = c.execute('SELECT v FROM kv WHERE k=?', ('aviso:' + str(u['id']),)).fetchone()
                if rav:
                    aviso = str(rav[0])[:400]
                    c.execute('DELETE FROM kv WHERE k=?', ('aviso:' + str(u['id']),))
                return self.send_json(200, {'token': tok, 'user': public(u),
                                            'save': json.loads(u['save']) if u['save'] else None,
                                            'meta': json.loads(u['meta']) if u['meta'] else None,
                                            'aviso': aviso})
            u = self.user(c, 'u.id, u.nome, u.email, u.adulto, u.avatar, u.adm')
            if not u:
                return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
            if p == '/api/welcome':
                op = str(d.get('op') or 'links')
                if op == 'links':
                    r = c.execute('SELECT v FROM kv WHERE k=?', ('welcome:links',)).fetchone()
                    try:
                        links = json.loads(r[0]) if r else []
                    except Exception:
                        links = []
                    return self.send_json(200, {'ok': True, 'links': links if isinstance(links, list) else []})
                if op == 'save_links':
                    if not u['adm']:
                        return self.send_json(404, {'erro': 'Não encontrado'})
                    raw = d.get('links') if isinstance(d.get('links'), list) else []
                    if len(raw) > 20:
                        return self.send_json(400, {'erro': 'O limite é 20 ligações.'})
                    hosts = {'chat.whatsapp.com', 'whatsapp.com', 'www.whatsapp.com', 'facebook.com', 'www.facebook.com', 'm.facebook.com', 'fb.me', 'discord.gg', 't.me', 'telegram.me', 'instagram.com', 'www.instagram.com'}
                    platforms = {'whatsapp', 'facebook', 'discord', 'telegram', 'instagram', 'other'}
                    links, ids = [], set()
                    for item in raw:
                        if not isinstance(item, dict):
                            return self.send_json(400, {'erro': 'Formato de ligação inválido.'})
                        name = re.sub(r'[^\w À-ÿ&.,()\-]', '', str(item.get('name') or '').strip())[:60]
                        platform = str(item.get('platform') or 'other')
                        url = str(item.get('url') or '').strip()[:400]
                        match = re.fullmatch(r'https://([a-z0-9.-]+)(?::443)?(/[\w\-./?&=%#]*)?', url, re.I)
                        if platform not in platforms or len(name) < 2 or not match or match.group(1).lower() not in hosts:
                            return self.send_json(400, {'erro': 'Nome inválido ou link não permitido. Usa HTTPS de WhatsApp, Facebook, Discord, Telegram ou Instagram.'})
                        limpo, _, bloqueado, _ = filtrar(name)
                        if bloqueado:
                            return self.send_json(400, {'erro': 'Esse nome não pode ser publicado.'})
                        lid = re.sub(r'[^a-f0-9]', '', str(item.get('id') or '').lower())[:16] or secrets.token_hex(5)
                        while lid in ids:
                            lid = secrets.token_hex(5)
                        ids.add(lid)
                        links.append({'id': lid, 'name': limpo[:60], 'platform': platform, 'url': url})
                    packed = json.dumps(links, ensure_ascii=False, separators=(',', ':'))
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('welcome:links', packed))
                    _aud(u, f'actualizou ligações do Welcome ({len(links)} links)')
                    return self.send_json(200, {'ok': True, 'links': links})
                if op == 'teleport_all':
                    if not u['adm']:
                        return self.send_json(404, {'erro': 'Não encontrado'})
                    now_tp = time.time()
                    if now_tp - WELCOME_TP_T.get(u['id'], 0) < 15:
                        return self.send_json(429, {'erro': 'Espera 15 segundos antes de voltar a reunir a cidade.'})
                    WELCOME_TP_T[u['id']] = now_tp
                    event = {'t': 'welcome_teleport', 'by': str(u['nome'])[:24]}
                    with MP_LOCK:
                        targets = {pid for pid, st in PLAYERS.items() if now_tp - st.get('t', 0) < MP_TIMEOUT}
                        targets.update(CL.get('on', set()))
                        for pid in targets:
                            if pid in PLAYERS or not CLUSTER:
                                q = EVQ.setdefault(pid, []); q.append(event); del q[:-20]
                            else:
                                c.execute('INSERT INTO evq(uid, e, t) VALUES(?,?,?)', (pid, json.dumps(event, ensure_ascii=False), now_tp))
                    _aud(u, f'teletransportou {len(targets)} jogadores online para Welcome')
                    return self.send_json(200, {'ok': True, 'n': len(targets)})
                return self.send_json(400, {'erro': 'Operação inválida.'})
            if p == '/api/admin/entrar':
                if not ADMIN_KEY or str(d.get('chave', '')) != ADMIN_KEY:
                    return self.send_json(403, {'erro': 'Chave de administrador errada.'})
                c.execute('UPDATE users SET adm=1 WHERE id=?', (u['id'],))
                ADMC.pop(u['id'], None)
                _aud(u, 'ativou o modo administrador')
                return self.send_json(200, {'ok': True, 'adm': True})
            if p == '/api/admin/anunciosreais':
                if not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                aid = int(_num(d.get('id'), 0, 1e12))
                op = str(d.get('op') or '')
                with db() as c:
                    if op == 'criar':   # o admin publica um anúncio real diretamente (parcerias, campanhas acordadas fora do portal)
                        marca = str(d.get('marca') or '').strip()[:30]
                        tit = str(d.get('t') or '').strip()[:40]
                        txt = str(d.get('s') or '').strip()[:120]
                        cta = str(d.get('cta') or '').strip()[:24]
                        url = str(d.get('url') or '').strip()[:120]
                        fmt = str(d.get('fmt') or 'placa')
                        if fmt not in AD_FMT:
                            fmt = 'placa'
                        dias = int(_num(d.get('dias') or 7, 1, 90))
                        if len(marca) < 2 or len(tit) < 4 or len(txt) < 10:
                            return self.send_json(200, {'ok': False, 'erro': 'Preenche pelo menos a marca, o título e o texto.'})
                        for campo in (marca, tit, txt, cta):
                            if not campo:
                                continue
                            _l, _h, bloq, motivo = filtrar(campo)
                            if bloq:
                                return self.send_json(200, {'ok': False, 'erro': 'Texto recusado pelo filtro (' + (motivo or 'conteúdo') + ').'})
                        if url and not re.match(r'^https?://[A-Za-z0-9.\-]+', url):
                            return self.send_json(200, {'ok': False, 'erro': 'O link tem de começar por http:// ou https://'})
                        cor = (re.sub(r'[^#0-9a-fA-F]', '', str(d.get('cor') or ''))[:7] or '#c8102e')
                        parc = 1 if d.get('parc') else 0
                        c.execute('INSERT INTO ads(uid,nick,data,criado,exp) VALUES(?,?,?,?,?)',
                                  (0, marca, json.dumps({'real': 1, 'pend': 0, 'aprov': 1, 'parc': parc, 'fmt': fmt, 'tpl': 'classico', 't': tit, 's': txt, 'cta': cta, 'url': url, 'contacto': str(d.get('contacto') or '')[:60], 'cor': cor, 'ico': 'megaphone', 'cat': 'real', 'dias': dias}, separators=(',', ':')), time.time(), time.time() + dias * 86400))
                        _sys(('🤝 Parceria oficial na cidade: ' if parc else '📢 Publicidade nova na cidade: ') + '<b>' + marca + '</b> — ' + tit)
                        _aud(u, ('criou parceria ' if parc else 'criou anúncio real ') + '(' + marca + ', ' + fmt + ', ' + str(dias) + 'd)')
                        ADS_V[0] += 1
                        ADS_CACHE[1] = None
                        return self.send_json(200, {'ok': True})
                    r = c.execute('SELECT * FROM ads WHERE id=?', (aid,)).fetchone()
                    if not r:
                        return self.send_json(404, {'erro': 'Anúncio não encontrado.'})
                    a = json.loads(r['data'])
                    now2 = time.time()
                    if op == 'remover':   # 🗑️ remove QUALQUER anúncio (real ou de jogador)
                        c.execute('DELETE FROM ads WHERE id=?', (aid,))
                        _aud(u, 'removeu anúncio #' + str(aid) + ' (' + (r['nick'] or '') + ')')
                        ADS_V[0] += 1
                        ADS_CACHE[1] = None
                        return self.send_json(200, {'ok': True})
                    if r['uid'] != 0:
                        return self.send_json(400, {'erro': 'Anúncios de jogadores só podem ser removidos.'})
                    if op == 'editar':   # ✏️ corrigir texto de um anúncio real (pendente ou no ar)
                        for k2, mx in (('t', 40), ('s', 120), ('cta', 24)):
                            if d.get(k2) is not None:
                                v2 = str(d.get(k2) or '').strip()[:mx]
                                if v2:
                                    _l, _h, bloq, motivo = filtrar(v2)
                                    if bloq:
                                        return self.send_json(200, {'ok': False, 'erro': 'Texto recusado pelo filtro (' + (motivo or 'conteúdo') + ').'})
                                    a[k2] = v2
                        if d.get('cor'):
                            a['cor'] = re.sub(r'[^#0-9a-fA-F]', '', str(d.get('cor')))[:7] or a.get('cor')
                        if d.get('fmt') in AD_FMT:
                            a['fmt'] = d['fmt']
                        if d.get('dias'):
                            a['dias'] = int(_num(d.get('dias'), 1, 90))
                        if a.get('aprov') and r['exp'] > now2:   # no ar: a nova duração conta de agora
                            c.execute('UPDATE ads SET data=?, exp=? WHERE id=?', (json.dumps(a, separators=(',', ':')), now2 + int(a.get('dias') or 7) * 86400, aid))
                        else:
                            c.execute('UPDATE ads SET data=?, exp=? WHERE id=?', (json.dumps(a, separators=(',', ':')), r['exp'], aid))
                        _aud(u, 'editou anúncio real #' + str(aid))
                    elif op == 'aprovar':
                        dias = int(_num(a.get('dias'), 30, 1)) or 7
                        a['pend'] = 0; a['aprov'] = 1; a.pop('rej', None)
                        c.execute('UPDATE ads SET data=?, exp=? WHERE id=?', (json.dumps(a, separators=(',', ':')), now2 + dias * 86400, aid))
                        _sys('📢 Publicidade nova na cidade: <b>' + (r['nick'] or a.get('marca') or '') + '</b> — ' + (a.get('t') or ''))
                        _aud(u, 'aprovou anúncio real #' + str(aid) + ' (' + (r['nick'] or '') + ')')
                    elif op == 'rejeitar':
                        a['pend'] = 0; a['aprov'] = 0; a['rej'] = 1
                        c.execute('UPDATE ads SET data=?, exp=? WHERE id=?', (json.dumps(a, separators=(',', ':')), 0, aid))
                        _aud(u, 'rejeitou anúncio real #' + str(aid))
                    else:
                        return self.send_json(400, {'erro': 'Operação inválida.'})
                ADS_V[0] += 1
                ADS_CACHE[1] = None
                return self.send_json(200, {'ok': True})
            if p == '/api/admin/busca':   # 🔎 pesquisar qualquer jogador por nome ou e-mail
                if not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                q = str(d.get('q') or '').strip()[:60]
                if len(q) < 2:
                    return self.send_json(200, {'ok': True, 'res': []})
                res = []
                for r in c.execute('SELECT id, nome, email, adm, criado, save FROM users WHERE nome LIKE ? OR email LIKE ? LIMIT 12', ('%' + q + '%', '%' + q + '%')).fetchall():
                    kz = None
                    if r['save']:
                        try:
                            kz = int(_num(json.loads(r['save']).get('dinheiro'), 0, 1e15))
                        except Exception:
                            pass
                    res.append({'id': r['id'], 'nome': r['nome'], 'email': r['email'], 'adm': r['adm'], 'criado': r['criado'],
                                'on': r['id'] in PLAYERS, 'ban': bool(_ban_info(c, r['id'])), 'sus': r['id'] in SUS, 'kz': kz, 'dev': (r['email'] or '').lower() == DEV_EMAIL})
                return self.send_json(200, {'ok': True, 'res': res})
            if p == '/api/admin/poderes':
                if not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                now = time.time()
                op = str(d.get('op', ''))
                aid = int(_num(d.get('uid'), 0, 1e12))
                if op == 'aviso':   # 📨 mensagem privada da administração a um jogador (online ou no próximo login)
                    txt = str(d.get('txt') or '')[:300].strip()
                    if not txt or not aid:
                        return self.send_json(400, {'erro': 'Escreve a mensagem e escolhe o jogador.'})
                    limpo, hits, bloq, motivo = filtrar(txt)
                    alvo = c.execute('SELECT id, nome FROM users WHERE id=?', (aid,)).fetchone()
                    if not alvo:
                        return self.send_json(400, {'erro': 'Conta não encontrada.'})
                    if aid in PLAYERS or CLUSTER:
                        _ev(aid, {'t': 'aviso', 'txt': limpo})          # online (ou noutro nó): entrega imediata
                    else:
                        c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('aviso:' + str(aid), limpo))   # offline: entrega no próximo login
                    _aud(u, 'aviso -> ' + alvo['nome'] + ': ' + limpo)
                    return self.send_json(200, {'ok': True})
                if op == 'anuncio':
                    txt = str(d.get('txt') or '')[:140].strip()
                    if not txt:
                        return self.send_json(400, {'erro': 'Escreve o anúncio.'})
                    limpo, hits, bloq, motivo = filtrar(txt)
                    if bloq:
                        return self.send_json(400, {'erro': 'O anúncio foi bloqueado pelo filtro (' + motivo + ').'})
                    _sys('📢 <b>O Criador:</b> ' + limpo)
                    _aud(u, 'anuncio: ' + limpo)
                    return self.send_json(200, {'ok': True})
                if op == 'chuva':
                    v = int(_num(d.get('v'), 1000, 100_000_000))
                    n = 0
                    for o in list(PLAYERS.values()):
                        if o['id'] != u['id']:
                            _ev(o['id'], {'t': 'adm_kz', 'v': v, 'chuva': 1})
                            n += 1
                    _sys(f'🌧️💸 <b>Chuva de kumbu!</b> O Criador ofereceu {v:,.0f} Kz a {n} jogador(es) online.'.replace(',', ' '))
                    _aud(u, f'chuva {v} Kz x {n}')
                    return self.send_json(200, {'ok': True, 'n': n})
                if op == 'tempo':
                    modo = str(d.get('modo') or 'auto')
                    if modo not in ('auto', 'sol', 'chuva', 'noite', 'dia'):
                        modo = 'auto'
                    WX['modo'], WX['fim'] = modo, (now + 600 if modo != 'auto' else 0)
                    msg = {'sol': '☀️ O Criador afastou as nuvens: sol radioso!', 'chuva': '🌧️ O Criador chamou um aguaceiro tropical!',
                           'noite': '🌙 O Criador fez a noite cair sobre a cidade.', 'dia': '🌅 O Criador trouxe o dia de volta.',
                           'auto': '🌦️ O tempo voltou ao seu ritmo normal.'}[modo]
                    _sys(msg)
                    _aud(u, 'tempo: ' + modo)
                    return self.send_json(200, {'ok': True, 'modo': modo})
                if op == 'limpar_chat':
                    CHAT.clear()
                    _sys('🧹 O Criador limpou o chat da cidade.')
                    _aud(u, 'limpar_chat')
                    return self.send_json(200, {'ok': True})
                if op == 'kick':
                    if not aid:
                        return self.send_json(400, {'erro': 'Jogador inválido.'})
                    KICK[aid] = now + 60
                    PLAYERS.pop(aid, None)
                    _aud(u, f'kick -> #{aid}')
                    return self.send_json(200, {'ok': True})
                if op in ('dar', 'tirar'):
                    v = int(_num(d.get('v'), 0, 1e12))
                    if v <= 0 or not aid:
                        return self.send_json(400, {'erro': 'Valor ou jogador inválido.'})
                    if op == 'tirar':
                        v = -v
                    if aid in PLAYERS:
                        _ev(aid, {'t': 'adm_kz', 'v': v})
                        _aud(u, f'{op} {abs(v)} -> #{aid} (online)')
                        return self.send_json(200, {'ok': True, 'via': 'online'})
                    r2 = c.execute('SELECT nome, save FROM users WHERE id=?', (aid,)).fetchone()
                    if not r2 or not r2['save']:
                        return self.send_json(400, {'erro': 'Essa conta ainda não tem vida criada.'})
                    sv = json.loads(r2['save'])
                    sv['dinheiro'] = max(0, int(_num(sv.get('dinheiro'), 0, 1e15)) + v)
                    _home_save_merge(c, aid, sv)  # preserva os campos da casa se houver uma transferência concorrente
                    _aud(u, f'{op} {abs(v)} -> #{aid} (offline)')
                    return self.send_json(200, {'ok': True, 'via': 'save'})
                if op == 'soltar':
                    cr2 = CRIM.get(aid)
                    if cr2:
                        cr2['cad'] = 0
                        cr2['wl'] = 0
                    _ev(aid, {'t': 'solto'})
                    _aud(u, f'soltar -> #{aid}')
                    return self.send_json(200, {'ok': True})
                if op == 'mute':
                    MUTE[aid] = now + 600
                    _ev(aid, {'t': 'mute', 'secs': 600})
                    _aud(u, f'mute 10min -> #{aid}')
                    return self.send_json(200, {'ok': True})
                if op == 'desmute':
                    MUTE.pop(aid, None)
                    _aud(u, f'desmute -> #{aid}')
                    return self.send_json(200, {'ok': True})
                if op == 'ver':
                    r2 = c.execute('SELECT nome, email, criado FROM users WHERE id=?', (aid,)).fetchone()
                    if not r2:
                        return self.send_json(400, {'erro': 'Conta não encontrada.'})
                    r3 = c.execute('SELECT save FROM users WHERE id=?', (aid,)).fetchone()
                    sv = json.loads(r3['save']) if r3 and r3['save'] else None
                    vida = None
                    if sv:
                        vida = {'idade': sv.get('idade'), 'ano': sv.get('ano'),
                                'dinheiro': int(_num(sv.get('dinheiro'), 0, 1e15)),
                                'poupanca': int(_num(sv.get('poupanca'), 0, 1e15)),
                                'prov': (sv.get('cidade') or {}).get('prov'), 'mun': (sv.get('cidade') or {}).get('mun'),
                                'stats': sv.get('stats') or {}, 'bens': len(sv.get('bens') or []),
                                'emprego': (sv.get('emprego') or {}).get('id'), 'casa': (sv.get('casa') or {}).get('tipo'),
                                'preso': sv.get('preso', 0)}
                    return self.send_json(200, {'ok': True, 'nome': r2['nome'], 'email': r2['email'], 'criado': r2['criado'],
                                                'on': aid in PLAYERS, 'vida': vida})
                if op == 'economia':
                    contas = c.execute('SELECT COUNT(*) AS n FROM users').fetchone()['n']
                    total, vidas = 0, 0
                    for r2 in c.execute('SELECT save FROM users WHERE save IS NOT NULL LIMIT 20000').fetchall():
                        try:
                            sv = json.loads(r2['save'])
                            total += _num(sv.get('dinheiro'), 0, 1e15) + _num(sv.get('poupanca'), 0, 1e15)
                            vidas += 1
                        except Exception:
                            pass
                    online_kz = sum(_num(o.get('kz'), 0, 1e15) for o in PLAYERS.values())
                    top = sorted(LEAD.values(), key=lambda r: r[1], reverse=True)[:10]
                    return self.send_json(200, {'ok': True, 'contas': contas, 'vidas': vidas, 'total': int(total),
                                                'online_kz': int(online_kz), 'online': len(PLAYERS),
                                                'top': [{'n': r2[0], 'kz': r2[1]} for r2 in top if r2[1] > 0]})
                return self.send_json(400, {'erro': 'Poder desconhecido.'})
            if p == '/api/admin/acao':
                if not u['adm']:
                    return self.send_json(404, {'erro': 'Não encontrado'})
                op = str(d.get('op', ''))
                uid = int(_num(d.get('uid'), 0, 1e12))
                alvo = c.execute('SELECT id, nome, email FROM users WHERE id=?', (uid,)).fetchone()
                if not alvo:
                    return self.send_json(400, {'erro': 'Conta não encontrada.'})
                if (alvo['email'] or '').lower() == DEV_EMAIL and op in ('banir', 'zerar'):
                    return self.send_json(400, {'erro': '👑 A conta do Criador não pode ser banida nem apagada.'})
                if alvo['id'] == u['id'] and op in ('banir', 'zerar'):
                    return self.send_json(400, {'erro': 'Não podes fazer isso à tua própria conta.'})
                if op == 'banir':
                    motivo = str(d.get('motivo') or '')[:140].strip()
                    dias = int(_num(d.get('dias'), 0, 3650))   # 0 = permanente
                    exp = time.time() + dias * 86400 if dias else 0
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('ban:' + str(uid), json.dumps({'ts': time.time(), 'motivo': motivo, 'exp': exp, 'por': u['nome']}, separators=(',', ':'))))
                    c.execute('DELETE FROM sessions WHERE user_id=?', (uid,))
                    PLAYERS.pop(uid, None)
                elif op == 'desbanir':
                    c.execute('DELETE FROM kv WHERE k=?', ('ban:' + str(uid),))
                elif op == 'perdoar':
                    SUS.pop(uid, None)
                elif op == 'zerar':
                    c.execute('UPDATE users SET save=NULL, meta=NULL WHERE id=?', (uid,))
                    c.execute('DELETE FROM sessions WHERE user_id=?', (uid,))
                    c.execute('DELETE FROM kv WHERE k=?', (_home_door_key(uid),))
                    _home_invalidate(uid)
                    PLAYERS.pop(uid, None)
                elif op == 'promover':
                    c.execute('UPDATE users SET adm=1 WHERE id=?', (uid,))
                    ADMC[uid] = 1
                elif op == 'despromover':
                    if (alvo['email'] or '').lower() == DEV_EMAIL:
                        return self.send_json(400, {'erro': '👑 Não podes tirar o cargo ao Criador.'})
                    if alvo['id'] == u['id']:
                        return self.send_json(400, {'erro': 'Não podes despromover-te a ti próprio.'})
                    c.execute('UPDATE users SET adm=0 WHERE id=?', (uid,))
                    ADMC.pop(uid, None)
                else:
                    return self.send_json(400, {'erro': 'Ação desconhecida.'})
                _aud(u, op + ' -> ' + alvo['nome'] + ' (#' + str(uid) + ')')
                return self.send_json(200, {'ok': True})
            if p == '/api/profile':
                if d.get('nome'):
                    nn = limpar_nome(d.get('nome'))
                    ok_n, erro_n = validar_nome(nn)
                    if not ok_n:
                        return self.send_json(400, {'erro': erro_n})
                    if nn.lower() != (u['nome'] or '').lower() and c.execute('SELECT 1 FROM users WHERE nome=? COLLATE NOCASE AND id<>?', (nn, u['id'])).fetchone():
                        return self.send_json(409, {'erro': 'Este nome já está a ser usado por outro jogador.'})
                    c.execute('UPDATE users SET nome=? WHERE id=?', (nn, u['id']))
                if 'avatar' in d:
                    c.execute('UPDATE users SET avatar=? WHERE id=?', (json.dumps(d['avatar']), u['id']))
                if 'adulto' in d:
                    c.execute('UPDATE users SET adulto=? WHERE id=?', (1 if d['adulto'] else 0, u['id']))
                u = c.execute('SELECT * FROM users WHERE id=?', (u['id'],)).fetchone()
                return self.send_json(200, {'user': public(u)})
            if p == '/api/trends':
                with TREND_LOCK:
                    return self.trends(c, u, d)
            if p == '/api/bwe':
                # Bwé Social AO VIVO: publicações, gostos e seguidores reais entre jogadores
                op = str(d.get('op') or 'feed')
                uid = u['id']
                now = time.time()

                def _bwe_posts():
                    r = c.execute("SELECT v FROM kv WHERE k='bwe:posts'").fetchone()
                    try:
                        v = json.loads(r[0]) if r and r[0] else []
                        return v if isinstance(v, list) else []
                    except Exception:
                        return []

                def _bwe_list(k):
                    r = c.execute('SELECT v FROM kv WHERE k=?', (k,)).fetchone()
                    try:
                        v = json.loads(r[0]) if r and r[0] else []
                        return v if isinstance(v, list) else []
                    except Exception:
                        return []

                if op == 'post':
                    if MUTE.get(uid, 0) > now:
                        return self.send_json(200, {'ok': False, 'erro': f'Estás silenciado(a) por mais {round(MUTE[uid] - now)} s.'})
                    if now - BWEP_T.get(uid, 0) < 90:
                        return self.send_json(429, {'erro': f'Calma! Podes publicar outra vez daqui a {round(90 - (now - BWEP_T[uid]))} s.'})
                    txt = str(d.get('txt') or '').strip()[:140]
                    limpo, hits, bloq, motivo = filtrar(txt)
                    if bloq:
                        return self.send_json(400, {'erro': motivo or 'Essa publicação não passa no filtro.'})
                    if not limpo:
                        return self.send_json(400, {'erro': 'Escreve alguma coisa primeiro.'})
                    image = ''
                    if d.get('img'):
                        image = _bwe_image(d.get('img'))
                        if not image:
                            return self.send_json(400, {'erro': 'A imagem tem de ser um JPEG válido até 80 KB.'})
                    BWEP_T[uid] = now
                    try:
                        av = json.loads(u['avatar'] or '{}')
                    except Exception:
                        av = {}
                    posts = _bwe_posts()
                    pid = (int(posts[0]['i']) + 1) if posts else 1
                    posts.insert(0, {'i': pid, 'u': uid, 'n': u['nome'], 'av': av, 't': limpo, 'img': image, 'ts': now})
                    del posts[150:]
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('bwe:posts', json.dumps(posts, separators=(',', ':'))))
                    return self.send_json(200, {'ok': True, 'id': pid})
                if op == 'apagar':
                    pid = int(_num(d.get('id'), 0, 1e12))
                    posts = _bwe_posts()
                    alvo = next((x for x in posts if x.get('i') == pid), None)
                    if not alvo:
                        return self.send_json(404, {'erro': 'Publicação não encontrada.'})
                    if alvo.get('u') != uid and not u['adm']:
                        return self.send_json(400, {'erro': 'Só podes apagar as tuas publicações.'})
                    posts = [x for x in posts if x.get('i') != pid]
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', ('bwe:posts', json.dumps(posts, separators=(',', ':'))))
                    c.execute('DELETE FROM kv WHERE k=?', (f'bwe:lk:{pid}',))
                    return self.send_json(200, {'ok': True})
                if op == 'like':
                    pid = int(_num(d.get('id'), 0, 1e12))
                    posts = _bwe_posts()
                    alvo = next((x for x in posts if x.get('i') == pid), None)
                    if not alvo:
                        return self.send_json(404, {'erro': 'Publicação não encontrada.'})
                    likes = _bwe_list(f'bwe:lk:{pid}')
                    if uid in likes:
                        likes.remove(uid)
                        on = False
                    else:
                        likes.append(uid)
                        on = True
                        if alvo.get('u') != uid:
                            _ev(alvo['u'], {'t': 'bwe', 'a': 'like', 'de': u['nome'], 'id': uid})
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'bwe:lk:{pid}', json.dumps(likes)))
                    return self.send_json(200, {'ok': True, 'on': on, 'n': len(likes)})
                if op == 'seguir':
                    fid = int(_num(d.get('fid'), 0, 1e12))
                    if not fid or fid == uid:
                        return self.send_json(400, {'erro': 'Jogador(a) inválido(a).'})
                    if not c.execute('SELECT 1 FROM users WHERE id=?', (fid,)).fetchone():
                        return self.send_json(404, {'erro': 'Jogador(a) não encontrado(a).'})
                    seg = _bwe_list(f'bwe:seg:{uid}')
                    fol = _bwe_list(f'bwe:fol:{fid}')
                    if fid in seg:
                        seg.remove(fid)
                        on = False
                        if uid in fol:
                            fol.remove(uid)
                    else:
                        if len(seg) >= 300:
                            return self.send_json(400, {'erro': 'Só podes seguir 300 pessoas.'})
                        seg.append(fid)
                        fol.append(uid)
                        on = True
                        _ev(fid, {'t': 'bwe', 'a': 'segue', 'de': u['nome'], 'id': uid})
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'bwe:seg:{uid}', json.dumps(seg)))
                    c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (f'bwe:fol:{fid}', json.dumps(fol)))
                    return self.send_json(200, {'ok': True, 'on': on, 'n': len(fol)})
                # feed: as 40 publicações mais recentes de todos os jogadores
                posts = _bwe_posts()[:40]
                seg = _bwe_list(f'bwe:seg:{uid}')
                fol = _bwe_list(f'bwe:fol:{uid}')
                friends = {r[0] for r in c.execute('SELECT fid FROM amigos WHERE uid=? AND ok=1', (uid,)).fetchall()}
                items = []
                for x in posts:
                    likes = _bwe_list(f"bwe:lk:{x.get('i')}")
                    image = _bwe_image(x.get('img')) if x.get('img') else ''
                    items.append({'i': x.get('i'), 'u': x.get('u'), 'n': x.get('n'), 'av': x.get('av') or {},
                                  't': x.get('t'), 'img': image or '', 'ts': x.get('ts'), 'l': len(likes), 'ml': uid in likes,
                                  'sg': x.get('u') in seg, 'am': x.get('u') in friends, 'eu': x.get('u') == uid})
                return self.send_json(200, {'ok': True, 'items': items, 'meu': {'seg': len(seg), 'fol': len(fol), 'ami': len(friends)}})
            if p == '/api/news/pub':
                who = self.mp_uid()
                if not who:
                    return self.send_json(401, {'erro': 'Sessão inválida. Entra outra vez.'})
                now = time.time()
                if now - NEWS_T.get(who[0], 0) < 300:
                    return self.send_json(429, {'erro': 'Notícia publicada há pouco. Espera um bocadinho.'})
                txt = str(d.get('txt') or '').strip()[:140]
                limpo, hits, bloq, motivo = filtrar(txt)
                if bloq:
                    return self.send_json(400, {'erro': 'Essa notícia não passa no filtro.'})
                if not limpo:
                    return self.send_json(400, {'erro': 'Notícia vazia.'})
                NEWS_T[who[0]] = now
                with MP_LOCK:
                    NEWS.append({'n': who[1], 't': limpo, 'ts': now})
                return self.send_json(200, {'ok': True})
            if p == '/api/tel/reg':
                # DarkCell: regista o número do jogador para receber SMS (o número vem do save do jogador)
                num = re.sub(r'[^0-9]', '', str(d.get('num') or ''))
                if not re.fullmatch(r'9[0-9]{8}', num):
                    return self.send_json(400, {'erro': 'Número inválido.'})
                dono = c.execute('SELECT v FROM kv WHERE k=?', ('tel:' + num,)).fetchone()
                if dono and int(dono[0]) != u['id']:
                    return self.send_json(409, {'erro': 'Este número já pertence a outro jogador.'})
                antigo = c.execute('SELECT v FROM kv WHERE k=?', ('telu:' + str(u['id']),)).fetchone()
                if antigo and antigo[0] != num:
                    c.execute('DELETE FROM kv WHERE k=?', ('tel:' + antigo[0],))
                c.execute('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=?', ('tel:' + num, str(u['id']), str(u['id'])))
                c.execute('INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=?', ('telu:' + str(u['id']), num, num))
                return self.send_json(200, {'ok': True, 'num': num})
            if p == '/api/tel/quem':
                num = re.sub(r'[^0-9]', '', str(d.get('num') or ''))
                r2 = c.execute('SELECT v FROM kv WHERE k=?', ('tel:' + num,)).fetchone()
                if not r2:
                    return self.send_json(404, {'erro': 'Número não encontrado na rede DarkCell.'})
                w = c.execute('SELECT id, nome FROM users WHERE id=?', (int(r2[0]),)).fetchone()
                if not w:
                    return self.send_json(404, {'erro': 'Número não encontrado na rede DarkCell.'})
                return self.send_json(200, {'nome': w['nome'], 'num': num, 'eu': w['id'] == u['id']})
            if p == '/api/tel/msg':
                num = re.sub(r'[^0-9]', '', str(d.get('para') or ''))
                txt = str(d.get('txt') or '')[:140]
                limpo, hits, bloq, motivo = filtrar(txt)
                if bloq:
                    return self.send_json(400, {'erro': motivo or 'Mensagem bloqueada.'})
                txt = limpo
                if not txt:
                    return self.send_json(400, {'erro': 'Mensagem vazia.'})
                agora = time.time()
                ult = SMS_T.get(u['id'], [])
                ult = [x for x in ult if agora - x < 60]
                if len(ult) >= 15:
                    return self.send_json(429, {'erro': 'Calma! Muitos SMS seguidos. Espera um minuto.'})
                ult.append(agora); SMS_T[u['id']] = ult
                r2 = c.execute('SELECT v FROM kv WHERE k=?', ('tel:' + num,)).fetchone()
                if not r2:
                    return self.send_json(404, {'erro': 'Número não encontrado na rede DarkCell.'})
                para = int(r2[0])
                if para == u['id']:
                    return self.send_json(400, {'erro': 'Não podes mandar SMS a ti mesmo.'})
                c.execute('INSERT INTO sms(de, para, txt, ts) VALUES(?,?,?,?)', (u['id'], para, txt, agora))
                _ev(para, {'t': 'sms', 'de': u['nome'], 'num': str(d.get('meu') or ''), 'txt': txt})
                return self.send_json(200, {'ok': True})
            if p == '/api/tel/caixa':
                rs = c.execute('''SELECT s.id, s.de, s.para, s.txt, s.ts, ud.nome AS den, up.nome AS paran,
                                  CASE WHEN s.de=? THEN (SELECT v FROM kv WHERE k='telu:' || CAST(s.para AS TEXT)) ELSE (SELECT v FROM kv WHERE k='telu:' || CAST(s.de AS TEXT)) END AS num
                                  FROM sms s JOIN users ud ON ud.id=s.de JOIN users up ON up.id=s.para
                                  WHERE s.de=? OR s.para=? ORDER BY s.id DESC LIMIT 120''', (u['id'], u['id'], u['id'])).fetchall()
                return self.send_json(200, {'eu': u['id'], 'msgs': [{'id': r2['id'], 'de': r2['de'], 'para': r2['para'], 'den': r2['den'], 'paran': r2['paran'], 'num': r2['num'] or '', 'txt': r2['txt'], 'ts': r2['ts']} for r2 in rs]})
            if p == '/api/logout':
                c.execute('DELETE FROM sessions WHERE token=?', (self.headers.get('Authorization', '')[7:],))
                TOKC.pop(self.headers.get('Authorization', '')[7:], None)
                return self.send_json(200, {'ok': True})
        return self.send_json(404, {'erro': 'Rota desconhecida'})

    def trends(self, c, u, d):
        uid, now = u['id'], time.time()
        op = str(d.get('op') or 'feed')
        day = time.strftime('%Y-%m-%d', time.gmtime(now + 3600))  # Angola (UTC+1)
        key = 'trends:ao:today'
        legacy_key = 'trends:ao:' + day
        if getattr(pedb, 'PG', False):
            has_legacy = c.execute('SELECT 1 FROM kv WHERE k=?', (legacy_key,)).fetchone() if op == 'feed' else None
            if op in ('submit', 'like') or has_legacy:
                c.execute('INSERT OR IGNORE INTO kv VALUES(?, ?)', (key, json.dumps({'day': day, 'items': []}, separators=(',', ':'))))
                c.execute('SELECT v FROM kv WHERE k=? FOR UPDATE', (key,)).fetchone()
        row = c.execute('SELECT v FROM kv WHERE k=?', (key,)).fetchone()
        try:
            saved = json.loads(row[0]) if row and row[0] else {}
            state = saved.get('items', []) if isinstance(saved, dict) and saved.get('day') == day else []
            if not state:
                legacy = c.execute('SELECT v FROM kv WHERE k=?', (legacy_key,)).fetchone()
                legacy_items = json.loads(legacy[0]) if legacy and legacy[0] else []
                state = legacy_items if isinstance(legacy_items, list) else []
            if not isinstance(state, list):
                state = []
        except Exception:
            state = []
        legacy_day_row = c.execute('SELECT v FROM kv WHERE k=?', (legacy_key,)).fetchone()
        if legacy_day_row:
            c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (key, json.dumps({'day': day, 'items': state}, ensure_ascii=False, separators=(',', ':'))))
            c.execute('DELETE FROM kv WHERE k=?', (legacy_key,))
        by_id = {t['id']: t for t in TREND_CHALLENGES}

        def view(entry):
            likes = entry.get('likes') if isinstance(entry.get('likes'), list) else []
            return {'id': entry.get('id'), 'nick': str(entry.get('n') or 'Jogador')[:24],
                    'txt': str(entry.get('txt') or '')[:140], 'ts': float(entry.get('ts') or 0),
                    'likes': len(likes), 'ml': uid in likes, 'mine': entry.get('u') == uid,
                    'with': str(entry.get('wn') or '')[:80]}

        if op == 'submit':
            if MUTE.get(uid, 0) > now:
                return self.send_json(429, {'ok': False, 'erro': f'Estás silenciado(a) por mais {round(MUTE[uid] - now)} s.'})
            tid = str(d.get('trend') or '')[:24]
            trend = by_id.get(tid)
            if not trend:
                return self.send_json(400, {'ok': False, 'erro': 'Este desafio já não está disponível.'})
            existing = next((x for x in state if x.get('u') == uid and x.get('trend') == tid), None)
            if existing:
                return self.send_json(200, {'ok': True, 'duplicate': True, 'entry': view(existing)})
            if len(state) >= 600:
                return self.send_json(429, {'ok': False, 'erro': 'O quadro de hoje está cheio. Volta amanhã para o próximo trend.'})

            me = PLAYERS.get(uid)
            place_id = str(trend.get('place') or '')
            if place_id and not _trend_place_matches(place_id, me, now):
                place = TREND_PLACES.get(place_id, {}).get('name', 'o local deste desafio')
                return self.send_json(400, {'ok': False, 'ready': False,
                                            'erro': f'📍 Para participar, vai primeiro a {place}.'})

            friend_id, friend_name = 0, ''
            participant_ids = []
            if trend.get('friend'):
                friend_id = int(_num(d.get('fid'), 0, 1e12))
                if not friend_id or friend_id == uid:
                    return self.send_json(400, {'ok': False, 'erro': 'Escolhe um kamba da tua lista de amigos.'})
                participant_ids = [friend_id]
            else:
                raw_ids = d.get('participants', [])
                if raw_ids is None:
                    raw_ids = []
                if not isinstance(raw_ids, list) or len(raw_ids) > 3:
                    return self.send_json(400, {'ok': False, 'erro': 'A lista de participantes não é válida.'})
                try:
                    participant_ids = [int(x) for x in raw_ids]
                except (TypeError, ValueError, OverflowError):
                    return self.send_json(400, {'ok': False, 'erro': 'A lista de participantes não é válida.'})
                if len(participant_ids) != len(set(participant_ids)):
                    return self.send_json(400, {'ok': False, 'erro': 'Cada kamba só pode aparecer uma vez no grupo.'})
                low, high = _trend_participant_limits(trend)
                if not low <= len(participant_ids) <= high:
                    if low == high == 1:
                        message = 'Escolhe um kamba aceite para fazerem este desafio.'
                    elif low:
                        message = f'Este desafio precisa de {low} a {high} kambas contigo.'
                    else:
                        message = f'Este desafio aceita no máximo {high} kambas contigo.'
                    return self.send_json(400, {'ok': False, 'erro': message})

            if participant_ids:
                if uid in participant_ids or any(pid <= 0 or pid > 1e12 for pid in participant_ids):
                    return self.send_json(400, {'ok': False, 'erro': 'Escolhe outros jogadores como participantes.'})
                if not me or now - float(me.get('t') or 0) > MP_TIMEOUT:
                    return self.send_json(400, {'ok': False, 'erro': 'Entra na cidade online antes de fazer este desafio com kambas.'})
                if not trend.get('friend') and trend.get('mode') not in ('group', 'solo_group'):
                    return self.send_json(400, {'ok': False, 'erro': 'Este desafio é individual.'})
                if not all(c.execute('SELECT 1 FROM amigos WHERE uid=? AND fid=? AND ok=1', (uid, pid)).fetchone()
                           and c.execute('SELECT 1 FROM amigos WHERE uid=? AND fid=? AND ok=1', (pid, uid)).fetchone()
                           for pid in participant_ids):
                    return self.send_json(400, {'ok': False, 'erro': 'Só podes incluir kambas com amizade aceite dos dois lados.'})
                if len(participant_ids) > 1 and not trend.get('group') and trend.get('mode') != 'solo_group':
                    return self.send_json(400, {'ok': False, 'erro': 'Este desafio aceita apenas uma dupla.'})

                names = []
                verified_players = [me]
                for pid in participant_ids:
                    pal = PLAYERS.get(pid)
                    if not pal or now - float(pal.get('t') or 0) > MP_TIMEOUT:
                        return self.send_json(400, {'ok': False, 'erro': 'Todos os kambas precisam de estar online no desafio.'})
                    if me.get('room') != pal.get('room') or me.get('sh') != pal.get('sh'):
                        return self.send_json(400, {'ok': False, 'erro': 'Todos os kambas precisam de estar na mesma zona da cidade.'})
                    if _mp_is_street(me.get('room')) and any(
                            math.hypot(float(other.get('x') or 0) - float(pal.get('x') or 0),
                                       float(other.get('z') or 0) - float(pal.get('z') or 0)) > 35
                            for other in verified_players):
                        return self.send_json(400, {'ok': False, 'erro': 'Aproximem-se a menos de 35 m uns dos outros para fazer o desafio.'})
                    if place_id and not _trend_place_matches(place_id, pal, now):
                        return self.send_json(400, {'ok': False, 'erro': 'Todos os kambas precisam de estar no local indicado no desafio.'})
                    friend = c.execute('SELECT nome FROM users WHERE id=?', (pid,)).fetchone()
                    if not friend:
                        return self.send_json(404, {'ok': False, 'erro': 'Um dos kambas já não existe.'})
                    names.append(str(friend['nome'])[:24])
                    verified_players.append(pal)
                friend_id = participant_ids[0] if len(participant_ids) == 1 else 0
                friend_name = ', '.join(names)[:80]

            required_emote = str(trend.get('emote') or '')
            if required_emote:
                actors = [me] + [PLAYERS.get(pid) for pid in participant_ids]
                if not all(_trend_emote_recent(required_emote, actor, place_id, now) for actor in actors):
                    action = TREND_EMOTE_NAMES.get(required_emote, 'a acção pedida')
                    return self.send_json(400, {'ok': False, 'ready': False,
                                                'erro': f'🎭 Faz primeiro {action} no local do desafio; fica validada por {TREND_EMOTE_WINDOW} segundos.'})

            txt = str(d.get('txt') or '').strip()[:140]
            limpo, hits, bloqueado, motivo = filtrar(txt)
            if bloqueado:
                return self.send_json(400, {'ok': False, 'erro': motivo or 'Essa publicação não passa no filtro.'})
            if not limpo:
                return self.send_json(400, {'ok': False, 'erro': 'Escreve uma participação para este desafio.'})
            tag = trend['tag']
            if tag.lower() not in limpo.lower():
                limpo = (limpo + ' ' + tag)[:140]
            entry = {'id': secrets.token_urlsafe(9), 'trend': tid, 'u': uid, 'n': str(u['nome'])[:24],
                     'txt': limpo, 'ts': now, 'likes': [], 'fid': friend_id or None,
                     'pids': participant_ids, 'wn': friend_name}
            state.insert(0, entry)
            c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (key, json.dumps({'day': day, 'items': state}, ensure_ascii=False, separators=(',', ':'))))
            for pid in participant_ids:
                _ev(pid, {'t': 'trend', 'a': 'grupo' if len(participant_ids) > 1 else 'dupla',
                          'de': str(u['nome'])[:24], 'id': uid, 'tag': tag})
            return self.send_json(200, {'ok': True, 'duplicate': False, 'entry': view(entry)})

        if op == 'like':
            entry_id = str(d.get('id') or '')[:32]
            entry = next((x for x in state if x.get('id') == entry_id), None)
            if not entry:
                return self.send_json(404, {'ok': False, 'erro': 'Esta participação já não aparece no trend de hoje.'})
            if entry.get('u') == uid:
                return self.send_json(400, {'ok': False, 'erro': 'Não podes gostar da tua própria participação.'})
            likes = entry.get('likes') if isinstance(entry.get('likes'), list) else []
            if uid in likes:
                likes.remove(uid)
                on = False
            else:
                likes.append(uid)
                on = True
                _ev(entry.get('u'), {'t': 'trend', 'a': 'like', 'de': str(u['nome'])[:24], 'id': uid, 'tag': by_id.get(entry.get('trend'), {}).get('tag', '#TrendAO')})
            entry['likes'] = likes
            c.execute('INSERT OR REPLACE INTO kv VALUES(?, ?)', (key, json.dumps({'day': day, 'items': state}, ensure_ascii=False, separators=(',', ':'))))
            return self.send_json(200, {'ok': True, 'on': on, 'likes': len(likes)})

        if op != 'feed':
            return self.send_json(400, {'ok': False, 'erro': 'Operação inválida.'})
        day_num = int(time.strftime('%j', time.gmtime(now + 3600)))
        featured_ids = {TREND_CHALLENGES[(day_num + i) % len(TREND_CHALLENGES)]['id'] for i in range(3)}
        trends = []
        for trend in TREND_CHALLENGES:
            entries = [x for x in state if x.get('trend') == trend['id']]
            entries.sort(key=lambda x: (-len(x.get('likes') or []), -float(x.get('ts') or 0)))
            mine = next((x for x in entries if x.get('u') == uid), None)
            place_id = str(trend.get('place') or '')
            place = TREND_PLACES.get(place_id)
            low, high = _trend_participant_limits(trend)
            trends.append({'id': trend['id'], 'tag': trend['tag'], 'title': trend['title'], 'ico': trend['ico'],
                           'prompt': trend['prompt'], 'format': trend.get('format', ''),
                           'inspiration': trend.get('inspiration', ''), 'mode': trend.get('mode', 'solo'),
                           'friend': bool(trend.get('friend')), 'travel': bool(trend.get('travel')),
                           'placeId': place_id or None, 'place': place.get('name') if place else '',
                           'atPlace': not place_id or _trend_place_matches(place_id, PLAYERS.get(uid), now),
                           'action': trend.get('emote') or None,
                           'actionName': TREND_EMOTE_NAMES.get(str(trend.get('emote') or ''), ''),
                           'actionReady': not trend.get('emote') or _trend_emote_recent(trend.get('emote'), PLAYERS.get(uid), place_id, now),
                           'groupMin': low, 'groupMax': high,
                           'featured': trend['id'] in featured_ids, 'count': len(entries),
                           'joined': bool(mine), 'entries': [view(x) for x in entries[:3]]})
        return self.send_json(200, {'ok': True, 'day': day, 'trends': trends})


def seed_dev():
    """cria (ou promove) a conta do criador do jogo — entra sempre como administrador"""
    if not DEV_EMAIL:
        return
    try:
        with db() as c:
            u = c.execute('SELECT id, adm FROM users WHERE email=?', (DEV_EMAIL,)).fetchone()
            if u:
                if not u['adm']:
                    c.execute('UPDATE users SET adm=1 WHERE id=?', (u['id'],))
                    print(f'★ Conta do criador promovida a administrador: {DEV_EMAIL}')
                return
            nome = DEV_NOME or 'Criador'
            for i in range(2, 20):   # o nome tem de ser único
                if not c.execute('SELECT 1 FROM users WHERE nome=? COLLATE NOCASE', (nome,)).fetchone():
                    break
                nome = f'{DEV_NOME}{i}'
            senha = DEV_SENHA or secrets.token_urlsafe(9)
            salt = secrets.token_hex(16)
            c.execute('INSERT INTO users(nome,email,salt,hash,adulto,avatar,criado) VALUES(?,?,?,?,?,?,?)',
                      (nome, DEV_EMAIL, salt, hash_pw(senha, salt), 1,
                       json.dumps({'base': 'ndalu', 'genero': 'M'}), time.time()))
            c.execute('UPDATE users SET adm=1 WHERE email=?', (DEV_EMAIL,))
            if DEV_SENHA:
                print(f'★ Conta do criador pronta: {DEV_EMAIL} (senha definida pela variável DEV_SENHA)')
            else:
                print(f'★★ CONTA DO CRIADOR: {DEV_EMAIL} · senha inicial: {senha} · guarda-a e muda-a no jogo (ou define DEV_SENHA no servidor)')
    except Exception as e:
        print('seed_dev falhou:', e)


if __name__ == '__main__':
    try:   # cada jogador ligado gasta 1 ficheiro (socket): sobe o limite do processo (por omissão 1024) até ao máximo permitido
        import resource
        _sl, _hl = resource.getrlimit(resource.RLIMIT_NOFILE)
        _alvo = 65536 if _hl == resource.RLIM_INFINITY else min(_hl, 65536)
        if _sl != resource.RLIM_INFINITY and _sl < _alvo:
            resource.setrlimit(resource.RLIMIT_NOFILE, (_alvo, _hl))
    except Exception:
        pass
    port = int(os.environ.get('PORT', 8080))
    seed_dev()   # a conta do criador existe sempre e é administradora
    print(f'Próxima Encarnação a correr em http://0.0.0.0:{port}  (jogo 3D em /)' + (f'  [nó {NODE}/{NODES}]' if CLUSTER else ''))
    class Srv(ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True
        request_queue_size = 4096   # fila de ligações maior: sem 'connection reset' em picos
        def handle_error(self, request, client_address):
            import sys
            if isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
                return  # o cliente fechou a ligação — inofensivo
            super().handle_error(request, client_address)
    print(f'[nó {NODE}] base de dados: {pedb.descr()}  · cidades de {SHARD_CAP} · gravação a cada {SAVE_S}s · ritmo x{POLL_MUL}', flush=True)
    if CLUSTER:
        threading.Thread(target=_cluster_loop, daemon=True, name='cluster').start()
    srv = Srv((os.environ.get('BIND', '0.0.0.0'), port), H)
    def _parar(*_):   # Northflank / Docker param com SIGTERM: fecha sem erros
        threading.Thread(target=srv.shutdown, daemon=True).start()
    signal.signal(signal.SIGTERM, _parar)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    print(f'[nó {NODE}] parado.', flush=True)
