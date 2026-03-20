// ── STATE ──────────────────────────────────────────────────────────
let builds = [];
let items  = [];
let editBuildId = null;
let editItemId  = null;

// ── STORAGE: localStorage (cache) + GitHub Gist (cloud) ───────────
const LS_BUILDS  = 'poe_builds_v3';
const LS_ITEMS   = 'poe_items_v3';
const LS_GCFG    = 'poe_gist_cfg';
const GIST_FILE  = 'poe_tracker_data.json';

let gistCfg   = { token: '', gistId: '', autoMs: 0 };
let autoSyncTimer = null;
let isSyncing = false;

function loadLocalCfg() {
  try { gistCfg = JSON.parse(localStorage.getItem(LS_GCFG) || '{}'); gistCfg.token=gistCfg.token||''; gistCfg.gistId=gistCfg.gistId||''; gistCfg.autoMs=parseInt(gistCfg.autoMs)||0; } catch { gistCfg={token:'',gistId:'',autoMs:0}; }
}
function saveLocalCfg() { localStorage.setItem(LS_GCFG, JSON.stringify(gistCfg)); }

function load() {
  try { builds = JSON.parse(localStorage.getItem(LS_BUILDS) || '[]'); } catch { builds = []; }
  try { items  = JSON.parse(localStorage.getItem(LS_ITEMS)  || '[]'); } catch { items  = []; }
}
function save() {
  localStorage.setItem(LS_BUILDS, JSON.stringify(builds));
  localStorage.setItem(LS_ITEMS,  JSON.stringify(items));
  if (gistCfg.token && gistCfg.gistId) scheduleDebouncedSync();
}

// ── DEBOUNCE SYNC (saves to Gist 3s after last change) ────────────
let debounceTimer = null;
function scheduleDebouncedSync() {
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => syncToGist(false), 3000);
}

// ── GIST API ──────────────────────────────────────────────────────
async function gistRequest(method, gistId, body) {
  const url = gistId
    ? `https://api.github.com/gists/${gistId}`
    : 'https://api.github.com/gists';
  const r = await fetch(url, {
    method,
    headers: {
      'Authorization': `Bearer ${gistCfg.token}`,
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) throw new Error(`GitHub API ${r.status}: ${r.statusText}`);
  return r.json();
}

async function syncToGist(showToast=true) {
  if (!gistCfg.token) return;
  if (isSyncing) return;
  isSyncing = true;
  setSyncDot('syncing');
  try {
    const payload = { builds, items, savedAt: new Date().toISOString() };
    const fileContent = JSON.stringify(payload, null, 2);
    if (gistCfg.gistId) {
      await gistRequest('PATCH', gistCfg.gistId, { files: { [GIST_FILE]: { content: fileContent } } });
    } else {
      const res = await gistRequest('POST', null, {
        description: 'PoE Build Tracker — dados',
        public: false,
        files: { [GIST_FILE]: { content: fileContent } }
      });
      gistCfg.gistId = res.id;
      saveLocalCfg();
      document.getElementById('f_ggist').value = res.id;
    }
    setSyncDot('connected');
    document.getElementById('syncLabel').textContent = 'Sincronizado ' + new Date().toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'});
    if (showToast) toast('✓ Dados salvos na nuvem!', 'ok');
  } catch(e) {
    setSyncDot('error');
    if (showToast) toast('✗ Erro ao sincronizar: ' + e.message, 'err');
    console.error(e);
  }
  isSyncing = false;
}

async function syncFromGist() {
  if (!gistCfg.token || !gistCfg.gistId) return false;
  isSyncing = true;
  setSyncDot('syncing');
  try {
    const res = await gistRequest('GET', gistCfg.gistId);
    const raw = res.files?.[GIST_FILE]?.content;
    if (!raw) throw new Error('Arquivo não encontrado no Gist');
    const d = JSON.parse(raw);
    if (d.builds) { builds = d.builds; localStorage.setItem(LS_BUILDS, JSON.stringify(builds)); }
    if (d.items)  { items  = d.items;  localStorage.setItem(LS_ITEMS,  JSON.stringify(items)); }
    setSyncDot('connected');
    document.getElementById('syncLabel').textContent = 'Sincronizado ' + new Date().toLocaleTimeString('pt-BR', {hour:'2-digit',minute:'2-digit'});
    isSyncing = false;
    return true;
  } catch(e) {
    setSyncDot('error');
    toast('✗ Erro ao carregar da nuvem: ' + e.message, 'err');
    isSyncing = false;
    return false;
  }
}

function setSyncDot(state) {
  const dot = document.getElementById('syncDot');
  dot.className = 'sync-dot' + (state ? ' ' + state : '');
}

async function syncNow() {
  await syncToGist(true);
}

// ── GIST MODAL ────────────────────────────────────────────────────
function openGistModal() {
  loadLocalCfg();
  document.getElementById('f_gtoken').value = gistCfg.token || '';
  document.getElementById('f_ggist').value  = gistCfg.gistId || '';
  document.getElementById('f_gauto').value  = String(gistCfg.autoMs || 0);
  document.getElementById('gistStatusMsg').style.display = 'none';
  openModal('gistModal');
}

async function testGist() {
  const token = document.getElementById('f_gtoken').value.trim();
  const gid   = document.getElementById('f_ggist').value.trim();
  const msg   = document.getElementById('gistStatusMsg');
  if (!token) { showGistMsg('error', 'Token é obrigatório.'); return; }
  showGistMsg('info', 'Testando conexão...');
  try {
    const r = await fetch('https://api.github.com/user', {
      headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json' }
    });
    if (!r.ok) throw new Error('Token inválido');
    const u = await r.json();
    if (gid) {
      const rg = await fetch(`https://api.github.com/gists/${gid}`, {
        headers: { 'Authorization': `Bearer ${token}`, 'Accept': 'application/vnd.github+json' }
      });
      if (!rg.ok) throw new Error('Gist ID não encontrado');
    }
    showGistMsg('ok', `✓ Conectado como @${u.login}${gid?' — Gist encontrado!':' — Novo Gist será criado.'}`);
  } catch(e) { showGistMsg('error', '✗ ' + e.message); }
}

function showGistMsg(type, txt) {
  const el = document.getElementById('gistStatusMsg');
  const colors = { ok: ['rgba(46,204,113,0.1)', 'rgba(46,204,113,0.4)', '#2ecc71'], error: ['rgba(231,76,60,0.1)', 'rgba(231,76,60,0.4)', '#e74c3c'], info: ['rgba(52,152,219,0.1)', 'rgba(52,152,219,0.4)', '#3498db'] };
  const [bg, br, tc] = colors[type] || colors.info;
  el.style.cssText = `display:block;background:${bg};border:1px solid ${br};color:${tc};padding:10px 14px;border-radius:8px;font-size:13px`;
  el.textContent = txt;
}

async function saveGistConfig() {
  const token = document.getElementById('f_gtoken').value.trim();
  if (!token) { showGistMsg('error', 'Token é obrigatório.'); return; }
  gistCfg.token  = token;
  gistCfg.gistId = document.getElementById('f_ggist').value.trim();
  gistCfg.autoMs = parseInt(document.getElementById('f_gauto').value) || 0;
  saveLocalCfg();
  setupAutoSync();
  showGistMsg('info', 'Conectando...');
  // Try to load from Gist first (pull remote data)
  const loaded = await syncFromGist();
  if (loaded) {
    renderAll();
    showGistMsg('ok', '✓ Conectado! Dados carregados da nuvem.');
    document.getElementById('btnSync').style.display = '';
    setSyncDot('connected');
    setTimeout(() => { closeModal('gistModal'); toast('☁ Nuvem conectada!', 'ok'); }, 1200);
  } else {
    // No remote data yet — push local data
    await syncToGist(false);
    if (gistCfg.gistId) {
      document.getElementById('f_ggist').value = gistCfg.gistId;
      showGistMsg('ok', '✓ Gist criado e dados enviados! ID salvo acima.');
      document.getElementById('btnSync').style.display = '';
      setSyncDot('connected');
    }
  }
}

function clearGistConfig() {
  if (!confirm('Limpar configuração de nuvem? (dados locais mantidos)')) return;
  gistCfg = { token: '', gistId: '', autoMs: 0 };
  saveLocalCfg();
  clearInterval(autoSyncTimer);
  setSyncDot('');
  document.getElementById('syncLabel').textContent = 'Configurar Nuvem';
  document.getElementById('btnSync').style.display = 'none';
  closeModal('gistModal');
  toast('Config de nuvem removida.', 'info');
}

function setupAutoSync() {
  clearInterval(autoSyncTimer);
  if (gistCfg.autoMs > 0) {
    autoSyncTimer = setInterval(() => syncToGist(false), gistCfg.autoMs);
  }
}

function toggleTokenVis() {
  const inp = document.getElementById('f_gtoken');
  inp.type = inp.type === 'password' ? 'text' : 'password';
}

// ── TOAST ─────────────────────────────────────────────────────────
let toastTimer;
function toast(msg, type='info') {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = `toast t-${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2,6); }

// ── STATUS HELPERS ────────────────────────────────────────────────
const STATUS_KEY = {
  'Quero Fazer':'quero','Planejando':'planejando','Em Progresso':'progresso',
  'Completa':'completa','Abandonada':'abandonada'
};
const ISTATUS_KEY = {
  'Não Adquirido':'nao','Procurando':'procurando','Comprado':'comprado','Equipado':'equipado'
};

function statusClass(s)  { return 's-'  + (STATUS_KEY[s]  || 'quero'); }
function accentClass(s)  { return 'ac-' + (STATUS_KEY[s]  || 'default'); }
function progClass(s)    { return 'p-'  + (STATUS_KEY[s]  || 'default'); }
function istatusClass(s) { return 'is-' + (ISTATUS_KEY[s] || 'nao'); }

function statusEmoji(s) {
  return {
    'Quero Fazer':'⭐','Planejando':'🔧','Em Progresso':'⚙','Completa':'✅','Abandonada':'❌'
  }[s] || '•';
}

// ── STATS ─────────────────────────────────────────────────────────
function renderStats() {
  const total   = builds.length;
  const done    = builds.filter(b => b.status === 'Completa').length;
  const wip     = builds.filter(b => b.status === 'Em Progresso').length;
  const totalC  = builds.reduce((a,b) => a + (parseFloat(b.chaos)||0), 0);
  const totalIt = items.length;
  document.getElementById('statsBar').innerHTML = `
    <div class="stat-card s-total"><div class="stat-label">Total Builds</div><div class="stat-value">${total}</div></div>
    <div class="stat-card s-done"><div class="stat-label">Completas</div><div class="stat-value">${done}</div></div>
    <div class="stat-card s-wip"><div class="stat-label">Em Progresso</div><div class="stat-value">${wip}</div></div>
    <div class="stat-card s-cost"><div class="stat-label">Custo Total</div><div class="stat-value">${totalC.toLocaleString('pt-BR')} C</div></div>
    <div class="stat-card s-items"><div class="stat-label">Total Itens</div><div class="stat-value">${totalIt}</div></div>
  `;
}

// ── BUILDS ────────────────────────────────────────────────────────
function renderBuilds() {
  const q    = (document.getElementById('searchBuilds').value||'').toLowerCase();
  const fSt  = document.getElementById('filterStatus').value;
  const fCl  = document.getElementById('filterClass').value;
  const grid = document.getElementById('buildsGrid');

  let filtered = builds.filter(b => {
    const matchQ  = !q || b.name.toLowerCase().includes(q) || (b.notes||'').toLowerCase().includes(q) || (b.ascendancy||'').toLowerCase().includes(q);
    const matchSt = !fSt || b.status === fSt;
    const matchCl = !fCl || b.class === fCl;
    return matchQ && matchSt && matchCl;
  });

  if (!filtered.length) {
    grid.innerHTML = `<div class="empty-state" style="grid-column:1/-1">
      <div class="icon">⚔</div>
      <h3>Nenhuma build encontrada</h3>
      <p>Crie sua primeira build ou ajuste os filtros.</p>
    </div>`;
    return;
  }

  const buildItems = bid => items.filter(i => i.buildId === bid);

  grid.innerHTML = filtered.map(b => {
    const prog = Math.min(100, Math.max(0, parseInt(b.progress)||0));
    const bItems = buildItems(b.id);
    const equipped = bItems.filter(i => i.status === 'Equipado').length;
    const totalBItems = bItems.length;
    // Auto-calc progress from items if prog not set manually
    const displayProg = totalBItems > 0 ? Math.round((equipped/totalBItems)*100) : prog;

    const itemsHtml = bItems.slice(0,10).map(it => {
      const imgUrl = normalizeImgUrl(it.imgUrl || '');
      if (imgUrl) {
        return `<div class="tooltip-wrap">
          <div class="item-thumb" onclick="openLightbox('${esc(imgUrl)}');event.stopPropagation()">
            <img src="${esc(imgUrl)}" alt="${esc(it.name)}" referrerpolicy="no-referrer" loading="lazy" onerror="this.parentElement.innerHTML='<span style=&quot;font-size:18px;opacity:.3&quot;>?</span>';this.parentElement.style.display='flex';this.parentElement.style.alignItems='center';this.parentElement.style.justifyContent='center'">
          </div>
          <div class="tooltip-box">${esc(it.name)} — ${esc(it.slot||'')}</div>
        </div>`;
      }
      return `<div class="tooltip-wrap">
        <div class="item-thumb-empty">🗡</div>
        <div class="tooltip-box">${esc(it.name)} — ${esc(it.slot||'')}</div>
      </div>`;
    }).join('');

    return `<div class="build-card" onclick="openBuildDetail('${b.id}')">
      <div class="build-card-accent ${accentClass(b.status)}"></div>
      <div class="build-card-body">
        <div class="build-card-top">
          <div>
            <div class="build-name">${esc(b.name)}</div>
            <div class="build-class">${[b.class, b.ascendancy].filter(Boolean).join(' · ') || '—'}</div>
          </div>
          <span class="status-badge ${statusClass(b.status)}">${statusEmoji(b.status)} ${esc(b.status)}</span>
        </div>
        <div class="progress-wrap">
          <div class="progress-label">
            <span>Progresso</span>
            <span>${displayProg}%${totalBItems>0?' ('+equipped+'/'+totalBItems+' itens)':''}</span>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${progClass(b.status)}" style="width:${displayProg}%"></div>
          </div>
        </div>
        <div class="cost-row">
          ${b.chaos  ? `<div class="cost-pill"><span class="icon">🟡</span><span class="cost-val cost-chaos">${parseFloat(b.chaos).toLocaleString('pt-BR')} C</span></div>` : ''}
          ${b.divine ? `<div class="cost-pill"><span class="icon">💎</span><span class="cost-val cost-div">${parseFloat(b.divine).toLocaleString('pt-BR')} Div</span></div>` : ''}
        </div>
        ${bItems.length ? `<div class="items-preview">${itemsHtml}</div>` : ''}
        <div class="build-meta ${b.notes?'':'empty'}">${esc(b.notes||'')}</div>
      </div>
      <div class="card-actions" onclick="event.stopPropagation()">
        ${b.guideLink ? `<a href="${esc(b.guideLink)}" target="_blank" class="btn btn-ghost btn-sm">🔗 Guia</a>` : ''}
        <button class="btn btn-ghost btn-sm" onclick="openBuildModal('${b.id}')">✏ Editar</button>
        <button class="btn btn-ghost btn-sm" onclick="openItemModal(null,'${b.id}')">+ Item</button>
        <button class="btn btn-ghost btn-sm" onclick="openPobModal('${b.id}')" title="Importar itens do Path of Building">📋 PoB</button>
        <button class="btn btn-danger btn-sm" onclick="deleteBuild('${b.id}')">🗑</button>
      </div>
    </div>`;
  }).join('');
}

// ── ITEMS TABLE ───────────────────────────────────────────────────
function renderItems() {
  const q    = (document.getElementById('searchItems').value||'').toLowerCase();
  const fBld = document.getElementById('filterItemBuild').value;
  const fSt  = document.getElementById('filterItemStatus').value;
  const tbody = document.getElementById('itemsBody');

  let filtered = items.filter(it => {
    const b = builds.find(b => b.id === it.buildId);
    const bname = b ? b.name : '';
    const matchQ   = !q || it.name.toLowerCase().includes(q) || bname.toLowerCase().includes(q) || (it.slot||'').toLowerCase().includes(q);
    const matchBld = !fBld || it.buildId === fBld;
    const matchSt  = !fSt || it.status === fSt;
    return matchQ && matchBld && matchSt;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" style="text-align:center;padding:60px;color:var(--text3);font-style:italic">
      ${items.length ? 'Nenhum item encontrado com esses filtros.' : 'Nenhum item cadastrado. Adicione itens às suas builds!'}
    </td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(it => {
    const b = builds.find(b => b.id === it.buildId);
    const imgUrl = normalizeImgUrl(it.imgUrl || '');
    const imgHtml = imgUrl
      ? `<img src="${esc(imgUrl)}" class="item-row-img" alt="${esc(it.name)}" onclick="openLightbox('${esc(imgUrl)}')" style="cursor:zoom-in" referrerpolicy="no-referrer" loading="lazy" onerror="this.outerHTML='<div class=&quot;item-row-img-empty&quot;>?</div>'">`
      : `<div class="item-row-img-empty">🗡</div>`;

    const costs = [
      it.chaos  ? `🟡 ${parseFloat(it.chaos).toLocaleString('pt-BR')} C` : '',
      it.divine ? `💎 ${parseFloat(it.divine).toLocaleString('pt-BR')} Div` : '',
    ].filter(Boolean).join('<br>') || '—';
    let tradeUrl = it.buyLink;
    if (!tradeUrl) {
      const qobj = { query: { status: { option: 'online' } } };
      const r = (it.rarity || '').toUpperCase();
      if (r === 'UNIQUE') {
        qobj.query.name = it.name;
      } else {
        const bt = it.baseType || '';
        if (bt) qobj.query.type = bt;
        else qobj.query.name = it.name;
      }
      tradeUrl = `https://www.pathofexile.com/trade/search/Standard?q=${encodeURIComponent(JSON.stringify(qobj))}`;
    }
    const canPrice = !!parsePoeTradeSearchUrl(it.buyLink || '');
    const linksHtml = `<a href="${tradeUrl}" target="_blank" class="item-link" title="Buscar no Trade">🛒 Trade</a>` +
      ` <button class="btn btn-ghost btn-sm" onclick="fetchPriceForItem('${it.id}');event.stopPropagation()" title="${canPrice ? 'Puxar preço do Trade' : 'Para puxar preço, salve um link do tipo /trade/search/LIGA/ID no campo Link'}" style="${canPrice ? '' : 'opacity:.45;cursor:not-allowed'}">💰</button>`;

    const px = Array.isArray(it.prefixes) ? it.prefixes : [];
    const sx = Array.isArray(it.suffixes) ? it.suffixes : [];
    const modsHtml = (px.length || sx.length)
      ? `<div style="margin-top:6px;font-family:'JetBrains Mono',monospace;font-size:10px;line-height:1.45;color:var(--text3)">
          ${px.length ? `<div><span style="color:var(--gold)">P:</span> ${esc(px.join(' · '))}</div>` : ''}
          ${sx.length ? `<div><span style="color:var(--gold)">S:</span> ${esc(sx.join(' · '))}</div>` : ''}
        </div>`
      : '';
    return `<tr>
      <td class="item-img-cell">${imgHtml}</td>
      <td>
        <div class="item-name-cell">${esc(it.name)}</div>
        <div class="item-build-tag">${b ? esc(b.name) : '—'}${it.notes ? ' · ' + esc(it.notes) : ''}</div>
        ${modsHtml}
      </td>
      <td style="font-family:var(--mono,monospace);font-size:12px;color:var(--text3)">${esc(it.slot||'—')}</td>
      <td style="font-size:13px;line-height:1.6">${costs}</td>
      <td>${linksHtml}</td>
      <td><span class="status-badge ${istatusClass(it.status)}">${esc(it.status)}</span></td>
      <td>
        <div style="display:flex;gap:5px">
          <button class="btn btn-ghost btn-sm" onclick="openItemModal('${it.id}')">✏</button>
          <button class="btn btn-danger btn-sm" onclick="deleteItem('${it.id}')">🗑</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function updateItemBuildFilter() {
  const sel = document.getElementById('filterItemBuild');
  const cur = sel.value;
  sel.innerHTML = '<option value="">Todas as builds</option>' +
    builds.map(b => `<option value="${b.id}" ${b.id===cur?'selected':''}>${esc(b.name)}</option>`).join('');
}

// ── MODALS ────────────────────────────────────────────────────────
function openModal(id)  { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }
function closeOnOverlay(e, id) { if (e.target === e.currentTarget) closeModal(id); }

function openBuildModal(id=null) {
  editBuildId = id;
  const b = id ? builds.find(x => x.id === id) : null;
  document.getElementById('buildModalTitle').textContent = b ? 'Editar Build' : 'Nova Build';
  document.getElementById('f_bname').value    = b?.name||'';
  document.getElementById('f_bclass').value   = b?.class||'';
  document.getElementById('f_basc').value     = b?.ascendancy||'';
  document.getElementById('f_bchaos').value   = b?.chaos||'';
  document.getElementById('f_bdiv').value     = b?.divine||'';
  document.getElementById('f_blink').value    = b?.guideLink||'';
  document.getElementById('f_bstatus').value  = b?.status||'Quero Fazer';
  document.getElementById('f_bprog').value    = b?.progress||'';
  document.getElementById('f_bnotes').value   = b?.notes||'';
  openModal('buildModal');
  setTimeout(() => document.getElementById('f_bname').focus(), 200);
}

function saveBuild() {
  const name = document.getElementById('f_bname').value.trim();
  if (!name) { alert('Nome da build é obrigatório!'); return; }
  const data = {
    name,
    class:      document.getElementById('f_bclass').value,
    ascendancy: document.getElementById('f_basc').value,
    chaos:      document.getElementById('f_bchaos').value,
    divine:     document.getElementById('f_bdiv').value,
    guideLink:  document.getElementById('f_blink').value.trim(),
    status:     document.getElementById('f_bstatus').value,
    progress:   document.getElementById('f_bprog').value,
    notes:      document.getElementById('f_bnotes').value.trim(),
    updatedAt:  Date.now(),
  };
  if (editBuildId) {
    const i = builds.findIndex(b => b.id === editBuildId);
    if (i !== -1) builds[i] = { ...builds[i], ...data };
  } else {
    builds.push({ id: uid(), createdAt: Date.now(), ...data });
  }
  save(); closeModal('buildModal'); renderAll();
}

function deleteBuild(id) {
  if (!confirm('Deletar essa build e todos os seus itens?')) return;
  builds = builds.filter(b => b.id !== id);
  items  = items.filter(i => i.buildId !== id);
  save(); renderAll();
}

function openBuildDetail(id) {
  // open edit modal on click (could be expanded to a detail view)
  openBuildModal(id);
}

function openItemModal(id=null, preselectedBuild=null) {
  editItemId = id;
  const it = id ? items.find(x => x.id === id) : null;
  document.getElementById('itemModalTitle').textContent = it ? 'Editar Item' : 'Novo Item';

  // populate build select
  const sel = document.getElementById('f_ibuild');
  sel.innerHTML = '<option value="">Selecionar build...</option>' +
    builds.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');

  document.getElementById('f_iname').value    = it?.name||'';
  sel.value                                    = it?.buildId || preselectedBuild || '';
  document.getElementById('f_islot').value    = it?.slot||'';
  document.getElementById('f_ichaos').value   = it?.chaos||'';
  document.getElementById('f_idiv').value     = it?.divine||'';
  document.getElementById('f_ilink').value    = it?.buyLink||'';
  document.getElementById('f_iimg').value     = it?.imgUrl||'';
  document.getElementById('f_istatus').value  = it?.status||'Não Adquirido';
  document.getElementById('f_inotes').value   = it?.notes||'';

  const prev = document.getElementById('imgPreview');
  const nurl = normalizeImgUrl(it?.imgUrl || '');
  if (nurl) { prev.src = nurl; prev.classList.add('show'); }
  else { prev.src=''; prev.classList.remove('show'); }

  // Reset wiki search
  document.getElementById('wikiSearch').value = '';
  document.getElementById('wikiResults').style.display = 'none';
  document.getElementById('wikiLoading').style.display = 'none';
  document.getElementById('wikiError').style.display = 'none';
  openModal('itemModal');
  setTimeout(() => document.getElementById('f_iname').focus(), 200);
}

function saveItem() {
  const name = document.getElementById('f_iname').value.trim();
  const bid  = document.getElementById('f_ibuild').value;
  if (!name) { alert('Nome do item é obrigatório!'); return; }
  if (!bid)  { alert('Selecione a build!'); return; }
  const data = {
    name,
    buildId: bid,
    slot:    document.getElementById('f_islot').value,
    chaos:   document.getElementById('f_ichaos').value,
    divine:  document.getElementById('f_idiv').value,
    buyLink: document.getElementById('f_ilink').value.trim(),
    imgUrl:  normalizeImgUrl(document.getElementById('f_iimg').value.trim()),
    status:  document.getElementById('f_istatus').value,
    notes:   document.getElementById('f_inotes').value.trim(),
    updatedAt: Date.now(),
  };
  if (editItemId) {
    const i = items.findIndex(x => x.id === editItemId);
    if (i !== -1) items[i] = { ...items[i], ...data };
  } else {
    items.push({ id: uid(), createdAt: Date.now(), ...data });
  }
  save(); closeModal('itemModal'); renderAll();
}

function deleteItem(id) {
  if (!confirm('Deletar este item?')) return;
  items = items.filter(i => i.id !== id);
  save(); renderAll();
}

// ── IMAGE PREVIEW ─────────────────────────────────────────────────
function previewImg(input, previewId) {
  const prev = document.getElementById(previewId);
  const url  = normalizeImgUrl(input.value.trim());
  if (url) { prev.src = url; prev.classList.add('show'); }
  else      { prev.src = ''; prev.classList.remove('show'); }
}

// ── LIGHTBOX ──────────────────────────────────────────────────────
function openLightbox(url) {
  document.getElementById('lightboxImg').src = url;
  document.getElementById('lightbox').classList.add('open');
}
function closeLightbox() { document.getElementById('lightbox').classList.remove('open'); }

// ── TABS ──────────────────────────────────────────────────────────
function switchTab(name, el) {
  document.getElementById('tab-builds').style.display = name==='builds' ? '' : 'none';
  document.getElementById('tab-items').style.display  = name==='items'  ? '' : 'none';
  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  el.classList.add('active');
  if (name === 'items') renderItems();
}

// ── POE WIKI SEARCH ───────────────────────────────────────────────
// Slot mapping from PoE Wiki item_class to our slot names
const WIKI_CLASS_TO_SLOT = {
  'Helmets': 'Capacete', 'Body Armours': 'Peitoral', 'Gloves': 'Luvas', 'Boots': 'Botas',
  'Belts': 'Cinto', 'Amulets': 'Amuleto', 'Rings': 'Anel Esquerdo',
  'One Hand Swords': 'Arma Esquerda', 'Two Hand Swords': 'Arma Esquerda',
  'One Hand Axes': 'Arma Esquerda', 'Two Hand Axes': 'Arma Esquerda',
  'One Hand Maces': 'Arma Esquerda', 'Two Hand Maces': 'Arma Esquerda',
  'Staves': 'Arma Esquerda', 'Bows': 'Arma Esquerda', 'Claws': 'Arma Esquerda',
  'Daggers': 'Arma Esquerda', 'Rune Daggers': 'Arma Esquerda',
  'Sceptres': 'Arma Esquerda', 'Wands': 'Arma Esquerda',
  'Shields': 'Arma Direita', 'Quivers': 'Arma Direita',
  'Flasks': 'Frasco 1', 'Jewels': 'Joia', 'Active Skill Gems': 'Gema', 'Support Skill Gems': 'Gema',
};

let wikiResultsData = [];

// Escape value for SQL equality / LIKE inside poewiki Cargo queries.
function sqlEscEq(s) { return String(s).replace(/'/g, "''"); }
function sqlEscLike(s) { return String(s).replace(/'/g, "''").replace(/%/g, '\\%').replace(/_/g, '\\_'); }

function md5pure(inputStr) {
  // Based on public domain MD5 implementation
  function safeAdd(x, y) {
    const lsw = (x & 0xFFFF) + (y & 0xFFFF);
    const msw = (x >> 16) + (y >> 16) + (lsw >> 16);
    return (msw << 16) | (lsw & 0xFFFF);
  }
  function bitRotateLeft(num, cnt) { return (num << cnt) | (num >>> (32 - cnt)); }
  function md5cmn(q, a, b, x, s, t) { return safeAdd(bitRotateLeft(safeAdd(safeAdd(a, q), safeAdd(x, t)), s), b); }
  function md5ff(a,b,c,d,x,s,t){ return md5cmn((b&c)|((~b)&d),a,b,x,s,t); }
  function md5gg(a,b,c,d,x,s,t){ return md5cmn((b&d)|(c&(~d)),a,b,x,s,t); }
  function md5hh(a,b,c,d,x,s,t){ return md5cmn(b^c^d,a,b,x,s,t); }
  function md5ii(a,b,c,d,x,s,t){ return md5cmn(c^(b|(~d)),a,b,x,s,t); }

  const str8 = unescape(encodeURIComponent(inputStr));
  const x = [];
  for (let i = 0; i < str8.length; i++) {
    x[i >> 2] |= str8.charCodeAt(i) << ((i % 4) * 8);
  }
  x[str8.length >> 2] |= 0x80 << ((str8.length % 4) * 8);
  x[(((str8.length + 8) >> 6) << 4) + 14] = str8.length * 8;
  let [a, b, c, d] = [1732584193, -271733879, -1732584194, 271733878];
  for (let i = 0; i < x.length; i += 16) {
    const [oa,ob,oc,od] = [a,b,c,d];
    a=md5ff(a,b,c,d,x[i],7,-680876936);d=md5ff(d,a,b,c,x[i+1],12,-389564586);c=md5ff(c,d,a,b,x[i+2],17,606105819);b=md5ff(b,c,d,a,x[i+3],22,-1044525330);
    a=md5ff(a,b,c,d,x[i+4],7,-176418897);d=md5ff(d,a,b,c,x[i+5],12,1200080426);c=md5ff(c,d,a,b,x[i+6],17,-1473231341);b=md5ff(b,c,d,a,x[i+7],22,-45705983);
    a=md5ff(a,b,c,d,x[i+8],7,1770035416);d=md5ff(d,a,b,c,x[i+9],12,-1958414417);c=md5ff(c,d,a,b,x[i+10],17,-42063);b=md5ff(b,c,d,a,x[i+11],22,-1990404162);
    a=md5ff(a,b,c,d,x[i+12],7,1804603682);d=md5ff(d,a,b,c,x[i+13],12,-40341101);c=md5ff(c,d,a,b,x[i+14],17,-1502002290);b=md5ff(b,c,d,a,x[i+15],22,1236535329);
    a=md5gg(a,b,c,d,x[i+1],5,-165796510);d=md5gg(d,a,b,c,x[i+6],9,-1069501632);c=md5gg(c,d,a,b,x[i+11],14,643717713);b=md5gg(b,c,d,a,x[i],20,-373897302);
    a=md5gg(a,b,c,d,x[i+5],5,-701558691);d=md5gg(d,a,b,c,x[i+10],9,38016083);c=md5gg(c,d,a,b,x[i+15],14,-660478335);b=md5gg(b,c,d,a,x[i+4],20,-405537848);
    a=md5gg(a,b,c,d,x[i+9],5,568446438);d=md5gg(d,a,b,c,x[i+14],9,-1019803690);c=md5gg(c,d,a,b,x[i+3],14,-187363961);b=md5gg(b,c,d,a,x[i+8],20,1163531501);
    a=md5gg(a,b,c,d,x[i+13],5,-1444681467);d=md5gg(d,a,b,c,x[i+2],9,-51403784);c=md5gg(c,d,a,b,x[i+7],14,1735328473);b=md5gg(b,c,d,a,x[i+12],20,-1926607734);
    a=md5hh(a,b,c,d,x[i+5],4,-378558);d=md5hh(d,a,b,c,x[i+8],11,-2022574463);c=md5hh(c,d,a,b,x[i+11],16,1839030562);b=md5hh(b,c,d,a,x[i+14],23,-35309556);
    a=md5hh(a,b,c,d,x[i+1],4,-1530992060);d=md5hh(d,a,b,c,x[i+4],11,1272893353);c=md5hh(c,d,a,b,x[i+7],16,-155497632);b=md5hh(b,c,d,a,x[i+10],23,-1094730640);
    a=md5hh(a,b,c,d,x[i+13],4,681279174);d=md5hh(d,a,b,c,x[i],11,-358537222);c=md5hh(c,d,a,b,x[i+3],16,-722521979);b=md5hh(b,c,d,a,x[i+6],23,76029189);
    a=md5hh(a,b,c,d,x[i+9],4,-640364487);d=md5hh(d,a,b,c,x[i+12],11,-421815835);c=md5hh(c,d,a,b,x[i+15],16,530742520);b=md5hh(b,c,d,a,x[i+2],23,-995338651);
    a=md5ii(a,b,c,d,x[i],6,-198630844);d=md5ii(d,a,b,c,x[i+7],10,1126891415);c=md5ii(c,d,a,b,x[i+14],15,-1416354905);b=md5ii(b,c,d,a,x[i+5],21,-57434055);
    a=md5ii(a,b,c,d,x[i+12],6,1700485571);d=md5ii(d,a,b,c,x[i+3],10,-1894986606);c=md5ii(c,d,a,b,x[i+10],15,-1051523);b=md5ii(b,c,d,a,x[i+1],21,-2054922799);
    a=md5ii(a,b,c,d,x[i+8],6,1873313359);d=md5ii(d,a,b,c,x[i+15],10,-30611744);c=md5ii(c,d,a,b,x[i+6],15,-1560198380);b=md5ii(b,c,d,a,x[i+13],21,1309151649);
    a=md5ii(a,b,c,d,x[i+4],6,-145523070);d=md5ii(d,a,b,c,x[i+11],10,-1120210379);c=md5ii(c,d,a,b,x[i+2],15,718787259);b=md5ii(b,c,d,a,x[i+9],21,-343485551);
    a=safeAdd(a,oa);b=safeAdd(b,ob);c=safeAdd(c,oc);d=safeAdd(d,od);
  }
  return [a,b,c,d].map(n => {
    let s = '';
    for (let j = 0; j < 4; j++) s += ('0' + ((n >> (j*8)) & 0xFF).toString(16)).slice(-2);
    return s;
  }).join('');
}

// Fetch wrapper that falls back to a CORS proxy when running from file://
async function wikiFetch(url) {
  const isFile = location.protocol === 'file:';
  if (isFile) {
    return fetch('https://corsproxy.io/?' + encodeURIComponent(url));
  }
  try {
    const r = await fetch(url);
    if (r.ok) return r;
    throw new Error('status ' + r.status);
  } catch(e) {
    return fetch('https://corsproxy.io/?' + encodeURIComponent(url));
  }
}

async function resolveWikiImageUrl(iconName) {
  if (!iconName) return '';
  let normalized = iconName.trim().replace(/ /g, '_');
  if (!normalized.match(/\.png$/i)) normalized += '.png';
  const hash = md5pure(normalized);
  const a = hash[0];
  const ab = hash[0] + hash[1];
  return `https://www.poewiki.net/images/${a}/${ab}/${encodeURIComponent(normalized)}`;
}

async function fetchJsonWithFallbacks(url, options) {
  let isPoeTradeApi = false;
  try {
    const u = new URL(String(url));
    isPoeTradeApi = /(^|\.)pathofexile\.com$/i.test(u.hostname);
  } catch {}

  // PoE Trade API blocks browsers via CORS. Use proxies first (or only), even on localhost.
  const attempts = isPoeTradeApi
    ? [
        { name: 'corsproxy', make: u => `https://corsproxy.io/?${encodeURIComponent(u)}` },
        { name: 'allorigins', make: u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
      ]
    : [
        { name: 'direto', make: u => u },
        { name: 'allorigins', make: u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
        { name: 'corsproxy', make: u => `https://corsproxy.io/?${encodeURIComponent(u)}` },
      ];
  let lastErr = null;
  for (const a of attempts) {
    try {
      const resp = await fetch(a.make(url), {
        ...(options || {}),
        headers: {
          Accept: 'application/json',
          ...((options && options.headers) ? options.headers : {}),
        },
      });
      if (!resp.ok) {
        let extra = '';
        try {
          const txt = await resp.text();
          extra = txt ? ` — ${txt.slice(0, 160).replace(/\s+/g, ' ').trim()}` : '';
        } catch {}
        throw new Error(`${a.name} retornou ${resp.status}${extra}`);
      }

      const ct = (resp.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        const txt = await resp.text();
        throw new Error(`${a.name} retornou conteúdo não-JSON (${ct || 'sem content-type'}) — ${String(txt).slice(0, 160).replace(/\s+/g, ' ').trim()}`);
      }
      return await resp.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('Falha ao buscar JSON');
}

function parsePoeTradeSearchUrl(u) {
  try {
    const url = new URL(String(u));
    if (!/^(www\.)?pathofexile\.com$/i.test(url.hostname)) return null;
    const m = url.pathname.match(/^\/trade\/search\/([^/]+)\/([^/]+)$/);
    if (!m) return null;
    return { league: m[1], id: m[2] };
  } catch {
    return null;
  }
}

async function poeTradeEstimateFromSearchUrl(tradeUrl) {
  const parsed = parsePoeTradeSearchUrl(tradeUrl);
  if (!parsed) throw new Error('Link do Trade inválido (use /trade/search/LIGA/ID)');
  const { league, id } = parsed;

  const searchApiUrl = `https://www.pathofexile.com/api/trade/search/${encodeURIComponent(league)}/${encodeURIComponent(id)}`;
  const searchData = await fetchJsonWithFallbacks(searchApiUrl);
  const ids = Array.isArray(searchData?.result) ? searchData.result.slice(0, 10) : [];
  if (!ids.length) throw new Error('Trade retornou 0 resultados para esse link.');

  const fetchApiUrl = `https://www.pathofexile.com/api/trade/fetch/${ids.map(encodeURIComponent).join(',')}?query=${encodeURIComponent(id)}`;
  const fetchData = await fetchJsonWithFallbacks(fetchApiUrl);
  const results = Array.isArray(fetchData?.result) ? fetchData.result : [];
  if (!results.length) throw new Error('Não foi possível obter detalhes dos resultados do Trade.');

  let bestChaos = null;
  let bestDiv = null;
  let bestRaw = null;
  for (const r of results) {
    const price = r?.listing?.price;
    const amount = price?.amount;
    const currency = String(price?.currency || '').toLowerCase();
    if (typeof amount !== 'number' || !isFinite(amount) || amount <= 0) continue;
    if (currency === 'chaos') {
      if (bestChaos === null || amount < bestChaos) bestChaos = amount;
    } else if (currency === 'divine') {
      if (bestDiv === null || amount < bestDiv) bestDiv = amount;
    } else {
      if (!bestRaw) bestRaw = { amount, currency };
    }
  }

  if (bestChaos === null && bestDiv === null) {
    if (bestRaw) throw new Error(`Preço encontrado, mas em moeda não suportada: ${bestRaw.amount} ${bestRaw.currency}`);
    throw new Error('Nenhum preço encontrado nos primeiros resultados.');
  }

  return {
    chaos: bestChaos !== null ? String(bestChaos) : '',
    divine: bestDiv !== null ? String(bestDiv) : '',
  };
}

async function fetchPriceForItem(itemId) {
  const it = items.find(x => x.id === itemId);
  if (!it) return;
  if (!it.buyLink) { toast('Esse item não tem link do Trade salvo.', 'err'); return; }
  try {
    toast('⏳ Buscando preço no Trade...', 'ok');
    const est = await poeTradeEstimateFromSearchUrl(it.buyLink);

    const idx = items.findIndex(x => x.id === itemId);
    if (idx !== -1) {
      items[idx].chaos = est.chaos || items[idx].chaos || '';
      items[idx].divine = est.divine || items[idx].divine || '';
      items[idx].updatedAt = Date.now();
      save();
      renderAll();
      toast('✓ Preço atualizado!', 'ok');
    }
  } catch (e) {
    const msg = (e?.message || 'Erro ao buscar preço.');
    const hint = msg.includes(' 403')
      ? ' (PoE bloqueou a requisição. Às vezes só funciona abrindo via servidor local e/ou tentando mais tarde.)'
      : msg.includes(' 429')
        ? ' (Rate limit do Trade. Aguarde alguns segundos e tente novamente.)'
        : msg.includes('CORS')
          ? ' (Erro de CORS. Tente novamente mais tarde ou use um servidor local.)'
          : msg.includes('proxy')
            ? ' (Erro no proxy. Tente novamente mais tarde ou use um servidor local.)'
            : '';
    toast('✗ ' + msg + hint, 'err');
  }
}

async function searchWiki() {
  const q = document.getElementById('wikiSearch').value.trim();
  if (!q || q.length < 2) return;
  const resDiv  = document.getElementById('wikiResults');
  const loadDiv = document.getElementById('wikiLoading');
  const errDiv  = document.getElementById('wikiError');
  resDiv.style.display = 'none';
  errDiv.style.display = 'none';
  loadDiv.style.display = 'block';
  document.getElementById('wikiSearchBtn').disabled = true;
  try {
    // Build params using URLSearchParams so special chars (apostrophes, %) are
    // properly URL-encoded. Inside the SQL value, apostrophes must be doubled.
    const likeTerm = `%${sqlEscLike(q)}%`;
    const where = `name LIKE '${likeTerm}'`;
    const params = new URLSearchParams({
      action: 'cargoquery',
      tables: 'items',
      fields: 'items.name=name,items.class=class,items.rarity=rarity,items.inventory_icon=inventory_icon',
      where,
      group_by: 'name',
      limit: '12',
      format: 'json',
      origin: '*',
    });
    const r = await wikiFetch(`https://www.poewiki.net/w/api.php?${params}`);
    if (!r.ok) throw new Error(`Wiki retornou ${r.status}`);
    const data = await r.json();
    if (data.error) throw new Error(data.error.info || JSON.stringify(data.error));
    const results = data?.cargoquery?.map(x => x.title) || [];
    if (!results.length) {
      errDiv.textContent = 'Nenhum item encontrado. Tente outro nome.';
      errDiv.style.display = 'block';
    } else {
      const imgUrls = await Promise.all(results.map(it => resolveWikiImageUrl(it.inventory_icon)));
      wikiResultsData = results.map((it, i) => ({ ...it, _resolvedImg: imgUrls[i] }));
      resDiv.innerHTML = wikiResultsData.map((it, i) => {
        const imgUrl = it._resolvedImg || '';
        const slot = WIKI_CLASS_TO_SLOT[it['class']] || '';
        const rar = (it.rarity || '').trim();
        return `<div class="wiki-result" onclick="fillFromWiki(${i})">
          ${imgUrl
            ? `<img class="wiki-result-img" src="${esc(imgUrl)}" alt="${esc(it.name)}" onerror="this.style.display='none'">`
            : '<div class="wiki-result-img-empty">⚔</div>'}
          <div>
            <div class="wiki-result-name">${esc(it.name)}</div>
            <div class="wiki-result-sub">${esc(it['class'] || '')}${slot ? ' · ' + slot : ''}${rar ? ' · ' + esc(rar) : ''}</div>
          </div>
        </div>`;
      }).join('');
      resDiv.style.display = 'flex';
    }
  } catch(e) {
    errDiv.textContent = 'Erro ao buscar: ' + e.message;
    errDiv.style.display = 'block';
  }
  loadDiv.style.display = 'none';
  document.getElementById('wikiSearchBtn').disabled = false;
}

function fillFromWiki(idx) {
  const item = wikiResultsData[idx];
  if (!item) return;
  document.getElementById('f_iname').value = item.name;
  const slot = WIKI_CLASS_TO_SLOT[item['class']] || '';
  if (slot) document.getElementById('f_islot').value = slot;
  const imgUrl = item._resolvedImg || '';
  if (imgUrl) {
    document.getElementById('f_iimg').value = imgUrl;
    const prev = document.getElementById('imgPreview');
    prev.src = imgUrl;
    prev.classList.add('show');
    prev.style.display = 'block';
  }
  document.getElementById('wikiResults').style.display = 'none';
  document.getElementById('wikiSearch').value = '';
  toast('✓ Item preenchido da Wiki!', 'ok');
}

function clearWikiResults() {
  if (!document.getElementById('wikiSearch').value) {
    document.getElementById('wikiResults').style.display = 'none';
  }
}

// ── PATH OF BUILDING IMPORT ───────────────────────────────────────
// PoB codes are base64-encoded zlib-compressed XML
// We decode using DecompressionStream (native browser API, Chrome 80+, FF 113+)

const POB_SLOT_MAP = {
  'Weapon': 'Arma Esquerda', 'Weapon2': 'Arma Direita',
  'Helm': 'Capacete', 'Body Armour': 'Peitoral',
  'Gloves': 'Luvas', 'Boots': 'Botas',
  'Belt': 'Cinto', 'Amulet': 'Amuleto',
  'Ring': 'Anel Esquerdo', 'Ring2': 'Anel Direito',
  'Flask': 'Frasco 1', 'Flask2': 'Frasco 2', 'Flask3': 'Frasco 3',
  'Flask4': 'Frasco 4', 'Flask5': 'Frasco 5',
};

let pobParsedItems = [];

function pobExtractExplicitMods(raw) {
  if (!raw) return [];
  const lines = String(raw)
    .split('\n')
    .map(l => l.trim())
    .filter(l => l !== '');

  const IGNORE_EXACT = new Set([
    'Corrupted', 'Mirrored', 'Split', 'Unmodifiable',
    'Synthesised Item', 'Fractured Item',
  ]);

  function isCandidateModLine(line) {
    if (!line) return false;
    if (IGNORE_EXACT.has(line)) return false;
    if (line.startsWith('Implicits:')) return false;
    // Property-like lines (Requirements:, Item Level:, Armour:, etc.)
    if (/^[A-Za-z ].*:\s*/.test(line)) return false;
    // Most mod lines contain numbers, +, %, or "to" ranges; keep permissive.
    return /[0-9+%]/.test(line) || /\bto\b/i.test(line);
  }

  // Split into sections by "--------"
  const sections = [];
  let cur = [];
  for (const line of lines) {
    if (line === '--------') {
      sections.push(cur);
      cur = [];
      continue;
    }
    cur.push(line);
  }
  sections.push(cur);

  // Heuristic 1: explicit mods are usually right after the implicits section.
  let implicitsSectionIdx = -1;
  for (let i = 0; i < sections.length; i++) {
    if (sections[i].some(l => l.startsWith('Implicits:'))) {
      implicitsSectionIdx = i;
      break;
    }
  }
  if (implicitsSectionIdx !== -1) {
    const explicit = [];
    for (let i = implicitsSectionIdx + 1; i < sections.length; i++) {
      const sec = sections[i];
      const cand = sec.filter(isCandidateModLine);
      if (cand.length) {
        explicit.push(...cand);
        // Usually all explicit mods are in the first section after implicits.
        break;
      }
    }
    if (explicit.length) return explicit;
  }

  // Heuristic 2 (fallback): pick the section with the most candidate mod lines.
  let best = [];
  for (const sec of sections) {
    const cand = sec.filter(isCandidateModLine);
    if (cand.length > best.length) best = cand;
  }
  return best;
}

function openPobModal(buildId=null) {
  const sel = document.getElementById('pob_build');
  sel.innerHTML = '<option value="">Selecionar build...</option>' +
    builds.map(b => `<option value="${b.id}">${esc(b.name)}</option>`).join('');
  if (buildId) sel.value = buildId;
  document.getElementById('pob_code').value = '';
  document.getElementById('pobPreview').style.display = 'none';
  document.getElementById('pobError').style.display = 'none';
  document.getElementById('pobImportBtn').style.display = 'none';
  pobParsedItems = [];
  openModal('pobModal');
}

async function decompressPobCode(rawCode) {
  // rawCode is URL-safe base64 → standard b64 → zlib bytes → XML
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Seu navegador não suporta DecompressionStream. Use uma versão recente do Chrome/Edge/Firefox para importar do PoB.');
  }
  const b64 = rawCode.replace(/-/g, '+').replace(/_/g, '/');
  // pad to multiple of 4
  const padded = b64 + '=='.slice(0, (4 - b64.length % 4) % 4);
  const binStr = atob(padded);
  const bytes = Uint8Array.from(binStr, ch => ch.charCodeAt(0));

  // Helper: decompress bytes with a given format
  async function decomp(data, fmt) {
    const ds = new DecompressionStream(fmt);
    const w = ds.writable.getWriter();
    const r = ds.readable.getReader();
    w.write(data); w.close();
    const chunks = [];
    while (true) { const { done, value } = await r.read(); if (done) break; chunks.push(value); }
    const total = chunks.reduce((a, b) => a + b.length, 0);
    const out = new Uint8Array(total); let off = 0;
    for (const ch of chunks) { out.set(ch, off); off += ch.length; }
    return new TextDecoder().decode(out);
  }

  // PoB uses zlib (2-byte header 0x78 0x??) before deflate stream
  if (bytes[0] === 0x78) {
    try { return await decomp(bytes.slice(2), 'deflate-raw'); } catch(e) {}
    try { return await decomp(bytes, 'deflate'); } catch(e) {}
  }
  // Try raw deflate directly
  try { return await decomp(bytes, 'deflate-raw'); } catch(e) {}
  try { return await decomp(bytes, 'deflate'); } catch(e) {}
  throw new Error('Não foi possível descomprimir o código. Verifique se é um export válido do PoB.');
}

async function parsePob() {
  let input = document.getElementById('pob_code').value.trim();
  const errDiv = document.getElementById('pobError');
  errDiv.style.display = 'none';
  document.getElementById('pobPreview').style.display = 'none';
  document.getElementById('pobImportBtn').style.display = 'none';
  pobParsedItems = [];

  if (!input) { showPobError('Cole o link do pobb.in ou o código do PoB primeiro.'); return; }

  // Show loading state on button
  const btn = document.querySelector('[onclick="parsePob()"]');
  const origTxt = btn.textContent;
  btn.textContent = '⏳ Carregando...';
  btn.disabled = true;

  try {
    let pobCode = input;

    // ── DETECT pobb.in URL and fetch raw code ──────────────────────
    const pobMatch = input.match(/pobb\.in\/([A-Za-z0-9_-]+)/);
    if (pobMatch) {
      const pobId = pobMatch[1];
      const rawUrl = `https://pobb.in/${pobId}/raw`;

      async function fetchTextWithFallbacks(url) {
        const attempts = [
          { name: 'direto', make: u => u },
          { name: 'allorigins', make: u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}` },
          { name: 'corsproxy', make: u => `https://corsproxy.io/?${encodeURIComponent(u)}` },
        ];
        let lastErr = null;
        for (const a of attempts) {
          try {
            const resp = await fetch(a.make(url));
            if (!resp.ok) throw new Error(`${a.name} retornou ${resp.status}`);
            const txt = (await resp.text()).trim();
            if (!txt) throw new Error(`${a.name} retornou vazio`);
            return txt;
          } catch(e) {
            lastErr = e;
          }
        }
        throw lastErr || new Error('Falha ao buscar conteúdo');
      }

      try {
        pobCode = await fetchTextWithFallbacks(rawUrl);
      } catch(fetchErr) {
        throw new Error(`Não foi possível buscar o código do pobb.in.
Erro: ${fetchErr.message}

Tente copiar o código diretamente no PoB (Import/Export → Build Sharing → Copy).`);
      }
    }

    // Strip whitespace/newlines from code (sometimes copied with line breaks)
    pobCode = pobCode.replace(/\s+/g, '');

    if (!pobCode) throw new Error('Código vazio após processamento.');

    // ── DECOMPRESS ────────────────────────────────────────────────
    const xml = await decompressPobCode(pobCode);

    if (!xml || (!xml.includes('<PathOfBuilding>') && !xml.includes('<Items>'))) {
      throw new Error('Código inválido — não parece ser um export do Path of Building.');
    }

    // Parse XML
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, 'text/xml');
    const itemsEl = doc.querySelector('Items');
    if (!itemsEl) throw new Error('Seção de itens não encontrada no PoB.');

    // Get equipped item IDs from slots
    const slotEls = itemsEl.querySelectorAll('Slot');
    const slotMap = {};
    slotEls.forEach(s => {
      const name = s.getAttribute('name');
      const itemId = s.getAttribute('itemId');
      if (name && itemId && itemId !== '0') slotMap[name] = itemId;
    });

    // Parse each Item element
    const itemEls = itemsEl.querySelectorAll('Item');
    const itemById = {};
    itemEls.forEach(el => {
      const id = el.getAttribute('id');
      itemById[id] = el.textContent.trim();
    });

    // Build result
    pobParsedItems = [];
    for (const [slotName, itemId] of Object.entries(slotMap)) {
      const raw = itemById[itemId];
      if (!raw) continue;
      const lines = raw.split('\n').map(l => l.trim()).filter(Boolean);

      // First non-Rarity line is item name
      let name = '';
      let rarity = '';
      for (const line of lines) {
        if (line.startsWith('Rarity:')) { rarity = line.replace('Rarity:','').trim(); continue; }
        if (!name && line && !line.startsWith('Implicits:') && !line.startsWith('Prefix') && !line.startsWith('Suffix')) {
          name = line; break;
        }
      }
      if (!name) continue;

      // Skip magic/white items (flasks are ok)
      if ((rarity === 'NORMAL' || rarity === 'MAGIC') && !slotName.startsWith('Flask')) continue;

      const ourSlot = POB_SLOT_MAP[slotName] || slotName;

      // Try to detect base type (2nd line after name for uniques)
      let baseLine = '';
      let foundName = false;
      for (const line of lines) {
        if (line.startsWith('Rarity:')) continue;
        if (!foundName) { foundName = true; continue; }
        if (!line.startsWith('Implicits:') && !line.startsWith('Prefix') && !line.startsWith('Suffix') && !line.match(/^[0-9]/)) {
          baseLine = line; break;
        }
      }

      const explicitMods = pobExtractExplicitMods(raw);
      let prefixes = [];
      let suffixes = [];
      if (rarity === 'MAGIC') {
        prefixes = explicitMods.slice(0, 1);
        suffixes = explicitMods.slice(1, 2);
      } else if (rarity === 'RARE') {
        prefixes = explicitMods.slice(0, 3);
        suffixes = explicitMods.slice(3, 6);
      }

      pobParsedItems.push({ name, slot: ourSlot, rarity, baseLine, raw, selected: true, explicitMods, prefixes, suffixes });
    }

    if (!pobParsedItems.length) throw new Error('Nenhum item equipado encontrado. Verifique se os itens estão equipados no PoB (active item set).');

    // Show preview
    const listEl = document.getElementById('pobItemList');
    listEl.innerHTML = pobParsedItems.map((it, i) => {
      return `<div class="pob-item-row">
        <input type="checkbox" class="pob-item-check" id="pob_chk_${i}" checked onchange="pobParsedItems[${i}].selected=this.checked">
        <div class="pob-item-slot">${esc(it.slot)}</div>
        <div>
          <div class="pob-item-name">${esc(it.name)}</div>
          ${it.baseLine && it.baseLine !== it.name ? `<div style="font-size:11px;color:var(--text3);font-family:'JetBrains Mono',monospace">${esc(it.baseLine)}</div>` : ''}
        </div>
        <span class="status-badge is-nao" style="margin-left:auto;flex-shrink:0">Não Adquirido</span>
      </div>`;
    }).join('');
    document.getElementById('pobPreview').style.display = 'block';
    document.getElementById('pobImportBtn').style.display = '';
    toast(`✓ ${pobParsedItems.length} itens encontrados no PoB!`, 'ok');

  } catch(e) {
    const errMsg = e.message.replace(/\n/g, '<br>');
    document.getElementById('pobError').innerHTML = '✗ ' + errMsg;
    document.getElementById('pobError').style.display = 'block';
  } finally {
    btn.textContent = origTxt;
    btn.disabled = false;
  }
}

function showPobError(msg) {
  const el = document.getElementById('pobError');
  el.textContent = '✗ ' + msg;
  el.style.display = 'block';
}

async function importPobItems() {
  const bid = document.getElementById('pob_build').value;
  if (!bid) { toast('Selecione a build!', 'err'); return; }
  const build = builds.find(b => b.id === bid);
  let count = 0;
  for (const it of pobParsedItems) {
    if (!it.selected) continue;

    items.push({
      id: uid(), buildId: bid, name: it.name, slot: it.slot,
      chaos: '', divine: '', buyLink: '', imgUrl: '',
      status: 'Não Adquirido', notes: it.baseLine && it.baseLine !== it.name ? it.baseLine : '',
      rarity: it.rarity || '',
      baseType: it.baseLine && it.baseLine !== it.name ? it.baseLine : '',
      explicitMods: Array.isArray(it.explicitMods) ? it.explicitMods : pobExtractExplicitMods(it.raw),
      prefixes: Array.isArray(it.prefixes) ? it.prefixes : [],
      suffixes: Array.isArray(it.suffixes) ? it.suffixes : [],
      createdAt: Date.now(), updatedAt: Date.now(),
    });
    count++;
    // Try to fetch wiki image async for each item
    fetchWikiImageForItem(items[items.length-1]);
  }

  save();
  renderAll();
  closeModal('pobModal');
  toast(`✓ ${count} itens importados para "${build?.name}"! Buscando imagens...`, 'ok');
}

async function fetchWikiImageForItem(itemObj) {
  try {
    // Use URLSearchParams so apostrophes in names are properly handled
    const params = new URLSearchParams({
      action: 'cargoquery',
      tables: 'items',
      fields: 'items.name=name,items.inventory_icon=inventory_icon',
      where: `name='${sqlEscEq(itemObj.name)}'`,
      limit: '1',
      format: 'json',
      origin: '*',
    });
    const r = await wikiFetch(`https://www.poewiki.net/w/api.php?${params}`);
    if (!r.ok) return;
    const data = await r.json();
    const found = data?.cargoquery?.[0]?.title;
    if (!found?.inventory_icon) return;
    // Resolve the real CDN URL via imageinfo (wiki uses MD5-based paths)
    const imgUrl = await resolveWikiImageUrl(found.inventory_icon);
    if (!imgUrl) return;
    const idx = items.findIndex(i => i.id === itemObj.id);
    if (idx !== -1) {
      items[idx].imgUrl = imgUrl;
      save();
      renderAll();
    }
  } catch(e) { /* silent fail */ }
}

// ── EXPORT / IMPORT ───────────────────────────────────────────────
function exportData() {
  const blob = new Blob([JSON.stringify({builds, items}, null, 2)], {type:'application/json'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'poe_builds_backup.json';
  a.click();
}
function importData(e) {
  const file = e.target.files[0]; if (!file) return;
  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const d = JSON.parse(ev.target.result);
      if (d.builds) builds = d.builds;
      if (d.items)  items  = d.items;
      save(); renderAll();
      toast('✓ Dados importados!', 'ok');
    } catch { toast('✗ Arquivo inválido.', 'err'); }
  };
  reader.readAsText(file);
  e.target.value = '';
}

// ── HELPERS ───────────────────────────────────────────────────────
function esc(s) {
  if (!s) return '';
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#039;');
}

function normalizeImgUrl(url) {
  if (!url) return '';
  let u = String(url).trim();
  if (!u) return '';

  // PoE Wiki: if user saved a direct /images/.../File:Something.png (often broken),
  // use Special:FilePath which resolves the real file URL via the wiki.
  // Example saved:
  //   https://www.poewiki.net/images/1/14/File%3ARumi's_Concoction_inventory_icon.png
  // Convert to:
  //   https://www.poewiki.net/wiki/Special:FilePath/Rumi%27s_Concoction_inventory_icon.png
  try {
    const parsed = new URL(u);
    const hostOk = /(^|\.)poewiki\.net$/i.test(parsed.hostname);
    const path = parsed.pathname || '';
    if (hostOk && path.includes('/File')) {
      const fname = decodeURIComponent(path.split('/').pop() || '')
        .replace(/^File:/i, '')
        .trim();
      if (fname) return `https://www.poewiki.net/wiki/Special:FilePath/${encodeURIComponent(fname)}`;
    }
  } catch { /* ignore */ }

  const m1 = u.match(/^https?:\/\/(?:m\.)?imgur\.com\/(?:gallery\/|a\/)?([A-Za-z0-9]+)(\.[a-zA-Z0-9]+)?(?:[?#].*)?$/);
  if (m1) {
    const id = m1[1];
    const ext = (m1[2] || '.jpg');
    return `https://i.imgur.com/${id}${ext}`;
  }
  const m2 = u.match(/^https?:\/\/i\.imgur\.com\/([A-Za-z0-9]+)(\.[a-zA-Z0-9]+)?(?:[?#].*)?$/);
  if (m2 && !m2[2]) return `https://i.imgur.com/${m2[1]}.jpg`;

  return u;
}

function renderAll() {
  renderStats();
  renderBuilds();
  updateItemBuildFilter();
  if (document.getElementById('tab-items').style.display !== 'none') renderItems();
}

// ── KEYBOARD ─────────────────────────────────────────────────────
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    closeModal('buildModal');
    closeModal('itemModal');
    closeModal('pobModal');
    closeModal('gistModal');
    closeLightbox();
  }
});

// ── DEMO DATA ─────────────────────────────────────────────────────
function loadDemo() {
  if (builds.length) return;
  const bid1 = uid();
  const bid2 = uid();
  builds = [
    { id: bid1, name: 'WoC Mine Assassin 3.28', class: 'Shadow', ascendancy: 'Assassin',
      chaos: '450', divine: '4.5', guideLink: 'https://pobb.in/o61clWzHnzhJ',
      status: 'Em Progresso', progress: '60',
      notes: 'Lv97 LL Crit, DPS 187M. Config: Frenzy+Power. Bandit: Kill All', createdAt: Date.now(), updatedAt: Date.now() },
    { id: bid2, name: 'RF Chieftain Budget', class: 'Marauder', ascendancy: 'Chieftain',
      chaos: '120', divine: '1', guideLink: '',
      status: 'Planejando', progress: '10',
      notes: 'Starter de liga, bom para Delirium', createdAt: Date.now(), updatedAt: Date.now() },
  ];
  items = [
    { id: uid(), buildId: bid1, name: "Trarthus Helmet", slot: 'Capacete', chaos:'80', divine:'0.8',
      buyLink:'https://pathofexile.com/trade', imgUrl:'', status:'Comprado', notes:'', createdAt:Date.now(), updatedAt:Date.now() },
    { id: uid(), buildId: bid1, name: "Kaom's Spirit Gloves", slot: 'Luvas', chaos:'120', divine:'1.2',
      buyLink:'https://pathofexile.com/trade', imgUrl:'', status:'Procurando', notes:'Min: t1 life', createdAt:Date.now(), updatedAt:Date.now() },
    { id: uid(), buildId: bid1, name: "Wave of Conviction Sceptre", slot: 'Arma Esquerda', chaos:'200', divine:'2',
      buyLink:'https://pathofexile.com/trade', imgUrl:'', status:'Equipado', notes:'', createdAt:Date.now(), updatedAt:Date.now() },
  ];
  save();
}

// ── INIT ──────────────────────────────────────────────────────────
loadLocalCfg();
load();
loadDemo();
renderAll();

// If gist configured, sync from cloud on startup
if (gistCfg.token && gistCfg.gistId) {
  setSyncDot('syncing');
  document.getElementById('syncLabel').textContent = 'Carregando nuvem...';
  document.getElementById('btnSync').style.display = '';
  syncFromGist().then(ok => {
    if (ok) { renderAll(); toast('☁ Dados carregados da nuvem!', 'ok'); }
    setupAutoSync();
  });
} else {
  setSyncDot('');
}