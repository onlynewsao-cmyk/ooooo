/* =========================================================
   BWÉ SOCIAL — AO VIVO
   O feed real da cidade: publicações, gostos e seguidores
   entre TODOS os jogadores (servidor /api/bwe).
   ========================================================= */
const BWEL = { items: [], ts: 0, meu: null, on: false };

async function bweRefresh(force) {
  if (typeof Acc === 'undefined' || !Acc.online || !Acc.token) return;
  const now = Date.now();
  if (!force && now - BWEL.ts < 40000) return;
  BWEL.ts = now;
  const r = await vrApi('bwe', { op: 'feed' });
  if (r && r.ok) { BWEL.items = r.items || []; BWEL.meu = r.meu || { seg: 0, fol: 0 }; BWEL.on = true; BWEL.fail = false; }
  else BWEL.fail = true;
  if (typeof phoneApp !== 'undefined' && phoneApp === 'bwe' && typeof renderPhone === 'function') renderPhone(true);
}
setInterval(() => { try { if (phoneApp === 'bwe') bweRefresh(); } catch (e) { } }, 60000);

function bweAgo(ts) {
  const s = Math.max(1, (Date.now() - ts * 1000) / 1000);
  if (s < 60) return 'agora';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h';
  return Math.floor(s / 86400) + ' d';
}

async function shareGameContent(text, url, title) {
  const payload = { title: title || 'Próxima Encarnação', text: String(text || ''), url: String(url || location.origin + '/') };
  if (navigator.share) {
    try { await navigator.share(payload); toast('📤 Partilhado. Os teus amigos já podem entrar no jogo!'); return true; }
    catch (e) { if (e && e.name === 'AbortError') return false; }
  }
  const copy = `${payload.text}\n${payload.url}`;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) { await navigator.clipboard.writeText(copy); toast('📋 Convite/publicação copiado. Cola-o na rede social que preferires.'); return true; }
  } catch (e) { }
  try { const v = prompt('Copia este texto para partilhares fora do jogo:', copy); if (v !== null) return true; } catch (e) { }
  toast('Não foi possível abrir a partilha. Tenta copiar o texto manualmente.'); return false;
}
function shareGameButton(text, url, title) {
  const args = [text, url, title].map(v => esc(JSON.stringify(String(v || '')))).join(',');
  return `<button type="button" class="bwe-l" onclick='shareGameContent(${args})'>↗️ Partilhar</button>`;
}
function bweShareUrl() { try { return new URL('/', location.href).href; } catch (e) { return location.href; } }

async function bwePublicar(textOverride, image, quiet) {
  const el = document.getElementById('bweTxt');
  const txt = String(textOverride == null ? (el && el.value || '') : textOverride).trim();
  if (txt.length < 2) { toast('✍️ Escreve alguma coisa primeiro.'); return false; }
  if (image && (typeof image !== 'string' || image.length > 110000 || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(image))) {
    toast('🚫 A imagem não está num formato JPEG suportado.'); return false;
  }
  const payload = { op: 'post', txt };
  if (image) payload.img = image;
  const r = await vrApi('bwe', payload);
  if (!r || !r.ok) { toast('🚫 ' + ((r && r.erro) || 'Sem ligação ao servidor.')); return false; }
  if (!quiet) toast(image ? '📸 Foto publicada no Bwé Social real!' : '📸 Publicado! Os jogadores de todo o país já podem ver e gostar.');
  if (el && textOverride == null) el.value = '';
  try { if (typeof SND !== 'undefined') SND.play('notif'); } catch (e) { }
  await bweRefresh(true);
  return true;
}
async function bweGostar(id) {
  const it = BWEL.items.find(x => x.i === id); if (!it) return;
  it.ml = !it.ml; it.l = Math.max(0, it.l + (it.ml ? 1 : -1));   // resposta imediata
  if (phoneApp === 'bwe') renderPhone(true);
  const r = await vrApi('bwe', { op: 'like', id });
  if (r && r.ok) { it.ml = !!r.on; it.l = r.n; if (phoneApp === 'bwe') renderPhone(true); }
}
async function bweSeguir(uid) {
  const its = BWEL.items.filter(x => x.u === uid); if (!its.length) return;
  const era = its[0].sg; its.forEach(x => x.sg = !era);
  if (phoneApp === 'bwe') renderPhone(true);
  const r = await vrApi('bwe', { op: 'seguir', fid: uid });
  if (!r || !r.ok) { its.forEach(x => x.sg = era); toast('🚫 ' + ((r && r.erro) || 'Sem ligação ao servidor.')); }
  else {
    toast(r.on ? '➕ Agora segues essa pessoa! Os posts dela aparecem-te primeiro.' : '➖ Deixaste de seguir.');
    if (BWEL.meu) BWEL.meu.seg = Math.max(0, BWEL.meu.seg + (r.on ? 1 : -1));
  }
  if (phoneApp === 'bwe') renderPhone(true);
}
async function bweApagar(id) {
  if (!confirm('Apagar esta publicação?')) return;
  const r = await vrApi('bwe', { op: 'apagar', id });
  if (!r || !r.ok) return toast('🚫 ' + ((r && r.erro) || 'Sem ligação ao servidor.'));
  BWEL.items = BWEL.items.filter(x => x.i !== id);
  toast('🗑 Publicação apagada.');
  if (phoneApp === 'bwe') renderPhone(true);
}

function bweIni(n) {
  const p = String(n || '?').trim().split(/\s+/);
  return esc(((p[0] || '?')[0] + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase());
}
function bwePostHTML(x) {
  const cor = `hsl(${(typeof phHash === 'function' ? phHash(String(x.n || '?')) : 7) % 360},55%,42%)`;
  const share = shareGameButton(`${x.n || 'Um jogador'} no Bwé Social: ${x.t}`, bweShareUrl(), 'Bwé Social · Próxima Encarnação');
  const img = typeof x.img === 'string' && x.img.length <= 110000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(x.img) ? x.img : '';
  const photo = img ? `<img src="${img}" alt="Foto partilhada por ${esc(x.n || 'um jogador')}" loading="lazy" style="display:block;width:100%;max-height:360px;object-fit:cover;border-radius:12px;margin:8px 0">` : '';
  return `<div class="post bwe${x.sg ? ' seg' : ''}"><div class="pu"><span class="cav sm" style="background:${cor};display:grid;place-items:center;font-weight:800;color:#fff">${bweIni(x.n)}</span><b>${esc((x.n || '?').split(' ')[0])}</b><small>${bweAgo(x.ts)}</small>${x.am ? '<small style="color:#8ee4b4">🤝 Kamba</small>' : ''}
    ${x.eu ? `<button class="bwe-x" onclick="bweApagar(${x.i})" title="Apagar">🗑</button>` : `<button class="bwe-f${x.sg ? ' on' : ''}" onclick="bweSeguir(${x.u})">${x.sg ? '✓ A seguir' : '+ Seguir'}</button>`}</div>
    <div class="pt bwetxt">${esc(x.t)}</div>${photo}
    <div class="pa"><button class="bwe-l${x.ml ? ' on' : ''}" title="Gostos reais de jogadores" aria-label="${numShort(x.l)} gostos reais de jogadores" onclick="bweGostar(${x.i})">${x.ml ? '❤️' : '🤍'} ${numShort(x.l)} · real</button>${share}</div></div>`;
}
function bweLiveHTML() {
  const meu = BWEL.meu || { seg: 0, fol: 0 };
  const followingLabel = meu.seg === 1 ? 'jogador real' : 'jogadores reais';
  let h = `<div class="bwepub"><input id="bweTxt" maxlength="140" placeholder="No que estás a pensar, ${esc((G.nome || '').split(' ')[0])}?" onkeydown="if(event.key==='Enter')bwePublicar()"><button class="pbtn sm" onclick="bwePublicar()">Publicar</button></div>`;
  h += `<div class="bwestats">🌍 <b>${numShort(meu.fol)}</b> ${meu.fol === 1 ? 'jogador real segue-te' : 'jogadores reais seguem-te'} · tu segues <b>${numShort(meu.seg)}</b> ${followingLabel} · 🤝 <b>${numShort(meu.ami || 0)}</b> amizades mútuas · <a onclick="bweRefresh(true)">🔄 atualizar</a></div>`;
  if (!BWEL.on && !BWEL.fail) h += '<p class="apnote">A ligar ao servidor… 📡</p>';
  else if (BWEL.fail) h += '<p class="apnote">Sem ligação ao servidor — o feed ao vivo precisa de internet. Tenta outra vez daqui a bocado. 📡</p>';
  else if (!BWEL.items.length) h += '<p class="apnote">Ainda ninguém publicou nada. Sê o(a) primeiro(a) a fazer história no país! 🎉</p>';
  else {
    const friends = BWEL.items.filter(x => x.am), seg = BWEL.items.filter(x => !x.am && x.sg), rest = BWEL.items.filter(x => !x.am && !x.sg);
    h += friends.concat(seg, rest).map(bwePostHTML).join('');
  }
  h += '<p class="apnote">As publicações são reais: ficam guardadas no país e toda a gente as pode ver. Sem spam (1 post a cada 90 s) e sem ofensas — o filtro está atento. 🚫</p>';
  return h;
}

/* Bwé Social apresenta apenas o feed real dos jogadores. */
{
  const _bweBase = PHONE_VIEWS.bwe;
  PHONE_VIEWS.bwe = function () {
    let h = _bweBase.apply(this, arguments);
    const k = h.indexOf('<div class="apsec">Feed da comunidade</div>');
    h = (k >= 0 ? h.slice(0, k) : h) + `<div class="apsec">🌍 Ao vivo — jogadores reais</div>` + bweLiveHTML();
    return h;
  };
  const _phoneOpenBwe = phoneOpen;
  phoneOpen = function (id) {
    const opened = _phoneOpenBwe.apply(this, arguments);
    if (opened !== false && id === 'bwe') bweRefresh();
    return opened;
  };
}
