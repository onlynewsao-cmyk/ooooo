/* =========================================================
   COMUNIDADES — espaços sociais independentes dos grupos de jogo
   Feed, chat, convites, denúncias, preferências e sala de voz beta.
   ========================================================= */
const COMMUNITY_APP_STATE = {
  homeTab: 'discover', screen: 'home', currentId: 0, community: null, tab: 'feed',
  canJoin: false, canRequest: false, requestReady: true, requestWait: 0, requestStatus: '', joinCode: '', communities: [], invites: [], posts: [], members: [], messages: [], reports: [], requests: [],
  query: '', loading: false, loadedAt: 0, error: '', emailPrefs: null, emailPrefsLoading: false, emailPrefsSaveQueue: Promise.resolve(),
  reportTarget: null, reportReturnTab: 'feed', reportsLoaded: false, requestsLoaded: false, messageCursor: 0, messagePoll: null, searchTimer: null,
  voice: { joined: false, busy: false, joinAttempt: 0, communityId: 0, stream: null, muted: false, me: 0, lastSignal: 0,
           peers: new Map(), roster: [], error: '' },
};
const COMMUNITY_REASON_LABELS = {
  spam: 'Spam ou publicidade abusiva', harassment: 'Assédio ou intimidação',
  offensive: 'Conteúdo ofensivo', impersonation: 'Falsidade de identidade', other: 'Outro motivo',
};
(function communityInstallStyles(){
  if(document.getElementById('communityStyles'))return;
  const style=document.createElement('style');style.id='communityStyles';
  style.textContent=`
.comm-app{box-sizing:border-box;min-height:100%;margin:-44px -14px -56px;padding:48px 13px 76px;background:radial-gradient(130% 34% at 100% 0%,#35275b 0,transparent 74%),linear-gradient(180deg,#13121b,#0d0c12 55%,#12101a);color:#f5f4fb;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;font-size:13px;line-height:1.45;overflow:hidden}
.comm-app *{box-sizing:border-box}.comm-app button,.comm-app input,.comm-app textarea,.comm-app select{font:inherit}.comm-app button{touch-action:manipulation}.comm-app h2,.comm-app h3,.comm-app p{margin-top:0}.comm-app h2{margin:0;font-size:21px;line-height:1.15;letter-spacing:-.3px}.comm-app h3{font-size:15px;margin:0 0 9px}.comm-app small{font-size:10px;color:#a7a4b7}.comm-app button:disabled{opacity:.55}
.comm-app-head,.comm-subhead,.comm-detail-head{display:flex;align-items:center;gap:10px;margin-bottom:8px}.comm-brand-icon{display:grid;place-items:center;width:42px;height:42px;border-radius:14px;background:linear-gradient(145deg,#875bff,#4532a0);font-size:21px;box-shadow:0 8px 22px #35208066}.comm-app-head>div:nth-child(2),.comm-subhead>div,.comm-detail-head>div{min-width:0;flex:1}.comm-app-head small,.comm-subhead small,.comm-detail-head small{display:block;color:#aaa6c3;font-size:8px;letter-spacing:1px;font-weight:800;margin-bottom:2px}.comm-create-btn{width:36px;height:36px;border:0;border-radius:13px;background:#8f6bff;color:white;font-size:24px;line-height:1}.comm-intro{color:#b6b3c2;font-size:11px;margin:0 0 12px}.comm-home-tabs,.comm-detail-tabs{display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;margin:0 -2px 12px;padding:2px 2px 5px}.comm-home-tabs::-webkit-scrollbar,.comm-detail-tabs::-webkit-scrollbar{display:none}.comm-home-tabs button,.comm-detail-tabs button{white-space:nowrap;flex:0 0 auto;border:1px solid #ffffff16;background:#ffffff08;color:#bcb9c9;border-radius:999px;padding:7px 10px;font-size:10px;font-weight:750}.comm-home-tabs button.on,.comm-detail-tabs button.on{background:#8664f7;border-color:#a58aff;color:#fff}.comm-home-tabs i{font-style:normal;background:#ffdb66;color:#211c08;border-radius:99px;padding:0 5px;margin-left:2px}
.comm-search{display:flex;align-items:center;gap:8px;border:1px solid #ffffff1b;border-radius:13px;background:#ffffff09;padding:0 11px;height:39px;margin-bottom:9px}.comm-search span{font-size:22px;color:#bbb4db}.comm-search input,.comm-code-form input,.comm-invite-form input,.comm-comment-form input,.comm-chat-form input{min-width:0;flex:1;border:0;outline:0;background:transparent;color:#fff;font-size:12px}.comm-search input::placeholder,.comm-code-form input::placeholder,.comm-invite-form input::placeholder,.comm-comment-form input::placeholder,.comm-chat-form input::placeholder,.comm-form textarea::placeholder,.comm-compose textarea::placeholder{color:#777486}
.comm-code-form{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:7px;align-items:center;background:linear-gradient(120deg,#211c31,#191722);border:1px solid #745cc844;border-radius:13px;padding:9px;margin:0 0 12px}.comm-code-form>div{grid-column:1/-1}.comm-code-form b,.comm-code-form small{display:block}.comm-code-form b{font-size:11px}.comm-code-form small{font-size:9px}.comm-code-form input{grid-column:1;background:#0f0e15;border:1px solid #ffffff18;border-radius:9px;padding:8px}.comm-code-form button{grid-column:2;grid-row:2;border:0;border-radius:9px;padding:8px 12px;background:#7252e9;color:#fff;font-weight:800;font-size:10px}
.comm-community-card,.comm-invite-card,.comm-request-card,.comm-member{display:flex;align-items:center;gap:9px;padding:10px 9px;margin-bottom:8px;border:1px solid #ffffff13;border-radius:14px;background:linear-gradient(140deg,#ffffff0c,#ffffff05);min-width:0}.comm-community-card{cursor:pointer}.comm-community-card:active{transform:scale(.99)}.comm-card-icon{width:38px;height:38px;flex:none;display:grid;place-items:center;background:#7655e82c;border:1px solid #947aff44;border-radius:13px;font-size:18px}.comm-card-copy{flex:1;min-width:0}.comm-card-copy>b,.comm-member b{display:block;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.comm-card-copy p{margin:3px 0;color:#b0adbd;font-size:10px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}.comm-card-copy small,.comm-member small{display:block;font-size:9px;color:#8d899e;margin-top:3px;line-height:1.3}.comm-pill{flex:none;color:#d3c6ff;background:#7658df28;border:1px solid #947aff44;border-radius:999px;padding:4px 7px;font-size:9px;font-weight:700}.comm-mini-btn,.comm-quiet-btn,.comm-danger-btn{flex:none;border:1px solid #ffffff1a;border-radius:9px;padding:7px 9px;background:#ffffff0b;color:#d9d6e5;font-size:9px;font-weight:800}.comm-mini-btn{background:#7453e7;border-color:#9278ff;color:#fff}.comm-danger-btn{background:#652c36;border-color:#b94c5e;color:#fff}.comm-primary{border:0;border-radius:10px;padding:9px 11px;background:linear-gradient(135deg,#8b67ff,#6643d6);color:#fff;font-size:10px;font-weight:850;box-shadow:0 6px 16px #4426b833}.comm-create-wide{width:100%;margin-top:5px}.comm-empty{border:1px dashed #ffffff22;border-radius:13px;padding:20px 12px;text-align:center;color:#a7a3b5;font-size:11px;margin:10px 0}.comm-error{border:1px solid #e1637255;background:#c43d5019;color:#ffb5bd;border-radius:11px;padding:9px;font-size:10px;margin:8px 0}
.comm-subhead{margin-bottom:12px}.comm-back{width:34px;height:34px;border:1px solid #ffffff16;border-radius:11px;background:#ffffff0a;color:#fff;font-size:25px;line-height:1}.comm-form{display:flex;flex-direction:column;gap:12px}.comm-form>label{display:flex;flex-direction:column;gap:6px;color:#cfccda;font-size:10px;font-weight:750}.comm-form input,.comm-form textarea,.comm-form select{width:100%;border:1px solid #ffffff1b;border-radius:11px;background:#181620;color:#f8f7fc;padding:10px 11px;outline:0;font-size:12px}.comm-form select option{background:#181620}.comm-form textarea{resize:vertical;min-height:72px}.comm-fineprint{font-size:9px!important;color:#858195!important;line-height:1.45;margin:7px 0}.comm-request-info{border:1px solid #9a7aff3d;background:#7658df15;border-radius:12px;padding:11px;color:#c8c1de;font-size:10px;margin:12px 0}
.comm-detail-head{margin:0 -1px 11px}.comm-detail-head .comm-quiet-btn{font-size:17px;padding:2px 8px}.comm-detail-tabs{margin-bottom:12px}.comm-compose,.comm-post,.comm-settings-card,.comm-members-card,.comm-voice-card,.comm-report,.comm-request-card{border:1px solid #ffffff14;border-radius:14px;background:#ffffff08}.comm-compose{padding:10px;margin-bottom:10px}.comm-compose textarea{width:100%;resize:vertical;min-height:59px;background:transparent;border:0;outline:0;color:#fff;font-size:11px}.comm-compose>div{display:flex;align-items:center;justify-content:space-between;border-top:1px solid #ffffff12;padding-top:7px}.comm-post{padding:10px;margin-bottom:9px}.comm-post>header{display:flex;align-items:center;gap:8px}.comm-post>header>div{flex:1;min-width:0}.comm-post>header b{display:block;font-size:10px}.comm-post>header small{font-size:8px}.comm-avatar{flex:none;width:29px;height:29px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#8c70ff,#3f3477);color:#fff;font-weight:850;font-size:12px}.comm-post-body{font-size:11px;line-height:1.55;overflow-wrap:anywhere;margin:9px 0}.comm-reactions{display:flex;align-items:center;gap:5px;flex-wrap:wrap;border-top:1px solid #ffffff12;padding:7px 0}.comm-reactions button{border:1px solid #ffffff14;border-radius:999px;padding:4px 7px;background:#ffffff08;color:#d9d7e1;font-size:10px}.comm-reactions button.on{background:#7453e733;border-color:#9c82ff}.comm-reactions small{font-size:8px}.comm-reactions .comm-report-link{margin-left:auto}.comm-report-link{border:0;background:none;color:#a09aac;font-size:9px;padding:4px}.comm-comments{padding:5px 2px;color:#b9b6c4;font-size:9px}.comm-comments p{margin:3px 0}.comm-comment-form,.comm-chat-form,.comm-invite-form{display:flex;gap:6px;align-items:center;border:1px solid #ffffff17;border-radius:10px;background:#0d0c12;padding:6px 7px}.comm-comment-form button,.comm-chat-form button{border:0;border-radius:8px;background:#7453e7;color:#fff;width:29px;height:29px;font-size:14px}
.comm-chat{display:flex;flex-direction:column;min-height:330px}.comm-messages{flex:1;max-height:55vh;overflow-y:auto;display:flex;flex-direction:column;gap:7px;padding:3px 1px 10px;scrollbar-width:thin}.comm-message{align-self:flex-start;max-width:86%;border:1px solid #ffffff13;background:#ffffff0c;border-radius:12px 12px 12px 3px;padding:7px 9px}.comm-message.mine{align-self:flex-end;border-color:#8a6cf84d;background:#7253df28;border-radius:12px 12px 3px 12px}.comm-message>b{font-size:8px;color:#c9bbff}.comm-message p{font-size:10px;margin:3px 0;overflow-wrap:anywhere}.comm-message>small{font-size:8px}.comm-message>small button{border:0;background:none;color:#aaa5b9;font-size:8px;padding:0}.comm-chat-form{position:sticky;bottom:0;background:#12111a;padding:7px}.comm-voice-card{text-align:center;padding:16px 12px}.comm-voice-mark{width:54px;height:54px;margin:0 auto 8px;border-radius:19px;display:grid;place-items:center;background:#7858e72b;font-size:26px}.comm-voice-card h3{font-size:16px}.comm-voice-card>p{font-size:10px;color:#b4b0c0}.comm-voice-list{display:flex;flex-wrap:wrap;justify-content:center;gap:6px;margin:11px 0}.comm-voice-person{padding:5px 8px;border:1px solid #ffffff18;border-radius:99px;background:#ffffff08;font-size:9px}.comm-voice-person i{display:inline-block;width:6px;height:6px;border-radius:50%;background:#62dd9e;margin-right:5px}.comm-voice-actions{display:flex;justify-content:center;gap:7px}.comm-audio-bin{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
.comm-members-card,.comm-settings-card{padding:11px;margin-bottom:10px}.comm-members-card h3 small{margin-left:4px}.comm-member{padding:8px;margin:0 0 6px;background:#ffffff06}.comm-member>div{flex:1;min-width:0}.comm-invite-form{margin-bottom:9px}.comm-request-card{flex-wrap:wrap;padding:9px}.comm-request-card .comm-card-copy{min-width:100px}.comm-request-card .comm-primary,.comm-request-card .comm-quiet-btn{margin-left:auto}.comm-report{padding:10px;margin-bottom:8px}.comm-report>b{font-size:10px}.comm-report p{font-size:10px;margin:5px 0}.comm-report>small{display:block;margin:5px 0}.comm-report>div,.comm-settings-actions{display:flex;gap:7px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px}.comm-access-share{display:flex;align-items:center;gap:7px;flex-wrap:wrap;background:#171421;border:1px solid #8a6cf83d;border-radius:11px;padding:9px;margin:10px 0}.comm-access-share>div{flex:1;min-width:120px}.comm-access-share b,.comm-access-share small{display:block}.comm-access-share b{font-size:10px}.comm-access-share small{font-size:8px}.comm-access-share code{font-size:12px;letter-spacing:1.4px;color:#d6c9ff;background:#09080e;border-radius:7px;padding:5px 7px}.comm-settings-card>p{color:#b7b3c3;font-size:10px;line-height:1.5}.comm-pref{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid #ffffff12}.comm-pref>span{flex:1}.comm-pref b,.comm-pref small{display:block}.comm-pref b{font-size:10px}.comm-pref small{font-size:8px;line-height:1.35;margin-top:2px}.comm-pref input{appearance:none;flex:none;width:38px;height:22px;border:1px solid #777284;border-radius:99px;background:#34313e;position:relative}.comm-pref input:before{content:"";position:absolute;left:2px;top:2px;width:16px;height:16px;border-radius:50%;background:#d4d1dd;transition:transform .18s}.comm-pref input:checked{background:#7654e8;border-color:#9c82ff}.comm-pref input:checked:before{transform:translateX(16px);background:white}
@media(max-width:360px){.comm-app{padding-left:10px;padding-right:10px}.comm-home-tabs button,.comm-detail-tabs button{padding:6px 8px}.comm-community-card,.comm-invite-card{gap:7px;padding:8px}.comm-mini-btn{padding:6px 7px}.comm-request-card .comm-primary,.comm-request-card .comm-quiet-btn{font-size:8px;padding:6px 7px}}
`;
  document.head.appendChild(style);
})();

function commEscape(value) { return typeof esc === 'function' ? esc(String(value == null ? '' : value)) : String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
function commTime(ts) {
  const n = Number(ts) * 1000;
  if (!Number.isFinite(n) || n <= 0) return '';
  try { return new Date(n).toLocaleString('pt-AO', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }); }
  catch (_) { return ''; }
}
function commNotify(message) { if (typeof toast === 'function') toast(message); }
async function commApi(op, payload = {}) {
  if (typeof Acc === 'undefined' || !Acc.online || !Acc.token) throw new Error('Entra na tua conta para usar Comunidades.');
  const response = await fetch('/api/community', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + Acc.token },
    body: JSON.stringify({ op, ...payload }),
  });
  let data = {};
  try { data = await response.json(); } catch (_) { }
  if (!response.ok || !data.ok) throw new Error(data.erro || 'Serviço de Comunidades indisponível.');
  return data;
}
function commRender() { if (typeof phoneApp !== 'undefined' && phoneApp === 'comunidade' && typeof renderPhone === 'function') renderPhone(true); }
function commCommunityCard(item, discover) {
  const badge = item.visibility === 'private' ? '🔒 Privada' : '🌐 Pública';
  const action = item.role ? `<span class="comm-pill">${commEscape(item.role === 'owner' ? 'Líder' : 'Membro')}</span>` : discover ? `<button class="comm-mini-btn" onclick="event.stopPropagation();commJoin(${Number(item.id)})">Ver comunidade</button>` : '';
  return `<article class="comm-community-card" onclick="commOpen(${Number(item.id)})" role="button" tabindex="0" onkeydown="if(event.key==='Enter')commOpen(${Number(item.id)})">
    <div class="comm-card-icon">👥</div><div class="comm-card-copy"><b>${commEscape(item.name)}</b><p>${commEscape(item.description || 'Um espaço para jogar e conversar juntos.')}</p><small>${badge} · ${Number(item.members) || 0} membros · criada por ${commEscape(item.owner || 'Jogador')}</small></div>${action}</article>`;
}
function commHomeTabs() {
  const s = COMMUNITY_APP_STATE;
  return `<div class="comm-home-tabs" role="tablist">
    <button class="${s.homeTab === 'discover' ? 'on' : ''}" onclick="commHomeTab('discover')">Descobrir</button>
    <button class="${s.homeTab === 'mine' ? 'on' : ''}" onclick="commHomeTab('mine')">As minhas</button>
    <button class="${s.homeTab === 'invites' ? 'on' : ''}" onclick="commHomeTab('invites')">Convites${s.invites.length ? ` <i>${s.invites.length}</i>` : ''}</button>
    <button class="${s.homeTab === 'email' ? 'on' : ''}" onclick="commHomeTab('email')">E-mail</button>
  </div>`;
}
function commEmailPrefsView() {
  const s = COMMUNITY_APP_STATE, p = s.emailPrefs || {};
  if (s.emailPrefsLoading && !s.emailPrefs) return '<div class="comm-empty">A carregar preferências…</div>';
  const options = [
    ['community_invites', 'Convites para comunidades', 'Receber por e-mail um aviso quando alguém te convidar.'],
    ['community_activity', 'Atividade das comunidades', 'Avisos sobre atividade nas comunidades de que fazes parte.'],
    ['game_updates', 'Novidades do jogo', 'Anúncios de novas funcionalidades e atualizações.'],
    ['game_alerts', 'Alertas do jogo', 'Avisos importantes ou alertas gerais publicados pela equipa.'],
    ['birthday_messages', 'Mensagens de parabéns', 'Mensagens de celebração relacionadas com a tua vida no jogo.']
  ];
  return `<section class="comm-settings-card"><h3>Preferências de e-mail</h3><p>Escolhe o que queres receber. A recuperação e os avisos essenciais de segurança continuam ativos.</p>
    ${options.map(([key, title, note]) => `<label class="comm-pref"><span><b>${title}</b><small>${note}</small></span><input type="checkbox" ${p[key] ? 'checked' : ''} onchange="commSaveEmailPref('${key}',this.checked)"></label>`).join('')}
    <p class="comm-fineprint">Os convites de comunidade já respeitam esta escolha. As outras categorias ficam guardadas e só gerarão e-mail quando o jogo publicar avisos correspondentes; mensagens de segurança e recuperação continuam ativas.</p>
  </section>`;
}
function commHomeView() {
  const s = COMMUNITY_APP_STATE;
  if (!s.loading && !s.loadedAt) setTimeout(commLoadHome, 0);
  let content = '';
  if (s.homeTab === 'email') content = commEmailPrefsView();
  else if (s.homeTab === 'invites') content = s.invites.length ? s.invites.map(i => `<article class="comm-invite-card"><div class="comm-card-icon">✉️</div><div class="comm-card-copy"><b>${commEscape(i.name)}</b><small>Convite de ${commEscape(i.from)} · ${i.visibility === 'private' ? 'privada' : 'pública'}</small></div><button class="comm-mini-btn" onclick="commAcceptInvite(${Number(i.id)})">Aceitar</button><button class="comm-quiet-btn" onclick="commDeclineInvite(${Number(i.id)})">Recusar</button></article>`).join('') : `<div class="comm-empty">${s.loading ? 'A carregar convites…' : 'Ainda não tens convites pendentes.'}</div>`;
  else if (s.homeTab === 'mine') content = s.communities.length ? s.communities.map(i => commCommunityCard(i, false)).join('') : `<div class="comm-empty">${s.loading ? 'A carregar comunidades…' : 'Ainda não pertences a nenhuma comunidade.'}</div>`;
  else content = `<label class="comm-search"><span>⌕</span><input id="commSearch" value="${commEscape(s.query)}" placeholder="Procurar pelo nome" oninput="commSearch(this.value)"></label>
    <form class="comm-code-form" onsubmit="commOpenByCode(event)"><div><b>Comunidade privada?</b><small>Introduz o código que o líder partilhou contigo.</small></div><input name="code" maxlength="32" required autocomplete="off" placeholder="Código de acesso"><button type="submit">Abrir</button></form>
    <div id="commSearchResults">${s.communities.length ? s.communities.filter(x => x.visibility === 'public').map(i => commCommunityCard(i, true)).join('') : `<div class="comm-empty">${s.loading ? 'A procurar comunidades…' : 'Não encontrámos comunidades públicas. Cria a primeira!'}</div>`}</div>`;
  return `<div class="comm-app">
    <header class="comm-app-head"><div class="comm-brand-icon">👥</div><div><small>TELEMÓVEL · ESPAÇO SOCIAL</small><h2>Comunidades</h2></div><button class="comm-create-btn" onclick="commStartCreate()" aria-label="Criar comunidade">＋</button></header>
    <p class="comm-intro">Encontra os teus kambas, partilha ideias e conversa.</p>${commHomeTabs()}
    ${s.error ? `<div class="comm-error" role="alert">${commEscape(s.error)}</div>` : ''}${content}
    ${s.homeTab === 'discover' ? '<button class="comm-primary comm-create-wide" onclick="commStartCreate()">＋ Criar uma comunidade</button>' : ''}
  </div>`;
}
function commCreateView() {
  return `<div class="comm-app"><div class="comm-subhead"><button class="comm-back" onclick="commCancelCreate()">‹</button><div><small>NOVA COMUNIDADE</small><h2>Criar espaço</h2></div></div>
    <p class="comm-intro">Escolhe um nome, uma descrição e quem pode encontrar o espaço.</p>
    <form class="comm-form" onsubmit="commCreateSubmit(event)">
      <label>Nome<input name="name" maxlength="32" minlength="3" required placeholder="Ex.: Kambas do Kilamba"></label>
      <label>Descrição<textarea name="description" maxlength="220" rows="3" placeholder="O que reúne esta comunidade?"></textarea></label>
      <label>Privacidade<select name="visibility"><option value="public">Pública — aparece na pesquisa</option><option value="private">Privada — só por convite</option></select></label>
      <div class="comm-fineprint">Podes criar até quatro comunidades. O líder pode convidar, moderar denúncias e encerrar o espaço.</div>
      <button class="comm-primary" type="submit">Criar comunidade</button>
    </form></div>`;
}
function commFeedView() {
  const s = COMMUNITY_APP_STATE;
  const compose = `<form class="comm-compose" onsubmit="commPostSubmit(event)"><textarea name="body" maxlength="1200" rows="3" required placeholder="Partilha uma ideia, pergunta ou novidade…"></textarea><div><small>Até 1 200 caracteres</small><button class="comm-primary" type="submit">Publicar</button></div></form>`;
  const posts = s.posts.map(p => `<article class="comm-post"><header><span class="comm-avatar">${commEscape((p.nick || '?').slice(0,1).toUpperCase())}</span><div><b>${commEscape(p.nick)}</b><small>${commTime(p.created)}</small></div><button class="comm-quiet-btn" aria-label="Denunciar publicação" onclick="commSetReport('post',${Number(p.id)},${Number(p.uid)})">⋯</button></header>
      <p class="comm-post-body">${commEscape(p.body).replace(/\n/g,'<br>')}</p>
      <div class="comm-reactions">${['👍','❤️','😂','🔥'].map(r => `<button class="${p.my_reaction === r ? 'on' : ''}" onclick="commReact(${Number(p.id)},'${r}')">${r} <small>${Number((p.reactions || {})[r]) || ''}</small></button>`).join('')}<button class="comm-report-link" onclick="commSetReport('post',${Number(p.id)},${Number(p.uid)})">Denunciar</button></div>
      <div class="comm-comments">${(p.comments || []).map(c => `<p><b>${commEscape(c.nick)}:</b> ${commEscape(c.body)}</p>`).join('') || '<small>Sem comentários ainda.</small>'}</div>
      <form class="comm-comment-form" onsubmit="commCommentSubmit(event,${Number(p.id)})"><input name="body" maxlength="500" required placeholder="Escreve um comentário"><button type="submit" aria-label="Comentar">➤</button></form></article>`).join('');
  return compose + (posts || '<div class="comm-empty">Ainda não há publicações. Sê o primeiro a partilhar!</div>');
}
function commChatView() {
  const s = COMMUNITY_APP_STATE;
  return `<div class="comm-chat"><div id="commMessages" class="comm-messages">${commMessagesHTML()}</div>
    <form class="comm-chat-form" onsubmit="commMessageSubmit(event)"><input name="body" maxlength="500" required autocomplete="off" placeholder="Escreve uma mensagem…"><button type="submit" aria-label="Enviar mensagem">➤</button></form>
    <small class="comm-fineprint">A conversa é visível apenas aos membros ativos desta comunidade.</small></div>`;
}
function commMessagesHTML() {
  return COMMUNITY_APP_STATE.messages.map(m => `<div class="comm-message ${Number(m.uid) === Number(COMMUNITY_APP_STATE.voice.me || (typeof G !== 'undefined' ? G.id : 0)) ? 'mine' : ''}"><b>${commEscape(m.nick)}</b><p>${commEscape(m.body).replace(/\n/g,'<br>')}</p><small>${commTime(m.created)} · <button onclick="commSetReport('message',${Number(m.id)},${Number(m.uid)})">Denunciar</button></small></div>`).join('') || '<div class="comm-empty">Ainda não há mensagens.</div>';
}
function commVoiceView() {
  const v = COMMUNITY_APP_STATE.voice;
  const roster = v.roster.map(p => `<span class="comm-voice-person"><i></i>${commEscape(p.nick)}${Number(p.id) === Number(v.me) ? ' (tu)' : ''}</span>`).join('');
  return `<section class="comm-voice-card"><div class="comm-voice-mark">🎙️</div><h3>Sala de voz</h3><p>Conversa por voz com até 4 membros. O navegador pedirá acesso ao microfone.</p>
    <div id="commVoiceList" class="comm-voice-list">${roster || '<small>Ninguém está na sala agora.</small>'}</div>
    ${v.error ? `<div class="comm-error">${commEscape(v.error)}</div>` : ''}
    ${v.joined ? `<div class="comm-voice-actions"><button class="comm-primary" onclick="commVoiceMute()">${v.muted ? '🔊 Ativar microfone' : '🔇 Silenciar'}</button><button class="comm-quiet-btn" onclick="commVoiceLeave()">Sair da sala</button></div>` : `<button class="comm-primary" onclick="commVoiceJoin()" ${v.busy ? 'disabled' : ''}>${v.busy ? 'A ligar…' : 'Entrar na sala'}</button>`}
    <p class="comm-fineprint">Versão beta ponto a ponto (WebRTC/STUN), sem gravação de áudio. Em algumas redes móveis a ligação pode não ser possível; não partilhes dados pessoais na sala.</p>
  </section><div id="commVoiceAudio" class="comm-audio-bin" aria-hidden="true"></div>`;
}
function commMembersView() {
  const s = COMMUNITY_APP_STATE, info = s.community || {};
  const invite = info.can_invite ? `<form class="comm-invite-form" onsubmit="commInviteSubmit(event)"><input name="nickname" maxlength="32" required placeholder="Nickname exato do jogador"><button class="comm-primary" type="submit">Convidar</button></form>` : '';
  const members = s.members.map(m => `<article class="comm-member"><span class="comm-avatar">${commEscape((m.nick || '?').slice(0,1).toUpperCase())}</span><div><b>${commEscape(m.nick)}</b><small>${m.role === 'owner' ? '👑 Líder' : m.role === 'moderator' ? '🛡️ Moderador' : 'Membro'}</small></div>${m.role !== 'owner' ? `<button class="comm-report-link" onclick="commSetReport('member',0,${Number(m.id)})">Denunciar</button>` : ''}</article>`).join('');
  return `<section class="comm-members-card"><h3>Membros <small>${Number(info.members) || s.members.length}</small></h3>${invite}${members || '<div class="comm-empty">Ainda não há membros.</div>'}</section>`;
}
function commRequestsView() {
  const s = COMMUNITY_APP_STATE;
  if (!s.community || !s.community.can_manage) return '<div class="comm-empty">Só líderes e moderadores podem ver os pedidos.</div>';
  return s.requests.length ? s.requests.map(r => `<article class="comm-request-card"><span class="comm-avatar">${commEscape((r.nick || '?').slice(0,1).toUpperCase())}</span><div class="comm-card-copy"><b>${commEscape(r.nick)}</b><small>Pedido enviado ${commTime(r.created)}</small>${r.message ? `<p>${commEscape(r.message)}</p>` : ''}</div><button class="comm-primary" onclick="commReviewRequest(${Number(r.uid)},'approve')">Aprovar</button><button class="comm-quiet-btn" onclick="commReviewRequest(${Number(r.uid)},'reject')">Recusar</button></article>`).join('') : '<div class="comm-empty">Não há pedidos pendentes.</div>';
}
function commReportsView() {
  const s = COMMUNITY_APP_STATE;
  if (!s.community || !s.community.can_manage) return '<div class="comm-empty">Só líderes e moderadores podem ver as denúncias.</div>';
  const rows = s.reports.map(r => `<article class="comm-report"><b>${commEscape(r.type)} · ${commEscape(COMMUNITY_REASON_LABELS[r.reason] || r.reason)}</b><p>${commEscape(r.details || 'Sem comentário adicional.')}</p><small>Enviada por ${commEscape(r.reporter)}${r.target ? ` · conteúdo de ${commEscape(r.target)}` : ''}</small><div><button class="comm-quiet-btn" onclick="commModerate(${Number(r.id)},'dismiss')">Ignorar</button><button class="comm-primary" onclick="commModerate(${Number(r.id)},'remove')">Remover/banir</button></div></article>`).join('');
  return rows || '<div class="comm-empty">Não há denúncias pendentes.</div>';
}
function commCommunitySettingsView() {
  const s = COMMUNITY_APP_STATE, info = s.community || {};
  const shareCode = info.role === 'owner' && info.join_code ? `<div class="comm-access-share"><div><b>Código para pedidos de entrada</b><small>Partilha-o com quem queres convidar. A pessoa pede acesso e um moderador aprova.</small></div><code>${commEscape(info.join_code)}</code><button class="comm-mini-btn" onclick="commCopyCode('${commEscape(info.join_code)}')">Copiar código</button></div>` : '';
  return `<section class="comm-settings-card"><h3>Sobre esta comunidade</h3><p>${commEscape(info.visibility === 'private' ? '🔒 Privada — entrada por convite ou aprovação.' : '🌐 Pública — pode ser encontrada na pesquisa e a entrada é aberta.')}</p>
    <p>${commEscape(info.description || 'Sem descrição.')}</p>${shareCode}<div class="comm-settings-actions"><button class="comm-quiet-btn" onclick="commLeave()">Sair da comunidade</button>${info.role === 'owner' ? '<button class="comm-danger-btn" onclick="commDelete()">Encerrar comunidade</button>' : ''}</div>
    <p class="comm-fineprint">As denúncias são encaminhadas aos moderadores. Convites por e-mail só são enviados se o destinatário tiver ativado essa opção.</p></section>`;
}
function commReportFormView() {
  const t = COMMUNITY_APP_STATE.reportTarget || {};
  return `<section class="comm-settings-card"><h3>Denunciar ${commEscape(t.type === 'community' ? 'comunidade' : t.type === 'member' ? 'membro' : 'conteúdo')}</h3><p>A denúncia será analisada pelo líder/moderador. Não receberás a identidade de quem a enviou.</p>
    <form class="comm-form" onsubmit="commSubmitReport(event)"><label>Motivo<select name="reason">${Object.entries(COMMUNITY_REASON_LABELS).map(([key,label])=>`<option value="${key}">${label}</option>`).join('')}</select></label><label>Detalhes (opcional)<textarea name="details" maxlength="240" rows="3" placeholder="Dá contexto sem incluir dados pessoais"></textarea></label><div class="comm-settings-actions"><button type="button" class="comm-quiet-btn" onclick="commSetTab('${COMMUNITY_APP_STATE.reportReturnTab}')">Cancelar</button><button class="comm-danger-btn" type="submit">Enviar denúncia</button></div></form></section>`;
}
function commDetailView() {
  const s = COMMUNITY_APP_STATE, c = s.community;
  if (!c) return '<div class="comm-app"><div class="comm-empty">A carregar comunidade…</div></div>';
  if (s.canRequest && !c.role) {
    const pending = s.requestStatus === 'pending', cooldown = !pending && !s.requestReady;
    const requestCopy = pending ? 'O teu pedido está à espera da aprovação do líder ou de um moderador.' : cooldown ? 'O teu pedido anterior não foi aprovado. Espera o período indicado para voltar a pedir entrada.' : 'Esta comunidade é privada. Envia um pedido; só te tornas membro quando um moderador o aprovar.';
    const requestAction = pending ? '<button class="comm-quiet-btn" onclick="commCancelJoinRequest()">Cancelar pedido</button>' : cooldown ? `<button class="comm-primary" disabled>Tenta novamente em ${Math.max(1,Math.ceil(s.requestWait/3600))} h</button>` : '<button class="comm-primary" onclick="commRequestJoin()">Pedir para entrar</button>';
    return `<div class="comm-app"><div class="comm-subhead"><button class="comm-back" onclick="commBack()">‹</button><div><small>🔒 ACESSO PRIVADO</small><h2>${commEscape(c.name)}</h2></div></div><p class="comm-intro">${commEscape(c.description || 'Um espaço privado para jogar e conversar juntos.')}</p><p class="comm-fineprint">Criada por ${commEscape(c.owner)} · ${Number(c.members)} membros</p><div class="comm-request-info">${commEscape(requestCopy)}</div>${requestAction}</div>`;
  }
  if (s.canJoin && !c.role) return `<div class="comm-app"><div class="comm-subhead"><button class="comm-back" onclick="commBack()">‹</button><div><small>COMUNIDADE PÚBLICA</small><h2>${commEscape(c.name)}</h2></div></div><p class="comm-intro">${commEscape(c.description || 'Um espaço para jogar e conversar juntos.')}</p><p class="comm-fineprint">Criada por ${commEscape(c.owner)} · ${Number(c.members)} membros</p><button class="comm-primary" onclick="commJoin(${Number(c.id)})">Entrar nesta comunidade</button></div>`;
  const tabs = [['feed','Feed'],['chat','Conversa'],['voice','Voz'],['members','Pessoas']];
  if (c.can_manage) tabs.push(['requests',`Pedidos${s.requests.length ? ` (${s.requests.length})` : ''}`],['reports','Denúncias']);
  tabs.push(['settings','Sobre']);
  let content = s.tab === 'feed' ? commFeedView() : s.tab === 'chat' ? commChatView() : s.tab === 'voice' ? commVoiceView() : s.tab === 'members' ? commMembersView() : s.tab === 'requests' ? commRequestsView() : s.tab === 'reports' ? commReportsView() : s.tab === 'report' ? commReportFormView() : commCommunitySettingsView();
  if (s.tab === 'requests' && !s.requestsLoaded) setTimeout(commLoadRequests, 0);
  if (s.tab === 'reports' && !s.reportsLoaded) setTimeout(commLoadReports, 0);
  if (s.tab === 'settings' && !s.emailPrefs) setTimeout(commLoadEmailPrefs, 0);
  return `<div class="comm-app comm-detail"><header class="comm-detail-head"><button class="comm-back" onclick="commBack()" aria-label="Voltar às comunidades">‹</button><div><small>${c.visibility === 'private' ? '🔒 PRIVADA' : '🌐 PÚBLICA'} · ${Number(c.members)} MEMBROS</small><h2>${commEscape(c.name)}</h2></div><button class="comm-quiet-btn" onclick="commSetReport('community',${Number(c.id)},0)" aria-label="Denunciar comunidade">⋯</button></header>
    <nav class="comm-detail-tabs">${tabs.map(([key,label])=>`<button class="${s.tab===key?'on':''}" onclick="commSetTab('${key}')">${label}</button>`).join('')}</nav>
    ${content}</div>`;
}
function communityView() {
  const s = COMMUNITY_APP_STATE;
  if (!s.screen) s.screen = 'home';
  if (s.currentId && s.screen === 'detail') { commSchedulePoll(); return commDetailView(); }
  commStopPoll();
  if (s.screen === 'create') return commCreateView();
  return commHomeView();
}
PHONE_VIEWS.comunidade = communityView;

async function commLoadHome(force = false) {
  const s = COMMUNITY_APP_STATE;
  if (s.loading || (!force && Date.now() - s.loadedAt < 12000)) return;
  s.loading = true; s.error = '';
  try {
    const [mine, invites, discover] = await Promise.all([
      commApi('mine'), commApi('invites'), commApi('list', { q: s.query }),
    ]);
    s.myCommunities = mine.communities || [];
    s.invites = invites.invites || [];
    s.communities = s.homeTab === 'mine' ? s.myCommunities : discover.communities || [];
    s.loadedAt = Date.now();
  } catch (e) { s.error = e.message; }
  finally { s.loading = false; commRender(); }
}
function commHomeTab(tab) {
  const s = COMMUNITY_APP_STATE; s.homeTab = tab; s.error = '';
  if (tab === 'email') commLoadEmailPrefs();
  else commLoadHome(true);
  commRender();
}
function commSearch(value) {
  const s = COMMUNITY_APP_STATE; s.query = String(value || '').slice(0,64); clearTimeout(s.searchTimer);
  s.searchTimer = setTimeout(async () => {
    try {
      const d = await commApi('list', { q: s.query }); s.communities = d.communities || [];
      const results = document.getElementById('commSearchResults');
      if (results && phoneApp === 'comunidade' && s.homeTab === 'discover') results.innerHTML = s.communities.length ? s.communities.map(i => commCommunityCard(i,true)).join('') : '<div class="comm-empty">Não encontrámos comunidades públicas com esse nome.</div>';
    } catch (e) { s.error = e.message; }
  }, 280);
}
function commStartCreate() { COMMUNITY_APP_STATE.screen='create'; commRender(); }
function commCancelCreate() { COMMUNITY_APP_STATE.screen='home'; commRender(); }
async function commOpenByCode(event) {
  event.preventDefault();const form=event.currentTarget;const code=String(new FormData(form).get('code')||'').trim().toUpperCase();
  if(!code)return;form.reset();await commOpen(code,true);
}
async function commRequestJoin() {
  const s=COMMUNITY_APP_STATE;if(!s.joinCode)return commNotify('Pede ao líder o código privado da comunidade.');
  try{await commApi('join_request',{join_code:s.joinCode});s.requestStatus='pending';s.canRequest=true;commRender();commNotify('Pedido enviado. Vais receber uma notificação quando for analisado.');}
  catch(e){commNotify(e.message);}
}
async function commCancelJoinRequest() {
  const s=COMMUNITY_APP_STATE;
  try{await commApi('join_request_cancel',{community_id:s.currentId});await commOpen(s.joinCode||s.currentId,true);commNotify('Pedido cancelado.');}
  catch(e){commNotify(e.message);}
}
async function commCopyCode(code) {
  try{await navigator.clipboard.writeText(String(code));commNotify('Código copiado. Partilha-o apenas com pessoas que queiras convidar.');}
  catch(_){prompt('Copia o código de acesso da comunidade:',String(code));}
}
async function commCreateSubmit(event) {
  event.preventDefault(); const form=event.currentTarget; const fd=new FormData(form);
  const button=form.querySelector('button[type="submit"]'); if(button) button.disabled=true;
  try {
    const d=await commApi('create',{name:fd.get('name'),description:fd.get('description'),visibility:fd.get('visibility')});
    COMMUNITY_APP_STATE.screen='detail'; COMMUNITY_APP_STATE.currentId=d.community_id; COMMUNITY_APP_STATE.tab='feed';
    await commOpen(d.community_id,true); commNotify('Comunidade criada. Convida os teus kambas!');
  } catch(e) { commNotify(e.message); if(button) button.disabled=false; }
}
async function commOpen(id, force=false) {
  const s=COMMUNITY_APP_STATE, target=String(id == null ? '' : id).trim(), isId=/^\d+$/.test(target);
  s.screen='detail'; s.currentId=isId?Number(target):0; s.joinCode=isId?'':target.toUpperCase(); s.community=null; s.canJoin=false; s.canRequest=false; s.requestReady=true; s.requestWait=0; s.requestStatus=''; s.posts=[]; s.members=[]; s.messages=[]; s.requests=[]; s.requestsLoaded=false; s.reportsLoaded=false; s.messageCursor=0; s.error='';
  commRender();
  try {
    const d=await commApi('open',isId?{community_id:s.currentId}:{join_code:s.joinCode});
    s.currentId=Number(d.community.id); s.community=d.community; s.posts=d.posts||[]; s.members=d.members||[]; s.canJoin=!!d.can_join; s.canRequest=!!d.can_request; s.requestReady=d.request_ready!==false; s.requestWait=Number(d.request_retry_in)||0; s.requestStatus=d.request_status||''; s.loadedAt=Date.now();
    if(s.tab==='chat' && !s.canJoin && !s.canRequest) await commLoadMessages(true);
    commRender(); if(!s.canJoin&&!s.canRequest)commSchedulePoll();else commStopPoll();
  } catch(e) { s.error=e.message; s.screen='home'; s.currentId=0; s.canRequest=false; commNotify(e.message); commRender(); }
}
function commBack() {
  if (COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy) commVoiceLeave(true);
  COMMUNITY_APP_STATE.screen='home'; COMMUNITY_APP_STATE.currentId=0; COMMUNITY_APP_STATE.community=null; COMMUNITY_APP_STATE.canJoin=false; COMMUNITY_APP_STATE.canRequest=false;
  COMMUNITY_APP_STATE.loadedAt=0; commStopPoll(); commLoadHome(true); commRender();
}
async function commJoin(id) {
  try { await commApi('join',{community_id:Number(id)}); await commOpen(Number(id),true); commNotify('Entraste na comunidade.'); }
  catch(e) { commNotify(e.message); }
}
async function commAcceptInvite(inviteId) {
  try { const d=await commApi('invite_accept',{invite_id:Number(inviteId)}); COMMUNITY_APP_STATE.tab='feed'; await commOpen(d.community_id,true); commNotify('Convite aceite.'); }
  catch(e) { commNotify(e.message); }
}
async function commDeclineInvite(inviteId) {
  try { await commApi('invite_decline',{invite_id:Number(inviteId)}); COMMUNITY_APP_STATE.loadedAt=0; await commLoadHome(true); }
  catch(e) { commNotify(e.message); }
}
async function commInviteSubmit(event) {
  event.preventDefault(); const form=event.currentTarget; const nickname=new FormData(form).get('nickname');
  try { await commApi('invite',{community_id:COMMUNITY_APP_STATE.currentId,nickname}); form.reset(); commNotify('Convite enviado.'); }
  catch(e) { commNotify(e.message); }
}
async function commPostSubmit(event) {
  event.preventDefault(); const form=event.currentTarget; const body=new FormData(form).get('body');
  try { await commApi('post',{community_id:COMMUNITY_APP_STATE.currentId,body}); form.reset(); await commOpen(COMMUNITY_APP_STATE.currentId,true); }
  catch(e) { commNotify(e.message); }
}
async function commCommentSubmit(event, postId) {
  event.preventDefault(); const form=event.currentTarget; const body=new FormData(form).get('body');
  try { await commApi('comment',{community_id:COMMUNITY_APP_STATE.currentId,post_id:Number(postId),body}); form.reset(); await commOpen(COMMUNITY_APP_STATE.currentId,true); }
  catch(e) { commNotify(e.message); }
}
async function commReact(postId,reaction) {
  const post=COMMUNITY_APP_STATE.posts.find(p=>Number(p.id)===Number(postId)); if(!post)return;
  try { const d=await commApi('react',{community_id:COMMUNITY_APP_STATE.currentId,post_id:Number(postId),reaction:post.my_reaction===reaction?'':reaction}); post.reactions=d.reactions||{}; post.my_reaction=post.my_reaction===reaction?'':reaction; commRender(); }
  catch(e){commNotify(e.message);}
}
async function commSetTab(tab) {
  const s=COMMUNITY_APP_STATE; if(tab==='report')return;
  s.tab=tab; s.error=''; if(tab==='reports')s.reportsLoaded=false; if(tab==='requests')s.requestsLoaded=false; commRender();
  if(tab==='chat') await commLoadMessages(true);
  if(tab==='requests') await commLoadRequests();
  if(tab==='reports') await commLoadReports();
  if(tab==='settings') await commLoadEmailPrefs();
  commSchedulePoll();
}
async function commLoadMessages(initial=false) {
  const s=COMMUNITY_APP_STATE; if(!s.currentId || !s.community || s.canJoin)return;
  try {
    const d=await commApi('messages',{community_id:s.currentId,after:initial?0:s.messageCursor});
    const list=d.messages||[];
    if(initial){s.messages=list;s.messageCursor=list.reduce((m,x)=>Math.max(m,Number(x.id)||0),0);}
    else if(list.length){s.messages.push(...list);s.messageCursor=list.reduce((m,x)=>Math.max(m,Number(x.id)||0),s.messageCursor);if(s.messages.length>100)s.messages=s.messages.slice(-100);}
    commRenderMessages(initial);
  }catch(e){if(initial)commNotify(e.message);}
}
function commRenderMessages(forceBottom=false) {
  const el=document.getElementById('commMessages'); if(!el)return;
  const nearBottom=el.scrollHeight-el.scrollTop-el.clientHeight<80;
  el.innerHTML=commMessagesHTML(); if(forceBottom||nearBottom)el.scrollTop=el.scrollHeight;
}
async function commMessageSubmit(event) {
  event.preventDefault();const form=event.currentTarget;const input=form.elements.body;const body=input.value;
  try {const d=await commApi('message',{community_id:COMMUNITY_APP_STATE.currentId,body});COMMUNITY_APP_STATE.messages.push(d.message);COMMUNITY_APP_STATE.messageCursor=Math.max(COMMUNITY_APP_STATE.messageCursor,Number(d.message.id)||0);input.value='';commRenderMessages();input.focus();}
  catch(e){commNotify(e.message);}
}
function commSchedulePoll() {
  const s=COMMUNITY_APP_STATE;clearTimeout(s.messagePoll);
  if(phoneApp!=='comunidade'||s.screen!=='detail'||!s.currentId||s.canJoin||s.canRequest)return;
  s.messagePoll=setTimeout(async()=>{
    if(phoneApp!=='comunidade'||s.screen!=='detail'||!s.currentId){commStopPoll();return;}
    if(s.tab==='chat') await commLoadMessages(false);
    if(s.tab==='feed') await commOpen(s.currentId,true);
    if(s.voice.joined) await commVoicePoll();
    commSchedulePoll();
  },s.voice.joined?2600:5200);
}
function commStopPoll() { clearTimeout(COMMUNITY_APP_STATE.messagePoll);COMMUNITY_APP_STATE.messagePoll=null; }
async function commLoadRequests() {
  const s=COMMUNITY_APP_STATE;if(!s.currentId||!s.community||!s.community.can_manage)return;
  try{const d=await commApi('join_requests',{community_id:s.currentId});s.requests=d.requests||[];s.requestsLoaded=true;const el=document.querySelector('.comm-detail');if(el)commRender();}
  catch(e){commNotify(e.message);}
}
async function commReviewRequest(targetUid,decision) {
  const s=COMMUNITY_APP_STATE;
  if(decision==='reject'&&!confirm('Recusar este pedido de entrada?'))return;
  try{await commApi('join_request_review',{community_id:s.currentId,target_uid:Number(targetUid),decision});s.requestsLoaded=false;await commLoadRequests();commNotify(decision==='approve'?'Pedido aprovado.':'Pedido recusado.');}
  catch(e){commNotify(e.message);}
}
async function commLoadReports() {
  const s=COMMUNITY_APP_STATE;if(!s.currentId||!s.community||!s.community.can_manage)return;
  try{const d=await commApi('reports',{community_id:s.currentId});s.reports=d.reports||[];s.reportsLoaded=true;const el=document.querySelector('.comm-detail');if(el)commRender();}
  catch(e){commNotify(e.message);}
}
async function commModerate(reportId,action) {
  try{await commApi('moderate',{community_id:COMMUNITY_APP_STATE.currentId,report_id:Number(reportId),action});await commLoadReports();commNotify(action==='dismiss'?'Denúncia arquivada.':'Ação de moderação aplicada.');}
  catch(e){commNotify(e.message);}
}
function commSetReport(type,id,targetUid) {
  const s=COMMUNITY_APP_STATE;s.reportTarget={type,target_id:Number(id)||0,target_uid:Number(targetUid)||0};s.reportReturnTab=s.tab;s.tab='report';commRender();
}
async function commSubmitReport(event) {
  event.preventDefault();const form=event.currentTarget;const fd=new FormData(form);const t=COMMUNITY_APP_STATE.reportTarget||{};
  try{await commApi('report',{community_id:COMMUNITY_APP_STATE.currentId,target_type:t.type,target_id:t.target_id,target_uid:t.target_uid,reason:fd.get('reason'),details:fd.get('details')});commNotify('Denúncia enviada. Obrigado por ajudares a manter a comunidade segura.');COMMUNITY_APP_STATE.tab=COMMUNITY_APP_STATE.reportReturnTab;COMMUNITY_APP_STATE.reportTarget=null;commRender();}
  catch(e){commNotify(e.message);}
}
async function commLeave() {
  if(!confirm('Queres sair desta comunidade?'))return;
  try{if(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy)await commVoiceLeave();await commApi('leave',{community_id:COMMUNITY_APP_STATE.currentId});commNotify('Saíste da comunidade.');commBack();}
  catch(e){commNotify(e.message);}
}
async function commDelete() {
  if(!confirm('Encerrar esta comunidade para todos os membros? Esta ação não pode ser desfeita.'))return;
  try{if(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy)await commVoiceLeave();await commApi('delete',{community_id:COMMUNITY_APP_STATE.currentId});commNotify('Comunidade encerrada.');commBack();}
  catch(e){commNotify(e.message);}
}
async function commLoadEmailPrefs() {
  const s=COMMUNITY_APP_STATE;if(s.emailPrefsLoading)return;s.emailPrefsLoading=true;
  try{const d=await commApi('email_prefs');s.emailPrefs=d.categories||{};}
  catch(e){commNotify(e.message);}
  finally{s.emailPrefsLoading=false;commRender();}
}
function commSaveEmailPref(key,value) {
  const s=COMMUNITY_APP_STATE;s.emailPrefs={...(s.emailPrefs||{}),[key]:!!value};
  s.emailPrefsSaveQueue=(s.emailPrefsSaveQueue||Promise.resolve()).then(async()=>{
    const d=await commApi('email_prefs',{categories:{...(s.emailPrefs||{})}});
    s.emailPrefs={...(s.emailPrefs||{}),...(d.categories||{})};commNotify('Preferência guardada.');
  }).catch(e=>{commNotify(e.message);});
  return s.emailPrefsSaveQueue;
}

function commVoiceEnsureAudio() {
  let el=document.getElementById('commVoiceAudio');
  if(!el){el=document.createElement('div');el.id='commVoiceAudio';el.className='comm-audio-bin';el.setAttribute('aria-hidden','true');document.body.appendChild(el);}
  return el;
}
function commVoiceRenderRoster() {
  const v=COMMUNITY_APP_STATE.voice,el=document.getElementById('commVoiceList');if(!el)return;
  el.innerHTML=v.roster.length?v.roster.map(p=>`<span class="comm-voice-person"><i></i>${commEscape(p.nick)}${Number(p.id)===Number(v.me)?' (tu)':''}</span>`).join(''):'<small>Ninguém está na sala agora.</small>';
}
async function commVoiceJoin() {
  const v=COMMUNITY_APP_STATE.voice;if(v.busy||v.joined)return;
  if(!window.isSecureContext||!navigator.mediaDevices||!navigator.mediaDevices.getUserMedia){v.error='A voz precisa de uma ligação HTTPS e de um navegador com suporte a microfone.';commRender();return;}
  if(!window.RTCPeerConnection){v.error='Este navegador não suporta chamadas WebRTC.';commRender();return;}
  const cid=COMMUNITY_APP_STATE.currentId,attempt=++v.joinAttempt;v.busy=true;v.error='';commRender();
  let stream=null,serverJoined=false;
  try{
    stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true},video:false});
    if(attempt!==v.joinAttempt||phoneApp!=='comunidade'){stream.getTracks().forEach(t=>t.stop());return;}
    const d=await commApi('voice_join',{community_id:cid});serverJoined=true;
    if(attempt!==v.joinAttempt||phoneApp!=='comunidade'){
      stream.getTracks().forEach(t=>t.stop());
try{await commApi('voice_leave',{community_id:cid});}catch(_){}
      return;
    }
    v.stream=stream;v.joined=true;v.communityId=cid;v.me=Number(d.me);v.roster=[{id:v.me,nick:(typeof G!=='undefined'&&G.nome)||'Tu'},...(d.peers||[])];v.lastSignal=0;v.muted=false;v.error='';
    commVoiceEnsureAudio();commVoiceRenderRoster();commRender();commSchedulePoll();
  }catch(e){if(serverJoined){try{await commApi('voice_leave',{community_id:cid});}catch(_){}}if(stream)stream.getTracks().forEach(t=>t.stop());v.stream=null;v.joined=false;if(attempt===v.joinAttempt){v.error=e.message||'Não foi possível entrar na sala.';commRender();}}
  finally{if(attempt===v.joinAttempt)v.busy=false;}
}
function commVoiceMakePeer(peer,initiator) {
  const v=COMMUNITY_APP_STATE.voice,id=Number(peer.id);if(!v.joined||!v.stream||!id||v.peers.has(id))return v.peers.get(id);
  try{
    const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.l.google.com:19302'}]});
    const rec={pc,pending:[],nick:peer.nick||('Jogador'+id)};v.peers.set(id,rec);
    v.stream.getTracks().forEach(track=>pc.addTrack(track,v.stream));
    pc.onicecandidate=e=>{if(e.candidate)commVoiceSendSignal(id,'candidate',e.candidate.toJSON?e.candidate.toJSON():e.candidate);};
    pc.ontrack=e=>{
      const bin=commVoiceEnsureAudio();let audio=document.getElementById('comm-audio-'+id);
      if(!audio){audio=document.createElement('audio');audio.id='comm-audio-'+id;audio.autoplay=true;audio.playsInline=true;bin.appendChild(audio);}
      audio.srcObject=(e.streams&&e.streams[0])||new MediaStream([e.track]);
      const promise=audio.play();if(promise&&promise.catch)promise.catch(()=>{});
    };
    pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed'||pc.connectionState==='closed'){const a=document.getElementById('comm-audio-'+id);if(a)a.remove();}};
    if(initiator){pc.createOffer().then(async offer=>{await pc.setLocalDescription(offer);await commVoiceSendSignal(id,'offer',pc.localDescription.toJSON());}).catch(()=>{});}
    return rec;
  }catch(_){v.error='Não foi possível criar a ligação de voz.';commVoiceRenderRoster();return null;}
}
async function commVoiceSendSignal(to,kind,payload) {
  try{await commApi('voice_signal',{community_id:COMMUNITY_APP_STATE.voice.communityId||COMMUNITY_APP_STATE.currentId,to_uid:Number(to),kind,payload});}
  catch(e){if(kind==='offer'||kind==='answer')COMMUNITY_APP_STATE.voice.error=e.message;}
}
async function commVoiceHandleSignal(signal) {
  const v=COMMUNITY_APP_STATE.voice,from=Number(signal.from),peer=(v.roster||[]).find(p=>Number(p.id)===from)||{id:from,nick:'Jogador'};
  const rec=commVoiceMakePeer(peer,Number(v.me)<from);if(!rec)return;
  try{
    if(signal.kind==='offer'){
      await rec.pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
      for(const c of rec.pending.splice(0))await rec.pc.addIceCandidate(new RTCIceCandidate(c));
      const answer=await rec.pc.createAnswer();await rec.pc.setLocalDescription(answer);await commVoiceSendSignal(from,'answer',rec.pc.localDescription.toJSON());
    }else if(signal.kind==='answer'){
      if(!rec.pc.currentRemoteDescription)await rec.pc.setRemoteDescription(new RTCSessionDescription(signal.payload));
      for(const c of rec.pending.splice(0))await rec.pc.addIceCandidate(new RTCIceCandidate(c));
    }else if(signal.kind==='candidate'){
      if(rec.pc.remoteDescription)await rec.pc.addIceCandidate(new RTCIceCandidate(signal.payload));else rec.pending.push(signal.payload);
    }
  }catch(_){/* ICE may race with a peer leaving; the next roster poll cleans it up. */}
}
async function commVoicePoll() {
  const v=COMMUNITY_APP_STATE.voice,cid=v.communityId||COMMUNITY_APP_STATE.currentId;if(!v.joined||v.busy||!cid)return;
  v.busy=true;
  try{
    const d=await commApi('voice_state',{community_id:cid,last_signal:v.lastSignal});
    if(!v.joined||v.communityId!==cid)return;
    const peers=d.peers||[],next=[{id:v.me,nick:(typeof G!=='undefined'&&G.nome)||'Tu'},...peers],active=new Set(peers.map(p=>Number(p.id)));
    for(const [id,rec] of v.peers){if(!active.has(Number(id))){try{rec.pc.close();}catch(_){}v.peers.delete(id);const a=document.getElementById('comm-audio-'+id);if(a)a.remove();}}
    v.roster=next;
    for(const peer of peers)commVoiceMakePeer(peer,Number(v.me)<Number(peer.id));
    for(const signal of d.signals||[]){v.lastSignal=Math.max(v.lastSignal,Number(signal.id)||0);await commVoiceHandleSignal(signal);}
    commVoiceRenderRoster();
  }catch(e){if(/sessão inválida|membro|saiu/i.test(e.message||'')){v.error=e.message;await commVoiceLeave(true);} }
  finally{v.busy=false;}
}
function commVoiceMute() {
  const v=COMMUNITY_APP_STATE.voice;if(!v.joined||!v.stream)return;
  v.muted=!v.muted;v.stream.getAudioTracks().forEach(track=>track.enabled=!v.muted);commRender();
}
async function commVoiceLeave(silent=false) {
  const v=COMMUNITY_APP_STATE.voice;if(!v.joined&&!v.stream&&!v.busy)return;
  const cid=v.communityId||COMMUNITY_APP_STATE.currentId;v.joinAttempt++;v.joined=false;v.busy=false;commStopPoll();
  try{await commApi('voice_leave',{community_id:cid});}catch(_){}
  for(const rec of v.peers.values()){try{rec.pc.close();}catch(_){}}
  v.peers.clear();if(v.stream){v.stream.getTracks().forEach(track=>track.stop());v.stream=null;}
  document.querySelectorAll('.comm-audio-bin audio').forEach(a=>{a.srcObject=null;a.remove();});
  v.roster=[];v.me=0;v.lastSignal=0;v.muted=false;v.communityId=0;
  if(!silent&&phoneApp==='comunidade')commRender();
}
const _communityBasePhoneHome=phoneHome;
phoneHome=function(){commStopPoll();if(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy)commVoiceLeave(true);return _communityBasePhoneHome.apply(this,arguments);};
const _communityBaseClosePhone=closePhone;
closePhone=function(){if(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy)commVoiceLeave(true);commStopPoll();return _communityBaseClosePhone.apply(this,arguments);};
document.addEventListener('visibilitychange',()=>{if(document.hidden&&(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy))commVoiceLeave(true);});
window.addEventListener('pagehide',()=>{if(COMMUNITY_APP_STATE.voice.joined||COMMUNITY_APP_STATE.voice.busy)commVoiceLeave(true);});
