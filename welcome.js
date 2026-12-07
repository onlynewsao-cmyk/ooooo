/* =========================================================
   WELCOME — lobby físico, recepção e ligações comunitárias
   ========================================================= */
let WELCOME_LINKS = null, WELCOME_LINKS_BUSY = false, WELCOME_LINKS_AT = 0;
let WELCOME_PENDING = null, WELCOME_INVITE_SENT = false;

async function welcomeApi(op, extra = {}) {
  if (!Acc || !Acc.online || !Acc.token) return { ok: false, erro: 'Entra na tua conta online.' };
  try {
    const r = await fetch('/api/welcome', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + Acc.token },
      body: JSON.stringify(Object.assign({ op }, extra))
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return Object.assign({ ok: false }, d);
    return d;
  } catch (e) { return { ok: false, erro: 'Sem ligação ao servidor.' }; }
}
function welcomeLoadLinks(force = false) {
  if (!Acc || !Acc.online || !Acc.token || WELCOME_LINKS_BUSY || (!force && Date.now() - WELCOME_LINKS_AT < 30000)) return;
  WELCOME_LINKS_BUSY = true;
  welcomeApi('links').then(d => {
    WELCOME_LINKS_BUSY = false; WELCOME_LINKS_AT = Date.now();
    if (d.ok) WELCOME_LINKS = Array.isArray(d.links) ? d.links : [];
    else WELCOME_LINKS = [];
    if (panelId === 'welcome' || panelId === 'cidade') renderPanel(true);
    if (typeof phoneApp !== 'undefined' && phoneApp === 'comunidade' && typeof renderPhone === 'function') renderPhone(true);
  });
}
const welcomePlatform = p => ({ whatsapp: ['🟢', 'WhatsApp'], facebook: ['🔵', 'Facebook'], discord: ['🟣', 'Discord'], telegram: ['🩵', 'Telegram'], instagram: ['🟠', 'Instagram'], other: ['🔗', 'Comunidade'] }[p] || ['🔗', 'Comunidade']);
function welcomeLinksUI() {
  if (!Acc || !Acc.online || !Acc.token) return noteBox('Entra na tua conta online para ver as ligações da comunidade.', true);
  if (WELCOME_LINKS === null) { welcomeLoadLinks(); return noteBox('⏳ A carregar as ligações…'); }
  let h = sec('Comunidades oficiais') + (WELCOME_LINKS.length
    ? `<div class="list">${WELCOME_LINKS.map(l => { const [ico, platform] = welcomePlatform(l.platform); return `<a class="item" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" style="text-decoration:none;color:inherit"><div class="ico">${ico}</div><div class="tx"><div class="t1">${esc(l.name)}</div><div class="t2">${platform} · abrir ligação segura ↗</div></div><span class="chip">Abrir</span></a>`; }).join('')}</div>`
    : noteBox('Ainda não há grupos publicados. A administração pode adicionar os links oficiais.'));
  h += noteBox('Só são publicados links HTTPS de plataformas conhecidas. Confirma o grupo antes de partilhares dados pessoais.');
  if (USER && USER.adm) {
    h += sec('Gestão da comunidade') + `<div class="vrform">
      <input id="welcomeLinkName" maxlength="60" placeholder="Nome do grupo ou comunidade">
      <select id="welcomeLinkPlatform"><option value="whatsapp">WhatsApp</option><option value="facebook">Facebook</option><option value="discord">Discord</option><option value="telegram">Telegram</option><option value="instagram">Instagram</option><option value="other">Outro</option></select>
      <input id="welcomeLinkUrl" maxlength="400" inputmode="url" placeholder="https://…">
      <button class="btn btn-pri" onclick="welcomeAddLink()">＋ Publicar link</button>
    </div>`;
    if (WELCOME_LINKS.length) h += `<div class="list">${WELCOME_LINKS.map(l => { const [ico, p] = welcomePlatform(l.platform); return `<div class="item"><div class="ico">${ico}</div><div class="tx"><div class="t1">${esc(l.name)}</div><div class="t2">${p} · ${esc(l.url)}</div></div><button class="chip" onclick="welcomeRemoveLink('${esc(l.id)}')">Remover</button></div>`; }).join('')}</div>`;
  }
  return h;
}
if (typeof APPS !== 'undefined' && !APPS.some(a => a.id === 'comunidade')) {
  const i = APPS.findIndex(a => a.id === 'bwe');
  APPS.splice(i < 0 ? APPS.length : i + 1, 0, { id: 'comunidade', ico: '🌐', t: 'Comunidade', bg: 'linear-gradient(135deg,#20b56b,#1285a0)', tel: 2 });
}
if (typeof PHONE_VIEWS !== 'undefined') PHONE_VIEWS.comunidade = () => {
  welcomeLoadLinks(); // usa cache local e volta a sincronizar no máximo a cada 30 segundos
  return apHead('Comunidade', 'Grupos, canais e redes oficiais')
    + '<p class="apnote">Abre os grupos e canais oficiais da comunidade. Os endereços são publicados pela administração e abrem fora do jogo.</p>'
    + `<button class="pbtn sm" onclick="welcomeLoadLinks(true)">🔄 Actualizar ligações</button>`
    + welcomeLinksUI();
};
async function welcomeSaveLinks(links) {
  const d = await welcomeApi('save_links', { links });
  if (!d.ok) return toast('❌ ' + esc(d.erro || 'Não foi possível guardar.'));
  WELCOME_LINKS = d.links || []; WELCOME_LINKS_AT = Date.now(); toast('✅ Ligações da comunidade actualizadas.'); renderPanel(true);
  if (typeof phoneApp !== 'undefined' && phoneApp === 'comunidade' && typeof renderPhone === 'function') renderPhone(true);
}
function welcomeAddLink() {
  const name = (document.getElementById('welcomeLinkName') || {}).value || '';
  const platform = (document.getElementById('welcomeLinkPlatform') || {}).value || 'other';
  const url = (document.getElementById('welcomeLinkUrl') || {}).value || '';
  if (!name.trim() || !url.trim()) return toast('Preenche o nome e o link.');
  if ((WELCOME_LINKS || []).length >= 20) return toast('O limite é 20 ligações. Remove uma antes de adicionar outra.');
  welcomeSaveLinks([...(WELCOME_LINKS || []), { name: name.trim(), platform, url: url.trim() }]);
}
function welcomeRemoveLink(id) { welcomeSaveLinks((WELCOME_LINKS || []).filter(l => l.id !== id)); }
function welcomeTeleportAll() {
  if (!(USER && USER.adm)) return toast('Só a administração pode reunir os jogadores.');
  if (!confirm('Levar todos os jogadores online para o Welcome? A deslocação será imediata, mas ninguém ficará preso lá.')) return;
  welcomeApi('teleport_all').then(d => {
    if (!d.ok) return toast('❌ ' + esc(d.erro || 'Não foi possível reunir os jogadores.'));
    toast(`👋 Convite de reunião enviado a ${d.n || 0} jogador${d.n === 1 ? '' : 'es'} online.`);
  });
}
function welcomeInfoUI() {
  let h = sec('Um ponto de encontro para toda a cidade');
  h += noteBox('Bem-vindo(a)! Este é o ponto comum de entrada em Luanda. Quem cria conta ou volta a entrar começa aqui, junto do Centro da Comunidade.');
  h += list([btnItem('🧭', 'Explorar a comunidade', 'Ver os grupos oficiais de WhatsApp, Facebook e outras plataformas', '', "setTab('links')")]);
  if (USER && USER.adm) h += sec('Ferramentas da administração') + list([btnItem('📣', 'Reunir todos no Welcome', 'Teletransporta os jogadores online para a entrada. Todos podem sair e continuar a jogar.', '', 'welcomeTeleportAll()')]);
  return h;
}
PANELS.welcome = {
  ico: '👋', t: 'Welcome · Centro da Comunidade', sub: 'Recepção, encontro e ligações oficiais',
  tabs: [['info', '👋 Welcome', welcomeInfoUI], ['links', '🔗 Comunidade', welcomeLinksUI]],
};
if (PANELS.cidade && PANELS.cidade.tabs && !PANELS.cidade.tabs.some(t => t[0] === 'comunidade'))
  PANELS.cidade.tabs.push(['comunidade', '🔗 Comunidade', welcomeLinksUI]);

function welcomeLoginBegin() { WELCOME_PENDING = true; WELCOME_INVITE_SENT = false; }
function welcomeMaybeInvite() {
  if (WELCOME_PENDING === null) WELCOME_PENDING = !!(Acc && Acc.online && Acc.token);
  if (!WELCOME_PENDING || WELCOME_INVITE_SENT || !G || !player || mode !== 'game' || modalOpen || panelId || phoneApp || dying) return;
  WELCOME_PENDING = false; WELCOME_INVITE_SENT = true;
  if (typeof p2Banner === 'function') p2Banner('👋', 'Welcome · Centro da Comunidade', 'Estás no ponto comum de encontro de Luanda. Toca para conhecer a comunidade.', () => v2Go('welcome'));
}
function welcomeHandleTeleport(e) {
  if (!G || !player || mode !== 'game') return;
  const L = LOC_POS.welcome; if (!L) return;
  try { if (typeof inInt !== 'undefined' && inInt && typeof ivExit === 'function') ivExit(true); } catch (x) { }
  try { if (V2 && V2.ride && typeof v2RideEnd === 'function') v2RideEnd(true); } catch (x) { }
  try { if (panelId) closePanel(); if (phoneApp) closePhone(); if (modalOpen) closeModal(); } catch (x) { }
  if (typeof autoGo !== 'undefined') autoGo = null;
  if (typeof v2WalkEnd === 'function') v2WalkEnd();
  playerPos.set(L.x, 0, L.z); playerYaw = 0;
  if (player.g) { player.g.position.copy(playerPos); player.g.rotation.y = playerYaw; }
  if (camera) camera.position.set(L.x + Math.sin(camYaw) * camDist, 6, L.z + Math.cos(camYaw) * camDist);
  uiBlocked = false;
  toast(`📣 A administração reuniu a cidade no Welcome${e && e.by ? ' · por ' + esc(e.by) : ''}.`);
  if (typeof SND !== 'undefined') SND.play('notif');
}
const _welcomeVREvent = vrEvent;
vrEvent = function (e) {
  if (e && e.t === 'welcome_teleport') { welcomeHandleTeleport(e); return; }
  return _welcomeVREvent.apply(this, arguments);
};
