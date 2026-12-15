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
    .trend-copy{margin:8px 0}.trend-meta,.trend-place{margin:5px 0;padding:6px 8px;border-radius:8px;background:#ffffff08;color:#c4c4ce;font-size:9.5px;line-height:1.4}.trend-place{border:1px solid #343440}.trend-place.ready{color:#b9f5d3;border-color:#2d6045;background:#173023}.trend-place.go{color:#ffe099;border-color:#6a5528;background:#302817}
    .trend-acts{display:flex;gap:6px;align-items:center}.trend-acts .pbtn{flex:1}.trend-friend{width:100%;margin:3px 0 7px;padding:8px;border:1px solid #3a3946;border-radius:9px;background:#17171e;color:#eee;font-size:11px}
    .trend-group{margin:5px 0 8px;padding:8px;border:1px solid #3a3946;border-radius:10px;background:#17171e}.trend-group-head{display:flex;justify-content:space-between;gap:8px;color:#ddd;font-size:10px}.trend-group-head small{color:#a8a8b4}.trend-group-list{display:flex;flex-wrap:wrap;gap:5px;margin-top:7px}.trend-group-list label{display:flex;align-items:center;gap:5px;padding:5px 7px;border:1px solid #393945;border-radius:8px;background:#ffffff08;color:#ddd;font-size:10px}.trend-group-list input{accent-color:#f4c542;margin:0}
    .trend-entry{display:flex;align-items:center;gap:7px;margin-top:6px;padding:7px 8px;border-radius:9px;background:#ffffff09}.trend-entry>div{min-width:0;flex:1}.trend-entry b{display:block;font-size:10.5px}.trend-entry small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:#bdbdc7;font-size:10px}.trend-entry button{padding:5px 7px;border-radius:8px;background:#2a2028;color:#fff;font-size:10px}
    .trend-empty{padding:9px;border:1px dashed #393945;border-radius:10px;color:#aaa;font-size:10.5px;text-align:center}
  `;
  document.head.appendChild(style);
})();

function trendNearbyFriends() {
  const friends = (VR.amigos && VR.amigos.amigos) || [];
  const room = typeof MP !== 'undefined' ? String(MP.room || '') : '';
  return friends.filter(f => {
    const o = typeof MP !== 'undefined' && MP.others && MP.others.get(f.id);
    const sameRoom = !room || !f.room || String(f.room) === room;
    return f.on && o && o.d != null && Number(o.d) <= 35 && sameRoom;
  });
}
function trendGroupToggle(id, max, input) {
  const name = 'trendGroup_' + String(id).replace(/[^a-z0-9_-]/gi, '');
  const checked = document.querySelectorAll(`input[name="${name}"]:checked`);
  if (checked.length > Number(max || 3)) {
    input.checked = false;
    toast(`Este desafio aceita até ${Number(max || 3)} kambas contigo.`);
  }
  const count = document.querySelectorAll(`input[name="${name}"]:checked`).length;
  const out = document.getElementById('trendGroupCount_' + String(id).replace(/[^a-z0-9_-]/gi, ''));
  if (out) out.textContent = `${count} escolhidos`;
}
function trendSelectedParticipants(id) {
  const name = 'trendGroup_' + String(id).replace(/[^a-z0-9_-]/gi, '');
  return [...document.querySelectorAll(`input[name="${name}"]:checked`)]
    .map(el => Number(el.value)).filter(n => Number.isSafeInteger(n) && n > 0);
}
function trendGoPlace(placeId) {
  const id = String(placeId || '');
  const t = TREND_STATE.list.find(x => x.placeId === id);
  if (!id || !G || mode !== 'game') return toast('Entra no jogo para ires ao local deste desafio.');
  TREND_STATE.ts = 0;
  if (typeof lmWalk === 'function') {
    lmWalk(id);
    toast(`📍 A caminho de ${t && t.place ? t.place : 'este local'}…`);
  } else if (typeof tapEnter === 'function') tapEnter(id);
  else toast('Não foi possível abrir o caminho para este local.');
}
function trendPrepareAction(id) {
  const t = TREND_STATE.list.find(x => x.id === id);
  if (!t || !t.action) return toast('Esta participação não precisa de um gesto especial.');
  if (t.placeId && !t.atPlace) return trendGoPlace(t.placeId);
  if (t.action === 'kuduro' && typeof v5Wheel === 'function') {
    const openWheel = () => v5Wheel(true);
    if (typeof phoneApp !== 'undefined' && phoneApp && typeof closePhone === 'function') {
      closePhone(); setTimeout(openWheel, 180);
    } else openWheel();
    TREND_STATE.ts = 0;
    toast('🎭 Abre Gestos e Danças, escolhe Kuduro e volta ao Kuia para publicar.');
    return;
  }
  toast(`🎭 Faz ${t.actionName || 'o gesto indicado'} no local e tenta novamente.`);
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
  if (t.placeId && !t.atPlace) return trendGoPlace(t.placeId);
  if (t.travel && !(G.viag && Number(G.viag.n) > 0)) return toast('🧭 Primeiro faz uma viagem no jogo — comboio, autocarro ou avião — e depois conta onde chegaste.');
  if (t.action && !t.actionReady) return trendPrepareAction(id);

  let fid = 0, friendName = '', participants = [], participantNames = [];
  const pals = trendNearbyFriends();
  if (t.friend) {
    const sel = document.getElementById('trendFriend_' + id);
    fid = Number(sel && sel.value) || 0;
    const pal = pals.find(f => Number(f.id) === fid);
    if (!pal) return toast('🤝 Escolhe um kamba aceite, online e perto de ti.');
    friendName = pal.nick;
  } else if (t.mode === 'group' || t.mode === 'solo_group') {
    participants = trendSelectedParticipants(id);
    const min = t.mode === 'group' ? Math.max(1, Number(t.groupMin) || 1) : 0;
    const max = Math.min(3, Math.max(min, Number(t.groupMax) || 3));
    if (participants.length < min) return toast(`👥 Escolhe pelo menos ${min} kamba${min === 1 ? '' : 's'} online e perto para este desafio.`);
    if (participants.length > max) return toast(`Este desafio aceita até ${max} kambas contigo.`);
    const selected = participants.map(pid => pals.find(f => Number(f.id) === pid));
    if (selected.some(f => !f)) return toast('Um dos kambas já não está na mesma zona. Actualiza a lista e tenta outra vez.');
    participantNames = selected.map(f => f.nick);
  }

  TREND_STATE.compose = { id, fid, friendName, participants, participantNames };
  const safeId = String(id).replace(/[^a-z0-9_-]/gi, '');
  const withLine = friendName ? `<br>🤝 Com ${esc(friendName)}` : participantNames.length
    ? `<br>👥 Com ${esc(participantNames.join(', '))}` : '';
  const meta = [t.format, t.inspiration ? 'inspiração: ' + t.inspiration : ''].filter(Boolean).join(' · ');
  openModal(`<div class="trend-compose"><div style="font-size:34px;text-align:center">${t.ico || '🔥'}</div><h3 style="text-align:center;margin:4px 0 8px">Participar em ${esc(t.tag)}</h3><p class="apnote">${esc(t.prompt)}${withLine}${meta ? `<br><small>🎬 ${esc(meta)}</small>` : ''}</p><form onsubmit="event.preventDefault();trendSubmit('${safeId}')"><textarea id="trendCaption" maxlength="120" required placeholder="Escreve a tua participação…" style="box-sizing:border-box;width:100%;min-height:88px;padding:11px;border:1px solid #3a3946;border-radius:12px;background:#17171e;color:#fff;font:inherit;resize:vertical"></textarea><div class="choices"><button class="btn btn-yel" type="submit">Publicar no desafio</button><button class="btn btn-ghost" type="button" onclick="TREND_STATE.compose=null;closeModal()">Cancelar</button></div></form></div>`);
  setTimeout(() => { const input = document.getElementById('trendCaption'); if (input) input.focus(); }, 0);
}
async function trendSubmit(id) {
  const t = TREND_STATE.list.find(x => x.id === id), draft = TREND_STATE.compose;
  if (!t || !draft || draft.id !== id) return;
  if (!vrOnline()) return toast('Entra online para participar nos trends da comunidade.');
  if (t.joined) { TREND_STATE.compose = null; closeModal(); return toast('✅ Já participaste neste desafio hoje.'); }
  if (t.placeId && !t.atPlace) return toast(`📍 Tens de estar em ${t.place} para concluir este desafio.`);
  if (t.travel && !(G.viag && Number(G.viag.n) > 0)) return toast('🧭 Faz primeiro uma viagem no jogo e tenta outra vez.');
  if (t.action && !t.actionReady) return trendPrepareAction(id);
  const input = document.getElementById('trendCaption');
  const caption = String(input && input.value || '').replace(/\s+/g, ' ').trim();
  if (caption.length < 2) return toast('Escreve uma participação antes de publicar.');
  let place = '';
  if (t.travel && G.cidade) place = ` 📍 ${G.cidade.mun}, ${G.cidade.prov}`;
  const duo = draft.friendName ? ` 🤝 com ${draft.friendName}` : draft.participants && draft.participants.length ? ' 🤝 em grupo' : '';
  const tail = `${place}${duo} ${t.tag}`;
  const txt = `${caption.slice(0, Math.max(0, 140 - tail.length)).trim()}${tail}`.slice(0, 140);
  const payload = { op: 'submit', trend: id, txt };
  if (draft.fid) payload.fid = draft.fid;
  if (draft.participants && draft.participants.length) payload.participants = draft.participants;
  const r = await vrApi('trends', payload);
  if (!r || !r.ok) return toast('🚫 ' + ((r && r.erro) || 'Não foi possível registar a participação. Tenta outra vez.'));
  TREND_STATE.compose = null;
  closeModal();
  if (r.duplicate) toast('Já tinhas participado hoje neste trend. A próxima ronda chega amanhã.');
  else toast(`🔥 Participação registada em ${t.tag}${draft.friendName ? ' com ' + draft.friendName : draft.participants && draft.participants.length ? ' em grupo' : ''}!`);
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
  h += `<p class="apnote">${TREND_STATE.day ? 'Ronda de ' + esc(TREND_STATE.day) + ' · ' : ''}Formatos inspirados em trends conhecidos. Nos desafios com 📍, o servidor confirma o local; nos de grupo, confirma a presença dos kambas aceites. A participação continua a ser um texto curto no Kuia.</p>`;
  const pals = trendNearbyFriends();
  const modeNames = { solo: 'SOLO', solo_group: 'SOLO OU GRUPO', group: 'GRUPO', duo: 'DUPLA' };
  for (const t of TREND_STATE.list.slice().sort((a, b) => Number(b.featured) - Number(a.featured))) {
    const groupMode = t.mode === 'group' || t.mode === 'solo_group';
    const min = t.mode === 'group' ? Math.max(1, Number(t.groupMin) || 1) : 0;
    const max = Math.min(3, Math.max(min, Number(t.groupMax) || 3));
    const friendSelect = t.friend ? (pals.length
      ? `<select class="trend-friend" id="trendFriend_${t.id}"><option value="">Escolhe um kamba ao teu lado</option>${pals.map(f => `<option value="${Number(f.id)}">${esc(f.nick)}</option>`).join('')}</select>`
      : `<div class="trend-empty">Este dueto precisa de um amigo aceite, online e na mesma zona. <button class="bwe-l" onclick="vrConvidarAmigo()">🔗 Convidar amigo</button></div>`) : '';
    let groupPicker = '';
    if (groupMode) {
      groupPicker = pals.length
        ? `<div class="trend-group"><div class="trend-group-head"><b>${t.mode === 'group' ? `Escolhe ${min}–${max} kambas` : 'Opcional · junta até ' + max + ' kambas'}</b><small id="trendGroupCount_${t.id}">0 escolhidos</small></div><div class="trend-group-list">${pals.map(f => `<label><input type="checkbox" name="trendGroup_${t.id}" value="${Number(f.id)}" onchange="trendGroupToggle('${t.id}',${max},this)"><span>${esc(f.nick)}</span></label>`).join('')}</div></div>`
        : `<div class="trend-empty">${t.mode === 'group' ? 'Precisas de pelo menos um kamba aceite, online e na mesma zona.' : 'Podes participar sozinho(a); os kambas próximos aparecem aqui quando estiverem online.'}${t.mode === 'group' ? ' <button class="bwe-l" onclick="vrConvidarAmigo()">🔗 Convidar amigo</button>' : ''}</div>`;
    }
    const entries = (t.entries || []).length ? t.entries.map(e => `<div class="trend-entry" id="trendEntry_${e.id}"><div><b>${esc(e.nick)}${e.with ? ' + ' + esc(e.with) : ''}</b><small>${esc(e.txt)}</small></div>${e.mine ? `<button disabled>❤️ ${e.likes}</button>` : `<button onclick="trendLike('${e.id}')">${e.ml ? '❤️' : '🤍'} ${e.likes}</button>`}</div>`).join('') : '<div class="trend-empty">Ainda ninguém participou — podes ser o primeiro!</div>';
    const mode = modeNames[t.mode] || 'SOLO';
    const meta = [t.format ? `🎬 ${t.format}` : '', t.inspiration ? `🌍 Inspiração: ${t.inspiration}` : '', `👥 ${mode}`].filter(Boolean).join(' · ');
    const place = t.placeId ? `<div class="trend-place ${t.atPlace ? 'ready' : 'go'}">📍 ${esc(t.place || 'Local do desafio')} · ${t.atPlace ? 'estás no local' : 'vai ao local para desbloquear'}</div>` : '';
    const actionCheck = t.action ? `<div class="trend-place ${t.actionReady ? 'ready' : 'go'}">🎭 ${esc(t.actionName || 'Gesto especial')} · ${t.actionReady ? 'feito agora' : 'faz o gesto para desbloquear'}</div>` : '';
    const placeBlocked = !!(t.placeId && !t.atPlace);
    const actionBlocked = !!(t.action && !t.actionReady);
    const needsPartner = !!t.friend || t.mode === 'group';
    const canRouteBeforePartner = placeBlocked;
    const hideAction = needsPartner && !pals.length && !canRouteBeforePartner && !t.joined;
    const actionLabel = t.joined ? '✅ Já participaste hoje' : placeBlocked ? '📍 Ir para ' + (t.place || 'o local') : actionBlocked ? '🎭 Fazer ' + (t.actionName || 'o gesto') : t.friend ? '🤝 Participar com um kamba' : t.mode === 'group' ? '👥 Participar em grupo' : '✍️ Participar';
    const actionFn = actionBlocked ? 'trendPrepareAction' : 'trendParticipate';
    const button = hideAction ? '' : `<button class="pbtn sm" ${t.joined ? 'disabled' : ''} onclick="${actionFn}('${t.id}')">${esc(actionLabel)}</button>`;
    const share = shareGameButton(`${t.tag} — ${t.title}. ${t.prompt}`, (() => { const u = new URL('/', location.href); u.searchParams.set('trend', t.id); return u.href; })(), 'Trend Kuia');
    h += `<article class="trend-card" id="trendCard_${t.id}"><div class="trend-head"><span class="trend-ico">${esc(t.ico || '🔥')}</span><div><b>${esc(t.tag)} · ${esc(t.title)}</b><small>${t.count} participação${t.count === 1 ? '' : 'ões'} hoje · ${esc(mode)}</small></div>${t.featured ? '<span class="trend-feature">🔥 EM ALTA</span>' : ''}</div><div class="trend-meta">${esc(meta)}</div><p class="trend-copy">${esc(t.prompt)}</p>${place}${actionCheck}${friendSelect}${groupPicker}<div class="trend-acts">${button}${share}</div><div>${entries}</div></article>`;
  }
  h += '<p class="apnote">Para chegar a um desafio, toca em “Ir para…”. Duetos e grupos usam amigos aceites que estejam online e próximos. Os formatos podem ser feitos em texto: não pedem vídeo, compras, acrobacias nem partilha de dados pessoais.</p></div>';
  return h;
}
// Kuia mostra apenas desafios e interações reais servidas pelo servidor.
{
  const _kuiaView = PHONE_VIEWS.kuia;
  PHONE_VIEWS.kuia = function () { return _kuiaView.apply(this, arguments) + trendsKuiaHTML(); };
  const _phoneOpen = phoneOpen;
  phoneOpen = function (id) {
    const opened = _phoneOpen.apply(this, arguments);
    if (opened !== false && id === 'kuia') trendRefresh().then(() => setTimeout(trendFocusShared, 80));
    return opened;
  };
}
if (typeof v5Emote === 'function') {
  const _trendV5Emote = v5Emote;
  v5Emote = function (id) {
    const result = _trendV5Emote.apply(this, arguments);
    if (id === 'kuduro') TREND_STATE.ts = 0;
    return result;
  };
}
setInterval(() => { try { if (phoneApp === 'kuia') trendRefresh(); } catch (e) { } }, 60000);
