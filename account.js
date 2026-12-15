/* =========================================================
   PRÓXIMA ENCARNAÇÃO — Contas de jogador
   Online (server.py) com recurso a contas locais no navegador.
   ========================================================= */
/* identidade do aparelho (anti-multiconta): aleatório, guardado no aparelho; não identifica a pessoa */
let DEV_ID = ''; try { DEV_ID = localStorage.getItem('pe3d_dev') || ''; if (!DEV_ID) { DEV_ID = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('pe3d_dev', DEV_ID); } } catch (e) { DEV_ID = 'x' + Math.random().toString(36).slice(2); }
const Acc = (() => {
  const SK = 'pe3d_session_v2', UK = 'pe3d_users_v2';
  let online = false, sess = null, saveTimer = null, pending = null, lastSent = 0, saveMs = 15000, saveFlight = Promise.resolve();
  const ls = {
    get: k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { } },
    del: k => { try { localStorage.removeItem(k); } catch (e) { } },
  };
  async function api(path, body, method) {
    const h = { 'Content-Type': 'application/json' };
    if (sess && sess.token) h.Authorization = 'Bearer ' + sess.token;
    const r = await fetch('/api/' + path, { method: method || (body ? 'POST' : 'GET'), headers: h, body: body ? JSON.stringify(body) : undefined });
    let d = {}; try { d = await r.json(); } catch (e) { }
    if (!r.ok) { const err = new Error(d.erro || 'Erro de ligação ao servidor.'); err.status = r.status; err.captcha = d.captcha || 0; throw err; }
    return d;
  }
  async function hash(senha, salt) {
    try {
      const enc = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', enc.encode(senha), 'PBKDF2', false, ['deriveBits']);
      const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: enc.encode(salt), iterations: 60000, hash: 'SHA-256' }, key, 256);
      return [...new Uint8Array(bits)].map(b => b.toString(16).padStart(2, '0')).join('');
    } catch (e) { // contexto sem crypto.subtle
      let h1 = 0x811c9dc5, s = salt + ':' + senha;
      for (let r = 0; r < 4000; r++) for (let i = 0; i < s.length; i++) { h1 ^= s.charCodeAt(i) + r; h1 = Math.imul(h1, 16777619) >>> 0; }
      return 'f' + h1.toString(16);
    }
  }
  const rnd = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('');
  const localKey = (id, t) => `pe3d_${t}_${id}`;
  const NOME_RE = /^[\wÀ-ÖØ-öø-ÿ]+(?: [\wÀ-ÖØ-öø-ÿ]+)*$/;
  const checkNome = (nome) => {   // regras de formato; figuras públicas e unicidade são confirmadas no servidor
    const nm = (nome || '').trim().replace(/\s+/g, ' ');
    if (nm.length < 2) throw new Error('O nome precisa de pelo menos 2 letras.');
    if (nm.length > 24) throw new Error('O nome pode ter no máximo 24 caracteres.');
    if (!NOME_RE.test(nm) || !/[A-Za-zÀ-ÖØ-öø-ÿ]/.test(nm)) throw new Error('O nome só pode ter letras, números e _ (sem emojis nem símbolos). Ex.: draka, _draka_, draka_4.');
    return nm;
  };
  const check = (d) => {
    d.nome = checkNome(d.nome);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email || '')) throw new Error('E-mail inválido.');
    if (!d.senha || d.senha.length < 6) throw new Error('A senha precisa de pelo menos 6 caracteres.');
  };
  function result(user, save, meta) {
    if (!online) { save = ls.get(localKey(user.id, 's')); meta = ls.get(localKey(user.id, 'm')); }
    else { const c = ls.get(localKey('o' + user.id, 's')); if (!save && c) save = c; }
    return { user, save: save || null, meta: meta || { karmaBonus: 0, vidas: [] } };
  }
  function homeIds(value) { return Array.isArray(value) ? [...new Set(value.filter(x => typeof x === 'string'))] : []; }
  function homeClone(value) { try { return JSON.parse(JSON.stringify(value)); } catch (e) { return null; } }
  function homeStable(value) {
    if (Array.isArray(value)) return '[' + value.map(homeStable).join(',') + ']';
    if (value && typeof value === 'object') return '{' + Object.keys(value).sort().map(k => JSON.stringify(k) + ':' + homeStable(value[k])).join(',') + '}';
    return JSON.stringify(value);
  }
  function homeSame(a, b) { try { return homeStable(a) === homeStable(b); } catch (e) { return false; } }
  function homeSaveSent(save) {
    if (!save || typeof save !== 'object') return null;
    const v6 = save.v6 && typeof save.v6 === 'object' ? save.v6 : {};
    return { rev: Number(save.mpHomeRev) || 0, moveis: homeIds(save.moveis), stash: homeIds(save.moveisRoubo),
      casa: homeClone(save.casa), imoveis: homeClone(Array.isArray(save.imoveis) ? save.imoveis : []),
      v6casa: homeClone(v6.casa && typeof v6.casa === 'object' ? v6.casa : {}) };
  }
  function homeRebase(sent, current, server) {
    const base = new Set(sent), live = new Set(current), out = homeIds(server), have = new Set(out);
    for (const id of base) if (!live.has(id) && have.has(id)) { const i = out.indexOf(id); if (i >= 0) out.splice(i, 1); have.delete(id); }
    for (const id of live) if (!base.has(id) && !have.has(id)) { out.push(id); have.add(id); }
    return out;
  }
  function homeMergeObject(base, current, server) {
    const out = server && typeof server === 'object' && !Array.isArray(server) ? (homeClone(server) || {}) : {};
    const b = base && typeof base === 'object' && !Array.isArray(base) ? base : {};
    const c = current && typeof current === 'object' && !Array.isArray(current) ? current : {};
    for (const key of new Set([...Object.keys(b), ...Object.keys(c)])) {
      const hadBase = Object.prototype.hasOwnProperty.call(b, key), hadCurrent = Object.prototype.hasOwnProperty.call(c, key);
      if (hadBase !== hadCurrent || !homeSame(b[key], c[key])) {
        if (hadCurrent) out[key] = homeClone(c[key]); else delete out[key];
      }
    }
    return out;
  }
  function homeSaveAck(sent, response) {
    if (!sent || !response || !response.home || typeof G === 'undefined' || !G) return;
    const h = response.home, ackRev = Number(h.rev) || 0, curRev = Number(G.mpHomeRev) || 0;
    if (ackRev < curRev) return; // uma resposta antiga não pode desfazer uma transferência mais recente
    G.moveis = homeRebase(sent.moveis, homeIds(G.moveis), h.moveis);
    G.moveisRoubo = homeRebase(sent.stash, homeIds(G.moveisRoubo), h.stash);
    if (Array.isArray(G.imoveis)) G.imoveis = homeSame(sent.imoveis, G.imoveis) ? (homeClone(h.imoveis) || []) : G.imoveis;
    else if (sent.imoveis.length === 0) G.imoveis = homeClone(h.imoveis) || [];
    G.casa = homeMergeObject(sent.casa, G.casa, h.casa);
    if (h.v6Casa && typeof h.v6Casa === 'object') {
      G.v6 = G.v6 && typeof G.v6 === 'object' ? G.v6 : {};
      G.v6.casa = homeMergeObject(sent.v6casa, G.v6.casa, h.v6Casa);
    }
    G.mpHomeRev = ackRev;
    if (typeof MP !== 'undefined' && MP.homeStatus && Number(MP.homeStatus.owner) === Number(MP.me)) {
      MP.homeStatus.moveis = homeIds(h.moveis);
      MP.homeStatus.stash = homeIds(h.stash);
      MP.homeStatus.rev = ackRev;
      MP.homeStatus.security = Number(h.security) || 0;
      MP.homeStatus.open = !!h.open;
      MP.homeStatus.homeId = h.homeId || null;
      MP.homeStatus.identity = h.identity || null;
      MP.homeStatus.hasHome = !!h.hasHome;
    }
    const currentV6Casa = G.v6 && typeof G.v6 === 'object' && G.v6.casa && typeof G.v6.casa === 'object' ? G.v6.casa : {};
    const needsHomeSave = !homeSame(homeIds(G.moveis), homeIds(h.moveis))
      || !homeSame(homeIds(G.moveisRoubo), homeIds(h.stash))
      || !homeSame(G.casa, h.casa)
      || !homeSame(Array.isArray(G.imoveis) ? G.imoveis : [], Array.isArray(h.imoveis) ? h.imoveis : [])
      || !homeSame(currentV6Casa, h.v6Casa || {});
    if (needsHomeSave && typeof Acc !== 'undefined' && Acc && Acc.online && typeof Acc.persist === 'function') {
      try { Acc.persist(G, typeof meta !== 'undefined' ? meta : undefined); } catch (e) { }
    }
  }
  function sendSave(b) {
    const sent = homeSaveSent(b && b.save);
    const task = saveFlight.catch(() => { }).then(() => api('save', b)).then(d => { homeSaveAck(sent, d); return d; });
    saveFlight = task.then(() => undefined, () => undefined);
    return task;
  }
  return {
    get online() { return online; },
    get hasSession() { return !!sess; },
    get user() { return sess && sess.user; },
    get token() { return sess && sess.token; },
    async init() {
      if (location.protocol === 'file:') online = false;
      else {
        online = false;
        for (let i = 0; i < 2 && !online; i++) {   // 2 tentativas: redes móveis e arranques frios do servidor falham à primeira
          try {
            const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 8000);
            const r = await fetch('/api/ping', { signal: ctl.signal }); clearTimeout(t);
            const pj = r.ok ? await r.json() : {}; online = pj.ok === true;
            if (pj.save_s) saveMs = Math.max(10000, Math.min(120000, pj.save_s * 1000));   // o servidor decide o ritmo de gravação
          } catch (e) { }
          if (!online && !i) await new Promise(res => setTimeout(res, 1200));
        }
      }
      sess = ls.get(SK);   // a sessão nunca é deitada fora aqui: o restore decide (só um 401 a apaga)
      return online;
    },
    async restore() {
      if (!sess) return null;
      if (online) {
        try { const d = await api('me'); sess.user = d.user; ls.set(SK, sess); return result(d.user, d.save, d.meta); }
        catch (e) {
          if (e && e.status === 401) { sess = null; ls.del(SK); }   // token mesmo inválido/expirado
          // erro de rede ou 5xx (redeploy, arranque frio): manter a sessão para a próxima visita
          return null;
        }
      }
      if (sess.mode === 'online') return null;   // servidor inatingível agora — a sessão fica guardada
      try {
        const users = ls.get(UK) || {}; const u = Object.values(users).find(x => x.id === sess.user.id);
        if (!u) { sess = null; ls.del(SK); return null; }
        return result(pub(u));
      } catch (e) { return null; }
    },
    async register(d) {
      check(d);
      if (online) {
        let convite = ''; try { convite = new URLSearchParams(location.search).get('convite') || ''; } catch (e) { }
        const r = await api('register', Object.assign({}, d, { dv: DEV_ID, convite }));
        sess = { mode: 'online', token: r.token, user: r.user }; ls.set(SK, sess);
        const out = result(r.user, null, null); out.invite_from = r.invite_from || null; return out;
      }
      const users = ls.get(UK) || {}; const email = d.email.trim().toLowerCase();
      if (users[email]) throw new Error('Já existe uma conta com este e-mail neste dispositivo.');
      if (Object.values(users).some(x => (x.nome || '').toLowerCase() === d.nome.toLowerCase())) throw new Error('Este nome já está a ser usado neste dispositivo.');
      const salt = rnd();
      const u = { id: 'L' + Date.now().toString(36), nome: d.nome.trim().slice(0, 40), email, salt, hash: await hash(d.senha, salt), adulto: !!d.adulto, avatar: d.avatar || {} };
      users[email] = u; ls.set(UK, users); sess = { mode: 'local', user: pub(u) }; ls.set(SK, sess);
      return result(pub(u));
    },
    async login(email, senha, cap) {
      if (!email || !senha) throw new Error('Preenche o e-mail e a senha.');
      if (online) { const r = await api('login', Object.assign({ email, senha, dv: DEV_ID }, cap || {})); sess = { mode: 'online', token: r.token, user: r.user }; ls.set(SK, sess); if (r.aviso) setTimeout(() => { try { openModal(`<div class="mico">📨</div><h3 style="margin:0 0 4px">Mensagem da administração</h3><p class="center" style="line-height:1.5">${esc(String(r.aviso).slice(0, 300))}</p><div class="choices"><button class="btn btn-yel" onclick="closeModal()">Entendido</button></div>`); } catch (e) { } }, 1500); return result(r.user, r.save, r.meta); }
      const users = ls.get(UK) || {}; const u = users[email.trim().toLowerCase()];
      if (!u || u.hash !== await hash(senha, u.salt)) throw new Error('E-mail ou senha incorretos.');
      sess = { mode: 'local', user: pub(u) }; ls.set(SK, sess); return result(pub(u));
    },
    async updateProfile(patch) {
      if (!sess) return;
      if (online) { const r = await api('profile', patch); sess.user = r.user; }
      else {
        const users = ls.get(UK) || {}; const u = users[sess.user.email]; if (!u) return;
        Object.assign(u, patch); users[u.email] = u; ls.set(UK, users); sess.user = pub(u);
      }
      ls.set(SK, sess); return sess.user;
    },
    persist(save, meta) {
      if (!sess) return;
      const id = online ? 'o' + sess.user.id : sess.user.id;
      if (save) ls.set(localKey(id, 's'), save); else ls.del(localKey(id, 's'));
      if (meta) ls.set(localKey(id, 'm'), meta);
      if (!online) return;
      pending = { save: save || null, meta };
      clearTimeout(saveTimer);
      // a gravação local é imediata; para o servidor no máximo 1 vez a cada 15 s (menos carga com milhares de jogadores)
      saveTimer = setTimeout(() => { const b = pending; pending = null; lastSent = Date.now(); sendSave(b).catch(() => { }); }, Math.max(900, saveMs - (Date.now() - lastSent)));
    },
    async syncNow() {   // força a gravação antes de uma transferência multiplayer de mobília
      if (!online || !sess) return false;
      while (true) {
        clearTimeout(saveTimer);
        if (pending) {
          const b = pending; pending = null; lastSent = Date.now();
          try { await sendSave(b); }
          catch (e) { if (!pending) pending = b; throw e; }
          continue;
        }
        const flight = saveFlight;
        await flight;
        if (!pending && flight === saveFlight) return true;
      }
    },
    flush() {   // ao fechar/esconder o separador
      if (!pending || !online || !sess) return;
      clearTimeout(saveTimer); const b = pending, token = sess.token; pending = null; lastSent = Date.now();
      const task = saveFlight.catch(() => { }).then(() => fetch('/api/save', { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(b) }));
      saveFlight = task.then(() => undefined, () => undefined);
    },
    async logout() {
      try { await this.syncNow(); } catch (e) { }
      if (online) { try { await api('logout', {}); } catch (e) { } }
      sess = null; ls.del(SK);
    },
  };
  function pub(u) { return { id: u.id, nome: u.nome, email: u.email, adulto: !!u.adulto, avatar: u.avatar || {} }; }
})();
addEventListener('pagehide', () => { try { Acc.flush(); } catch (e) { } });
document.addEventListener('visibilitychange', () => { if (document.hidden) try { Acc.flush(); } catch (e) { } });
