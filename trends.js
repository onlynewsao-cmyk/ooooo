/* =========================================================
   KUÍa TRENDS — desafios diários ligados às amizades,
   aos jogadores online e às viagens pelo país.
   ========================================================= */
const TREND_STATE = { list: [], day: '', ts: 0, loading: false, fail: false, uid: null, compose: null };
let TREND_SHARED_ID = ''; try { TREND_SHARED_ID = new URLSearchParams(location.search).get('trend') || ''; } catch (e) { }

(function () {
  const style = document.createElement('style');
  style.textContent = `
    .trend-board{margin:10px 0 14px;color:#f5f5f7}
    .trend-card{margin:9px 0;padding:11px;border:1px solid #343440;border-radius:14px;background:linear-gradient(145deg,#191922,#111117)}
    .trend-head{display:flex;align-items:center;gap:9px}.trend-ico{font-size:25px}.trend-head>div{min-width:0;flex:1}.trend-head b{display:block;font-size:12.5px}.trend-head small,.trend-copy{font-size:10.5px;color:#b7b7c2;line-height:1.4}
    .trend-feature{font-size:9px;color:#ffd166;background:#473519;border-radius:8px;padding:4px 6px;white-space:nowrap}
    .trend-copy{margin:8px 0}.trend-acts{display:flex;gap:6px;align-items:center}.trend-acts .pbtn{flex:1}.trend-friend{width:100%;margin:3px 0 7px;padding:8px;border:1px solid #3a3946;border-radius:9px;background:#17171e;color:#eee;font-size:11px}
    .trend-entry{display:flex;align-items:center;gap:7px;margin-top:6px;padding:7px 8px;border-radius:9px;background:#ffffff09}.trend-entry>div{min-width:0;flex:1}.trend-entry b{display:block;font-size:10.5px}.trend-entry small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#bdbdc7;font-size:10px}.trend-entry button{padding:5px 7px;border-radius:8px;background:#2a2028;color:#fff;font-size:10px}
    .trend-empty{padding:9px;border:1px dashed #393945;border-radius:10px;color:#aaa;font-size:10.5px;text-align:center}
  `;
  document.head.appendChild(style);
})();

function trendNearbyFriends() {
  const friends = (VR.amigos && VR.amigos.amigos) || [];
  return friends.filter(f => {
    const o = typeof MP !== 'undefined' && MP.others && MP.others.get(f.id);
    return f.on && o && o.d != null && Number(o.d) <= 35;
  });
}

async function trendRefresh(force) {
  if (typeof Acc === 'undefined' || !Acc.online || !Acc.token) return;
  const uid = Acc.user && Acc.user.id;
  if (TREND_STATE.uid !== uid) { TREND_STATE.list = []; TREND_STATE.day = ''; TREND_STATE.ts = 0; TREND_STATE.fail = false; TREND_STATE.uid = uid; }
  if (!force && Date.now() - TREND_STATE.ts < 30000) return;
  TREND_STATE.ts = Date.now(); TREND_STATE.loading = true;
  const [r, a] = await Promise.all([vrApi('trends', { op: 'feed' }), vrApi('amigos', { op: 'list' })]);
  TREND_STATE.loading = false;
  if (r && r.ok) { TREND_STATE.list = r.trends || []; TREND_STATE.day = r.day || ''; TREND_STATE.fail = false; }
  else TREND_STATE.fail = true;
  if (a && a.ok) VR.amigos = a;
  if (typeof phoneApp !== 'undefined' && phoneApp === 'kuia' && typeof renderPhone === 'function') renderPhone(true);
}

function trendShare(id) {
  const t = TREND_STATE.list.find(x => x.id === id);
  if (!t || typeof shareGameContent !== 'function') return;
  const url = new URL('/', location.href); url.searchParams.set('trend', t.id);
  shareGameContent(`${t.tag} — ${t.title}. Vem participar comigo na Próxima Encarnação!`, url.href, 'Desafio Kuia');
}
function trendParticipate(id) {
  const t = TREND_STATE.list.find(x => x.id === id);
  if (!t) return toast('A carregar os desafios de hoje. Tenta outra vez daqui a pouco.');
  if (!vrOnline()) return toast('Entra online para participar nos trends da comunidade.');
  if (t.joined) return toast('✅ Já participaste neste desafio hoje. Volta amanhã para a nova ronda!');
  if (t.travel && !(G.viag && Number(G.viag.n) > 0)) return toast('🧭 Primeiro faz uma viagem no jogo — comboio, autocarro ou avião — e depois conta onde chegaste.');
  let fid = 0, friendName = '';
  if (t.friend) {
    const sel = document.getElementById('trendFriend_' + id);
    fid = Number(sel && sel.value) || 0;
    const pal = trendNearbyFriends().find(f => Number(f.id) === fid);
    if (!pal) return toast('🤝 Escolhe um kamba online que esteja a menos de 35 m de ti.');
    friendName = pal.nick;
  }
  TREND_STATE.compose = { id, fid, friendName };
  const safeId = String(id).replace(/[^a-z0-9_-]/gi, '');
  openModal(`<div class="trend-compose"><div style="font-size:34px;text-align:center">${t.ico || '🔥'}</div><h3 style="text-align:center;margin:4px 0 8px">Participar em ${esc(t.tag)}</h3><p class="apnote">${esc(t.prompt)}${friendName ? `<br>🤝 Com ${esc(friendName)}` : ''}</p><form onsubmit="event.preventDefault();trendSubmit('${safeId}')"><textarea id="trendCaption" maxlength="120" required placeholder="Escreve a tua participação…" style="box-sizing:border-box;width:100%;min-height:88px;padding:11px;border:1px solid #3a3946;border-radius:12px;background:#17171e;color:#fff;font:inherit;resize:vertical"></textarea><div class="choices"><button class="btn btn-yel" type="submit">Publicar no desafio</button><button class="btn btn-ghost" type="button" onclick="TREND_STATE.compose=null;closeModal()">Cancelar</button></div></form></div>`);
  setTimeout(() => { const input = document.getElementById('trendCaption'); if (input) input.focus(); }, 0);
}
async function trendSubmit(id) {
  const t = TREND_STATE.list.find(x => x.id === id), draft = TREND_STATE.compose;
  if (!t || !draft || draft.id !== id) return;
  if (!vrOnline()) return toast('Entra online para participar nos trends da comunidade.');
  if (t.joined) { TREND_STATE.compose = null; closeModal(); return toast('✅ Já participaste neste desafio hoje.'); }
  if (t.travel && !(G.viag && Number(G.viag.n) > 0)) return toast('🧭 Faz primeiro uma viagem no jogo e tenta outra vez.');
  const input = document.getElementById('trendCaption');
  const caption = String(input && input.value || '').replace(/\s+/g, ' ').trim();
  if (caption.length < 2) return toast('Escreve uma participação antes de publicar.');
  let place = '';
  if (t.travel && G.cidade) place = ` 📍 ${G.cidade.mun}, ${G.cidade.prov}`;
  const duo = draft.friendName ? ` 🤝 com ${draft.friendName}` : '';
  const tail = `${place}${duo} ${t.tag}`;
  const txt = `${caption.slice(0, Math.max(0, 140 - tail.length)).trim()}${tail}`.slice(0, 140);
  const payload = { op: 'submit', trend: id, txt };
  if (draft.fid) payload.fid = draft.fid;
  const r = await vrApi('trends', payload);
  if (!r || !r.ok) return toast('🚫 ' + ((r && r.erro) || 'Não foi possível registar a participação. Tenta outra vez.'));
  TREND_STATE.compose = null;
  closeModal();
  if (r.duplicate) toast('Já tinhas participado hoje neste trend. A próxima ronda chega amanhã.');
  else toast(`🔥 Participação registada em ${t.tag}${draft.friendName ? ' com ' + draft.friendName : ''}!`);
  await trendRefresh(true);
}
async function trendLike(id) {
  const r = await vrApi('trends', { op: 'like', id });
  if (!r || !r.ok) return toast('🚫 ' + ((r && r.erro) || 'Sem ligação ao servidor.'));
  await trendRefresh(true);
}
function trendFocusShared() {
  if (!TREND_SHARED_ID) return;
  const el = document.getElementById('trendCard_' + TREND_SHARED_ID) || document.getElementById('trendEntry_' + TREND_SHARED_ID);
  if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.style.outline = '2px solid #ffd166'; setTimeout(() => { el.style.outline = ''; }, 3500); }
}

function trendsKuiaHTML() {
  let h = '<div class="trend-board"><div class="apsec">🔥 Trends e desafios de hoje</div>';
  if (TREND_STATE.fail) return h + '<div class="trend-empty">Sem ligação ao servidor dos desafios. Toca em atualizar ou tenta mais tarde.</div><button class="pbtn sm" onclick="trendRefresh(true)">🔄 Atualizar trends</button></div>';
  if (!TREND_STATE.list.length) return h + `<div class="trend-empty">${TREND_STATE.loading ? 'A procurar os desafios de hoje…' : 'Liga-te à conta online para veres os trends da comunidade.'}</div></div>`;
  h += `<p class="apnote">${TREND_STATE.day ? 'Ronda de ' + esc(TREND_STATE.day) + ' · ' : ''}Escreve uma participação no quadro real da comunidade. Os trends reiniciam todos os dias.</p>`;
  const pals = trendNearbyFriends();
  for (const t of TREND_STATE.list.slice().sort((a, b) => Number(b.featured) - Number(a.featured))) {
    const friendSelect = t.friend ? (pals.length
      ? `<select class="trend-friend" id="trendFriend_${t.id}"><option value="">Escolhe um kamba ao teu lado</option>${pals.map(f => `<option value="${f.id}">${esc(f.nick)}</option>`).join('')}</select>`
      : `<div class="trend-empty">Este desafio precisa de um amigo aceite na lista e online a menos de 35 m. <button class="bwe-l" onclick="vrConvidarAmigo()">🔗 Convidar amigo</button></div>`) : '';
    const entries = (t.entries || []).length ? t.entries.map(e => `<div class="trend-entry" id="trendEntry_${e.id}"><div><b>${esc(e.nick)}${e.with ? ' + ' + esc(e.with) : ''}</b><small>${esc(e.txt)}</small></div>${e.mine ? `<button disabled>❤️ ${e.likes}</button>` : `<button onclick="trendLike('${e.id}')">${e.ml ? '❤️' : '🤍'} ${e.likes}</button>`}</div>`).join('') : '<div class="trend-empty">Ainda ninguém participou — podes ser o primeiro!</div>';
    const actionLabel = t.joined ? '✅ Já participaste hoje' : t.friend ? '🤝 Participar com o kamba' : '✍️ Participar';
    const button = t.friend && !pals.length ? '' : `<button class="pbtn sm" ${t.joined ? 'disabled' : ''} onclick="trendParticipate('${t.id}')">${actionLabel}</button>`;
    const share = shareGameButton(`${t.tag} — ${t.title}. ${t.prompt}`, (() => { const u = new URL('/', location.href); u.searchParams.set('trend', t.id); return u.href; })(), 'Trend Kuia');
    h += `<article class="trend-card" id="trendCard_${t.id}"><div class="trend-head"><span class="trend-ico">${t.ico}</span><div><b>${esc(t.tag)} · ${esc(t.title)}</b><small>${t.count} participação${t.count === 1 ? '' : 'ões'} hoje</small></div>${t.featured ? '<span class="trend-feature">🔥 EM ALTA</span>' : ''}</div><p class="trend-copy">${esc(t.prompt)}</p>${friendSelect}<div class="trend-acts">${button}${share}</div><div>${entries}</div></article>`;
  }
  h += '<p class="apnote">Desafio de viagem: faz primeiro uma viagem no mapa, de comboio, autocarro ou avião. Desafio de dupla: encontra um kamba online perto de ti na cidade.</p></div>';
  return h;
}

// Kuia mostra apenas desafios e interações reais servidas pelo servidor.
{
  const _kuiaView = PHONE_VIEWS.kuia;
  PHONE_VIEWS.kuia = function () { return _kuiaView.apply(this, arguments) + trendsKuiaHTML(); };
  const _phoneOpen = phoneOpen;
  phoneOpen = function (id) {
    const r = _phoneOpen.apply(this, arguments);
    if (id === 'kuia') trendRefresh().then(() => setTimeout(trendFocusShared, 80));
    return r;
  };
  const _p2OpenApp = p2OpenApp;
  p2OpenApp = function (id) {
    const r = _p2OpenApp.apply(this, arguments);
    if (id === 'kuia') trendRefresh().then(() => setTimeout(trendFocusShared, 80));
    return r;
  };
}
setInterval(() => { try { if (phoneApp === 'kuia') trendRefresh(); } catch (e) { } }, 60000);
