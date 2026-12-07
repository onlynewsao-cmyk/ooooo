/* =========================================================
   MAPA DE LOCAIS — seleção por mapa/lista + caminhada até ao interior
   ========================================================= */
const LM = { selected: '', kind: 'todos', q: '' };
const LM_KIND = {
  casa: 'casa', abrigo: 'casa', imobiliaria: 'casa', banco: 'servicos', clinica: 'servicos', hospital: 'servicos', siac: 'servicos',
  emprego: 'servicos', escola: 'servicos', uan: 'servicos', ukianda: 'servicos', ispm: 'servicos', igreja: 'lazer',
  praia: 'lazer', farra: 'lazer', ginasio: 'lazer', restaurante: 'lazer', cantina: 'lazer', salao: 'lazer',
  mercado: 'compras', shopping: 'compras', stand: 'transportes', motos: 'transportes', bikes: 'transportes',
  estacao: 'transportes', aeroporto: 'transportes', cadeia: 'servicos', cela: 'servicos', empresa: 'trabalho', obras: 'trabalho',
  welcome: 'lazer', agencia: 'trabalho',
};
function lmEntries() {
  if (typeof LOC_POS === 'undefined' || typeof PANELS === 'undefined' || typeof HIT_BOXES === 'undefined') return [];
  const luandaOnly = typeof PROV_SO_LUANDA !== 'undefined' ? PROV_SO_LUANDA : new Set();
  return Object.entries(LOC_POS).filter(([id, L]) => {
    // buildHits() also gives every LOC_POS entry a small 3.6 m fallback target;
    // some valid interiors (for example the cell) intentionally have no large footprint.
    if (!L || !PANELS[id]) return false;
    if (typeof locationAvailable === 'function' && !locationAvailable(id)) return false;
    if (id === 'cela' && !(G && G.preso > 0)) return false;
    if (G && G.cidade && G.cidade.prov !== 'Luanda' && luandaOnly.has(id)) return false;
    return true;
  }).sort((a, b) => String(a[1].n).localeCompare(String(b[1].n), 'pt'));
}
function lmEscId(id) { return JSON.stringify(String(id)).replace(/</g, '\\u003c'); }
function lmName(id, L) { return `${L.ico || '📍'} ${L.n || id}`; }
function lmCategory(id) { return LM_KIND[id] || 'servicos'; }
function lmMapSvg(entries) {
  if (!entries.length) return '<div class="lm-empty">Não há destinos disponíveis neste mapa.</div>';
  const xs = entries.map(([, L]) => +L.x || 0), zs = entries.map(([, L]) => +L.z || 0);
  let x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  if (x1 - x0 < 1) { x0 -= 1; x1 += 1; } if (z1 - z0 < 1) { z0 -= 1; z1 += 1; }
  const W = 560, H = 330, pad = 42, sx = x => pad + (x - x0) / (x1 - x0) * (W - pad * 2), sy = z => pad + (z1 - z) / (z1 - z0) * (H - pad * 2);
  let s = `<svg class="lm-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Mapa interactivo dos locais disponíveis"><defs><linearGradient id="lmBg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#254e43"/><stop offset="1" stop-color="#142b31"/></linearGradient><pattern id="lmGrid" width="28" height="28" patternUnits="userSpaceOnUse"><path d="M28 0H0V28" fill="none" stroke="#d9e8da" stroke-opacity=".06" stroke-width="1"/></pattern><filter id="lmGlow"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs><rect width="${W}" height="${H}" rx="24" fill="url(#lmBg)"/><rect width="${W}" height="${H}" rx="24" fill="url(#lmGrid)"/>`;
  // Ruas esquemáticas: a lista continua a ser a fonte exacta das coordenadas dos edifícios.
  for (let i = 1; i <= 4; i++) {
    const y = pad + i * (H - pad * 2) / 5, x = pad + i * (W - pad * 2) / 5;
    s += `<path d="M20 ${y.toFixed(1)} H540 M${x.toFixed(1)} 16 V314" stroke="#d9d2c2" stroke-opacity=".22" stroke-width="8" stroke-linecap="round"/>`;
    s += `<path d="M20 ${y.toFixed(1)} H540 M${x.toFixed(1)} 16 V314" stroke="#f7e5ab" stroke-opacity=".34" stroke-width="1.5" stroke-dasharray="8 10"/>`;
  }
  const sel = entries.find(([id]) => id === LM.selected);
  if (sel) s += `<path d="M${sx(sel[1].x).toFixed(1)} ${sy(sel[1].z).toFixed(1)} L${W - 30} 28" stroke="#ffcb00" stroke-opacity=".55" stroke-width="2" stroke-dasharray="5 7"/>`;
  entries.forEach(([id, L]) => {
    const x = sx(L.x).toFixed(1), y = sy(L.z).toFixed(1), active = id === LM.selected;
    s += `<g class="lm-pin ${active ? 'on' : ''}" role="button" tabindex="0" aria-label="${esc(L.n || id)}" onclick="lmSelect(${lmEscId(id)})" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();lmSelect(${lmEscId(id)})}"><circle class="halo" cx="${x}" cy="${y}" r="${active ? 21 : 16}"/><circle class="dot" cx="${x}" cy="${y}" r="${active ? 14 : 11}"/><text x="${x}" y="${(+y + 1).toFixed(1)}">${L.ico || '📍'}</text></g>`;
  });
  s += `<g class="lm-compass" transform="translate(520 40)"><circle r="18"/><path d="M0 -12 5 7 0 3 -5 7Z"/><text y="-23">N</text></g></svg>`;
  return s;
}
function lmSelect(id) { LM.selected = id; lmRender(); }
function lmSetKind(kind) { LM.kind = kind; lmRender(); }
function lmSetQuery(v) { LM.q = String(v || '').slice(0, 50); const p = document.getElementById('lmList'); const top = p && p.scrollTop; lmRender(); const n = document.getElementById('lmList'); if (n) n.scrollTop = top || 0; }
function lmRender() {
  const host = document.getElementById('lmHost'); if (!host) return;
  const all = lmEntries();
  if (!all.some(([id]) => id === LM.selected)) LM.selected = all.length ? all[0][0] : '';
  const q = LM.q.trim().toLocaleLowerCase('pt');
  const filtered = all.filter(([id, L]) => (LM.kind === 'todos' || lmCategory(id) === LM.kind) && (!q || `${L.n} ${L.zona || ''} ${id}`.toLocaleLowerCase('pt').includes(q)));
  if (!filtered.some(([id]) => id === LM.selected)) LM.selected = filtered.length ? filtered[0][0] : '';
  const chosen = filtered.find(([id]) => id === LM.selected);
  host.innerHTML = `<div class="lm-top"><div><small>MAPA INTERACTIVO · ${esc(G && G.cidade ? `${G.cidade.mun}, ${G.cidade.prov}` : 'Cidade')}</small><h2>Escolhe um destino</h2><p>Marca um ponto e toca em <b>Ir andando</b>: a personagem segue pela cidade e entra no local.</p></div><button class="lm-x" onclick="closeModal()" aria-label="Fechar mapa">✕</button></div>
    <div class="lm-filters"><input type="search" value="${esc(LM.q)}" placeholder="🔎 Procurar local…" oninput="lmSetQuery(this.value)" aria-label="Procurar local">${[['todos','Todos'],['servicos','Serviços'],['trabalho','Trabalho'],['lazer','Lazer'],['compras','Compras'],['transportes','Transportes'],['casa','Casa']].map(([k,t]) => `<button class="${LM.kind === k ? 'on' : ''}" onclick="lmSetKind('${k}')">${t}</button>`).join('')}</div>
    <div class="lm-layout"><div class="lm-mapbox">${lmMapSvg(filtered)}<div class="lm-maplegend"><span>● Edifício com interior</span><span>🧭 ${filtered.length} locais</span></div></div>
      <div class="lm-side"><div class="lm-selected">${chosen ? `<span>${chosen[1].ico || '📍'}</span><div><b>${esc(chosen[1].n || chosen[0])}</b><small>${esc(chosen[1].zona || (G && G.cidade ? G.cidade.mun : 'Cidade'))} · ${lmCategory(chosen[0])}</small></div>` : '<span>📍</span><div><b>Sem destino</b><small>Escolhe um ponto no mapa</small></div>'}</div>
        <button class="lm-go" ${chosen ? '' : 'disabled'} onclick="lmWalk(${lmEscId(LM.selected)})">🚶 Ir andando e entrar</button>
        <div class="lm-list" id="lmList">${filtered.length ? filtered.map(([id,L]) => `<button class="lm-row ${id === LM.selected ? 'on' : ''}" onclick="lmSelect(${lmEscId(id)})"><span>${L.ico || '📍'}</span><b>${esc(L.n || id)}</b><small>${esc(L.zona || 'Cidade')}</small><i>${id === LM.selected ? '●' : '›'}</i></button>`).join('') : '<div class="lm-empty">Nenhum local corresponde à procura.</div>'}</div>
      </div></div><div class="lm-foot"><span>💡 Também podes clicar directamente num edifício no mundo 3D.</span><button onclick="closeModal()">Fechar</button></div>`;
  const list = document.getElementById('lmList'); if (list && LM._scroll) list.scrollTop = LM._scroll;
}
function lmOpen() {
  if (!G || !player || mode !== 'game') return toast('Entra no jogo para abrir o mapa de locais.');
  const all = lmEntries(); if (!all.some(([id]) => id === LM.selected)) LM.selected = all.length ? all[0][0] : '';
  LM.kind = 'todos'; LM.q = ''; LM._scroll = 0;
  openModal('<div id="lmHost"></div>');
  document.getElementById('modalBox').classList.add('mapfull');
  lmRender();
}
function lmWalk(id) {
  if (!id || !LOC_POS[id]) return;
  closeModal(); if (typeof panelId !== 'undefined' && panelId) closePanel(); if (typeof phoneApp !== 'undefined' && phoneApp) closePhone();
  setTimeout(() => {
    try { tapEnter(id); } catch (e) { console.error('map-walk', id, e); toast('Não foi possível encontrar esse caminho.'); }
  }, 0);
}
(function lmBoot() {
  const add = () => {
    const htr = document.querySelector('#hud .htr'); if (!htr) return setTimeout(add, 250);
    if (!document.getElementById('lmBtn')) {
      const b = document.createElement('button'); b.id = 'lmBtn'; b.className = 'lm-btn'; b.type = 'button'; b.innerHTML = '🗺️ <b>Locais</b>';
      b.title = 'Escolher um local no mapa e ir andando'; b.onclick = lmOpen;
      const clock = document.getElementById('clock'); htr.insertBefore(b, clock || null);
    }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', add); else add();
  const st = document.createElement('style'); st.textContent = `
#modalBox.mapfull{max-width:1080px;width:min(1080px,96vw);max-height:92vh;padding:22px;background:linear-gradient(145deg,rgba(20,27,31,.99),rgba(14,17,23,.99));border-color:rgba(255,203,0,.28)}
.lm-btn{width:150px;padding:7px 10px;border-radius:11px;background:rgba(16,21,27,.92);border:1px solid rgba(255,203,0,.5);color:#fff;font-size:12px;font-weight:800;box-shadow:0 5px 18px rgba(0,0,0,.35)}.lm-btn:hover{background:#2b291d;border-color:#ffcb00}.lm-btn b{color:#ffcb00}
.lm-top{display:flex;justify-content:space-between;align-items:flex-start;gap:16px;margin-bottom:14px}.lm-top small{font-size:10px;letter-spacing:1.2px;color:#f2c942;font-weight:900}.lm-top h2{font-size:23px;line-height:1.15;margin:4px 0}.lm-top p{color:#adb7bd;font-size:12.5px;line-height:1.45}.lm-top p b{color:#ffdc67}.lm-x{border:1px solid #38434b;background:#202831;border-radius:10px;width:38px;height:38px;flex:none}
.lm-filters{display:flex;gap:6px;overflow:auto;padding:2px 1px 12px;scrollbar-width:thin}.lm-filters input{flex:1;min-width:145px;border:1px solid #34414b;border-radius:10px;background:#111820;color:#fff;padding:8px 10px;outline:none}.lm-filters button{flex:none;padding:8px 10px;border-radius:10px;border:1px solid #36414a;background:#172028;color:#bac3c9;font-size:11px;font-weight:800}.lm-filters button.on{background:#3a3218;border-color:#ffcb00;color:#ffdc67}
.lm-layout{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(265px,.85fr);gap:14px;min-height:360px}.lm-mapbox{position:relative;min-height:350px;border-radius:17px;overflow:hidden;background:#14272a;border:1px solid #32454a}.lm-svg{width:100%;height:100%;min-height:350px;display:block}.lm-pin{cursor:pointer;outline:none}.lm-pin .halo{fill:rgba(255,203,0,.1);stroke:rgba(255,203,0,.28);stroke-width:1.4}.lm-pin .dot{fill:#f8bd45;stroke:#fff4c7;stroke-width:2}.lm-pin text{font-size:14px;text-anchor:middle;dominant-baseline:central;pointer-events:none}.lm-pin.on .halo{fill:rgba(255,203,0,.24);stroke:#ffcb00;stroke-width:2.5;filter:url(#lmGlow)}.lm-pin.on .dot{fill:#ed5a43}.lm-compass circle{fill:#101b20;stroke:#dae6d8;stroke-width:1.4}.lm-compass path{fill:#ffcb00}.lm-compass text{fill:#f5f5f5;font-size:10px;text-anchor:middle;font-weight:900}.lm-maplegend{position:absolute;left:12px;right:12px;bottom:10px;display:flex;justify-content:space-between;gap:8px;color:#cad2d0;font-size:10px;text-shadow:0 1px 3px #000}.lm-side{display:flex;flex-direction:column;min-height:0}.lm-selected{display:flex;align-items:center;gap:10px;padding:12px;border-radius:14px;background:#19232b;border:1px solid #3c4444}.lm-selected>span{font-size:26px}.lm-selected>div{display:flex;flex-direction:column;min-width:0}.lm-selected b{font-size:13px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lm-selected small{font-size:10.5px;color:#a8b2b6;margin-top:3px;text-transform:capitalize}.lm-go{margin:8px 0;padding:12px;border-radius:12px;background:linear-gradient(135deg,#ffd947,#ffaf19);color:#201a08;font-weight:950;font-size:13px}.lm-go:disabled{opacity:.45}.lm-list{overflow:auto;max-height:276px;border:1px solid #2b363d;border-radius:13px;scrollbar-width:thin}.lm-row{width:100%;display:grid;grid-template-columns:26px minmax(0,1fr) auto 13px;align-items:center;text-align:left;gap:7px;padding:8px 9px;border-bottom:1px solid rgba(255,255,255,.06);color:#eef0ed}.lm-row:last-child{border-bottom:0}.lm-row>span{font-size:17px}.lm-row b{font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.lm-row small{font-size:9px;color:#8c9a9c;white-space:nowrap}.lm-row i{font-size:12px;font-style:normal;color:#9aa6a6}.lm-row.on{background:rgba(255,203,0,.11);color:#ffe28b}.lm-empty{padding:24px;color:#aeb9b7;text-align:center;font-size:12px}.lm-foot{display:flex;justify-content:space-between;align-items:center;gap:12px;padding-top:12px;color:#9eaaa9;font-size:10.5px}.lm-foot button{padding:7px 12px;border-radius:9px;background:#242e36;border:1px solid #3d484f;font-size:11px}
@media(max-width:720px){#modalBox.mapfull{padding:14px;width:96vw;max-height:94vh}.lm-top h2{font-size:20px}.lm-layout{grid-template-columns:1fr;min-height:0;gap:9px}.lm-mapbox{min-height:220px;max-height:240px}.lm-svg{min-height:220px}.lm-list{max-height:28vh}.lm-maplegend{font-size:9px}.lm-foot{font-size:9px}.lm-filters button{padding:7px 8px}}
`;
  document.head.appendChild(st);
  const _close = closeModal;
  closeModal = function () { const b = document.getElementById('modalBox'); if (b) b.classList.remove('mapfull'); return _close.apply(this, arguments); };
})();
