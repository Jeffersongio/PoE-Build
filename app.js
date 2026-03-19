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

const PRICE_API_BASE = '';

let gistCfg   = { token: '', gistId: '', autoMs: 0 };
let autoSyncTimer = null;
let isSyncing = false;

// ... (rest of the code remains the same)

async function fetchPriceForItem(itemId) {
  const it = items.find(x => x.id === itemId);
  if (!it) return;
  if (!it.buyLink) { toast('Esse item não tem link do Trade salvo.', 'err'); return; }
  try {
    toast('⏳ Buscando preço no Trade...', 'ok');
    const canPrice = !!parsePoeTradeSearchUrl(it.buyLink || '');
    if (!canPrice) {
      throw new Error('Link inválido para preço. Use um link do tipo /trade/search/LIGA/ID.');
    }

    let est;
    const base = String(PRICE_API_BASE || localStorage.getItem('poe_price_api') || '').trim().replace(/\/$/, '');
    if (base) {
      const apiUrl = `${base}/api/price?tradeUrl=${encodeURIComponent(it.buyLink)}`;
      const r = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
      if (!r.ok) {
        const t = await r.text().catch(() => '');
        throw new Error(`Backend retornou ${r.status}${t ? ' — ' + t.slice(0, 160).replace(/\s+/g, ' ').trim() : ''}`);
      }
      est = await r.json();
      if (est && est.error) throw new Error(est.error);
    } else {
      est = await poeTradeEstimateFromSearchUrl(it.buyLink);
    }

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