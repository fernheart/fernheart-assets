(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf = new Intl.NumberFormat('zh-TW', {maximumFractionDigits: 0});
const f0 = n => nf.format(Math.round(n));
const money = n => (n < 0 ? '-' : '') + 'NT$' + f0(Math.abs(n));
const f1 = n => (Math.round(n * 10) / 10).toFixed(1) + '%';
const fr = n => (+(+n).toFixed(4)) + '%';
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2));
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const COLORS = ['#3ef2b0','#38c8f8','#a78bfa','#f472b6','#fbbf24','#fb7185','#60a5fa','#34d399','#c084fc','#f97316'];

let db = {stocks: {}, fetched_at: null};
let holdings = store.get('fh.holdings', []);       // {id,type:'stock'|'cash',code,name,shares,ratio,manualPrice}
let opts = store.get('fh.opts', {deposit: 0, lot: 1});
let sort = {k: null, dir: 1};
let draft = [];

/* ---------- 計算 ---------- */
const nameOf = h => (db.stocks[h.code] && db.stocks[h.code].name) || h.name || '';
function priceOf(h) {
  if (h.type === 'cash') return 1;
  if (h.manualPrice > 0) return h.manualPrice;
  const s = db.stocks[h.code];
  return s && s.close > 0 ? s.close : null;
}
function compute() {
  const rows = holdings.map((h, i) => {
    const price = priceOf(h);
    return {h, i, price, value: price ? price * h.shares : 0};
  });
  const current = rows.reduce((a, r) => a + r.value, 0);
  const total = current + (+opts.deposit || 0);
  rows.forEach(r => {
    r.curPct = current > 0 ? r.value / current * 100 : 0;
    r.tradeShares = 0;
    if (r.price) {
      const lot = r.h.type === 'cash' ? 1 : (+opts.lot || 1);
      let sh = Math.round((total * r.h.ratio / 100 - r.value) / r.price / lot) * lot;
      r.tradeShares = Math.max(sh, -r.h.shares);   // 賣出不超過持有
    }
    r.tradeAmt = r.tradeShares * (r.price || 0);
    r.newValue = r.value + r.tradeAmt;
  });
  const newTotal = rows.reduce((a, r) => a + r.newValue, 0);
  rows.forEach(r => r.newPct = newTotal > 0 ? r.newValue / newTotal * 100 : 0);
  return {rows, current, newTotal, net: rows.reduce((a, r) => a + r.tradeAmt, 0)};
}

/* ---------- 主畫面 ---------- */
const COLS = [
  ['code','標的'],['ratio','設定比例','num'],['shares','持有股數','num'],['price','市價','num'],['value','總價值','num'],
  ['curPct','實際占比','num'],['tradeAmt','交易金額','num'],['tradeShares','交易股數','num'],['newValue','再平衡後價值','num'],['newPct','再平衡後占比','num']
];
const sortVal = (r, k) => k === 'code' ? r.h.code : k === 'ratio' || k === 'shares' ? r.h[k] : (r[k] ?? 0);

function render() {
  const c = compute();
  $('#netNow').textContent = money(c.current);
  $('#netNew').textContent = money(c.newTotal);
  $('#empty').hidden = holdings.length > 0;
  $('#tableWrap').hidden = holdings.length === 0;
  if (holdings.length) renderTable(c);
  const items = (key) => c.rows.filter(r => r[key] > 0.0001).map(r => ({label: r.h.type === 'cash' ? nameOf(r.h) : r.h.code, pct: r[key], color: COLORS[r.i % COLORS.length]}));
  donut($('#donutNow'), items('curPct'), '目前');
  donut($('#donutNew'), items('newPct'), '再平衡後');
  renderTrend(); showExportInfo();
}

function renderTable(c) {
  let rows = c.rows.slice();
  if (sort.k) rows.sort((a, b) => {
    const x = sortVal(a, sort.k), y = sortVal(b, sort.k);
    return (typeof x === 'string' ? x.localeCompare(y) : x - y) * sort.dir;
  });
  const th = COLS.map(([k, t, cls]) => `<th data-k="${k}" class="${cls || ''}" tabindex="0" ${sort.k === k ? `aria-sort="${sort.dir > 0 ? 'ascending' : 'descending'}"` : ''}>${t}</th>`).join('');
  const body = rows.map(r => {
    const h = r.h, ok = r.price != null;
    const cls = r.tradeAmt > 0 ? 'buy' : r.tradeAmt < 0 ? 'sell' : '';
    const na = '<span class="warn" title="查無收盤價，請在「編輯配置」手動輸入價格">—</span>';
    return `<tr>
<td data-label="標的"><span class="sw" style="--c:${COLORS[r.i % COLORS.length]}"></span><b class="code">${esc(h.type === 'cash' ? '現金' : h.code)}</b><small>${esc(h.type === 'cash' ? nameOf(h) : nameOf(h))}</small></td>
<td class="num" data-label="設定比例">${fr(h.ratio)}</td>
<td class="num" data-label="持有股數">${f0(h.shares)}</td>
<td class="num" data-label="市價">${ok ? (h.type === 'cash' ? '1.00' : r.price.toFixed(2)) : na}</td>
<td class="num" data-label="總價值">${money(r.value)}</td>
<td class="num" data-label="實際占比">${f1(r.curPct)}</td>
<td class="num ${cls}" data-label="交易金額">${money(r.tradeAmt)}</td>
<td class="num ${cls}" data-label="交易股數">${f0(r.tradeShares)}</td>
<td class="num" data-label="再平衡後價值">${money(r.newValue)}</td>
<td class="num" data-label="再平衡後占比">${f1(r.newPct)}</td></tr>`;
  }).join('');
  const ratioSum = holdings.reduce((a, h) => a + h.ratio, 0);
  $('#alloc').innerHTML = `<thead><tr>${th}</tr></thead><tbody>${body}</tbody>
<tfoot><tr><td data-label="總計">總計</td><td class="num" data-label="設定比例">${fr(ratioSum)}</td><td></td><td></td>
<td class="num" data-label="總價值">${money(c.current)}</td><td class="num" data-label="實際占比">100.0%</td>
<td class="num" data-label="交易金額（淨額）">${money(c.net)}</td><td></td><td class="num" data-label="再平衡後價值">${money(c.newTotal)}</td><td class="num" data-label="再平衡後占比">100.0%</td></tr></tfoot>`;
}

function donut(el, items, label) {
  const R = 70, C = 2 * Math.PI * R;
  if (!items.length) { el.innerHTML = '<p class="hint">尚無資料</p>'; return; }
  let acc = 0;
  const arcs = items.map(it => {
    const len = it.pct / 100 * C, gap = items.length > 1 ? Math.min(2, len * .3) : 0;
    const s = `<circle cx="100" cy="100" r="${R}" fill="none" stroke="${it.color}" stroke-width="26" stroke-dasharray="${len - gap} ${C}" stroke-dashoffset="${-acc}" transform="rotate(-90 100 100)"><title>${esc(it.label)} ${f1(it.pct)}</title></circle>`;
    acc += len; return s;
  }).join('');
  el.innerHTML = `<svg class="donut" viewBox="0 0 200 200" role="img" aria-label="${label}占比"><circle class="ring-bg" cx="100" cy="100" r="${R}"/>${arcs}<text x="100" y="106" font-size="15">${label}</text></svg>
<ul class="legend">${items.map(it => `<li><span class="sw" style="--c:${it.color}"></span>${esc(it.label)} <b>${f1(it.pct)}</b></li>`).join('')}</ul>`;
}

/* ---------- 股價資料 ---------- */
function setStatus(cls, text) { const s = $('#status'); s.className = 'status ' + cls; s.lastElementChild.textContent = text; }
function applyDb(d) {
  db = d && d.stocks ? d : {stocks: {}, fetched_at: null};
  const t = db.fetched_at ? db.fetched_at.replace('T', ' ').slice(0, 16) : null;
  const age = db.trade_date ? (Date.now() - Date.parse(db.trade_date + 'T00:00:00')) / 864e5 : null, stale = age != null && age > 4;
  setStatus(!t ? 'err' : stale ? 'warn' : 'ok', t ? `收盤價日期 ${db.trade_date || '—'}・更新於 ${t}（${f0(db.count || Object.keys(db.stocks).length)} 檔）${stale ? '・資料可能過舊' : ''}` : '尚無股價資料（data/stocks.js 是空的，請先執行更新）');
  snapshot(); render();
  if (dlg.open) renderDraft();
}
function loadStocks() {   // 用 <script> 載入 data/stocks.js：雙擊開啟（file://）與網站都能用
  setStatus('loading', '讀取股價資料…');
  return new Promise(res => {
    const old = document.getElementById('stocksScript'); if (old) old.remove();
    delete window.FH_STOCKS;
    const s = document.createElement('script'); s.id = 'stocksScript'; s.charset = 'utf-8'; s.src = 'data/stocks.js?t=' + Date.now();
    s.onload = () => { applyDb(window.FH_STOCKS); res(); };
    s.onerror = () => { const had = !!db.fetched_at; applyDb(had ? db : null); setStatus(had ? 'warn' : 'err', '無法讀取 data/stocks.js' + (had ? '，沿用已載入的資料' : '')); res(); };
    document.head.appendChild(s);
  });
}

/* ---------- 編輯對話框 ---------- */
const dlg = $('#dlg');
const sumDraft = () => draft.reduce((a, h) => a + (+h.ratio || 0), 0);
function openEdit() { draft = holdings.map(h => ({...h})); flowEdited = false; renderDraft(); $('#addInput').value = ''; $('#addHint').textContent = ''; dlg.showModal(); }
const fmtP = h => { const p = priceOf(h); return p ? (h.type === 'cash' ? '1.00' : p.toFixed(2)) : '<span class="warn">無資料</span>'; };
function renderDraft() {
  $('#dbWarn').hidden = Object.keys(db.stocks).length > 0;
  const rows = draft.map((h, i) => {
    const known = h.type === 'cash' || db.stocks[h.code];
    const label = h.type === 'cash'
      ? `<input data-f="name" value="${esc(h.name)}" aria-label="現金名稱">`
      : `<b class="code">${esc(h.code)}</b>${known ? `<small>${esc(nameOf(h))}</small>` : `<input data-f="name" value="${esc(h.name)}" placeholder="查無代號，請輸入名稱">`}`;
    return `<tr data-id="${h.id}"><td data-label="標的">${label}</td>
<td data-label="${h.type === 'cash' ? '金額（TWD）' : '單位數'}"><input type="number" min="0" step="any" data-f="shares" value="${h.shares}"></td>
<td data-label="預期比例（%）"><input type="number" min="0" max="100" step="any" data-f="ratio" value="${h.ratio}"></td>
<td class="num pp" data-label="收盤價">${fmtP(h)}</td><td class="num pv" data-label="市值">${money((priceOf(h) || 0) * (+h.shares || 0))}</td>
<td data-label="手動價格（選填）">${h.type === 'cash' ? '—' : `<input type="number" min="0" step="any" data-f="manualPrice" value="${h.manualPrice || ''}" placeholder="${db.stocks[h.code]?.close ?? '無資料'}">`}</td>
<td data-label="操作"><button class="mini" data-a="up" aria-label="上移" ${i === 0 ? 'disabled' : ''}>▲</button> <button class="mini" data-a="down" aria-label="下移" ${i === draft.length - 1 ? 'disabled' : ''}>▼</button> <button class="mini del" data-a="del">刪除</button></td></tr>`;
  }).join('');
  $('#editTable').innerHTML = `<thead><tr><th>標的</th><th>單位數</th><th>預期比例（%）</th><th class="num">收盤價</th><th class="num">市值</th><th>手動價格（選填）</th><th>操作</th></tr></thead><tbody>${rows || '<tr><td colspan="7" class="hint">尚未新增標的</td></tr>'}</tbody>`;
  updateSum();
}
function updateSum() {
  const s = sumDraft(), ok = Math.abs(s - 100) < 1e-6 && draft.length > 0;
  const b = $('#sumRatio'); b.textContent = '總佔比：' + fr(s); b.className = ok ? 'good' : 'bad';
  $('#btnSave').disabled = !ok;
  updateFlow();
  $('#saveHint').textContent = ok ? '' : draft.length ? `比例合計需剛好 100%（目前${s < 100 ? '少' : '多'} ${fr(Math.abs(100 - s))}），才能儲存` : '請先新增至少一個標的';
}
function addDraft(item) {
  if (item.type === 'stock' && draft.some(h => h.code === item.code)) return toast(`${item.code} 已在清單中`);
  draft.push({id: uid(), type: 'stock', name: '', shares: 0, ratio: 0, manualPrice: 0, ...item});
  renderDraft();
  const last = $('#editTable tbody tr:last-child [data-f=shares]'); if (last) last.focus();
}
function matches(q) {
  q = q.trim().toLowerCase(); if (!q) return [];
  return Object.entries(db.stocks).filter(([c, s]) => c.toLowerCase().startsWith(q) || s.name.toLowerCase().includes(q))
    .sort((a, b) => (b[0].toLowerCase().startsWith(q)) - (a[0].toLowerCase().startsWith(q)) || a[0].localeCompare(b[0])).slice(0, 8);
}
let act = -1;
function showSuggest() {
  const m = matches($('#addInput').value), ul = $('#suggest'); act = -1;
  ul.hidden = !m.length;
  ul.innerHTML = m.map(([c, s]) => `<li data-c="${esc(c)}"><b>${esc(c)}</b><span>${esc(s.name)}</span></li>`).join('');
  const q = $('#addInput').value.trim().toUpperCase(), s = db.stocks[q];
  $('#addHint').textContent = s ? `${q} ${s.name}${s.close ? '・收盤 ' + s.close.toFixed(2) : ''}` : '';
}
function addFromInput(code) {
  const q = (code || $('#addInput').value).trim().toUpperCase();
  if (!q) return;
  let c = db.stocks[q] ? q : (matches(q)[0] || [])[0];
  if (!c) {
    if (!/^[0-9A-Z]{4,8}$/.test(q)) return toast('請輸入正確的股票代號');
    toast('資料庫查無此代號，已新增，請自行輸入名稱與價格');
    c = q;
  }
  addDraft({code: c, name: db.stocks[c]?.name || ''});
  $('#addInput').value = ''; $('#suggest').hidden = true; $('#addHint').textContent = '';
}
function saveDraft() {
  if ($('#btnSave').disabled) return;
  const flow = +$('#flowInput').value || 0, cap0 = ensureCapital();
  holdings = draft.map(h => ({...h, code: h.code.toUpperCase(), name: (h.name || '').trim(), shares: Math.max(0, +h.shares || 0), ratio: +h.ratio || 0, manualPrice: +h.manualPrice || 0}));
  store.set('fh.holdings', holdings);
  if (cap0 != null) store.set('fh.capital', Math.round(cap0 + flow));   // 本次異動計入累計投入
  dlg.close(); snapshot(); render(); toast('配置已儲存');
}

/* ---------- 事件 ---------- */
let tt; function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('show'); clearTimeout(tt); tt = setTimeout(() => e.classList.remove('show'), 2600); }
document.addEventListener('click', e => {
  const a = e.target.closest('[data-act]')?.dataset.act;
  if (a === 'edit') openEdit();
  if (a === 'sample') {
    holdings = [['00662',1000,60],['00685L',1000,10],['00865B',1000,30]].map(([code, shares, ratio]) => ({id: uid(), type: 'stock', code, name: '', shares, ratio, manualPrice: 0}));
    store.set('fh.holdings', holdings); render();
  }
  if (a === 'clear' && holdings.length && confirm('確定要刪除整份資產配置嗎？')) { holdings = []; store.set('fh.holdings', holdings); store.set('fh.capital', 0); render(); }
  if (!e.target.closest('.combo')) $('#suggest').hidden = true;
});
$('#alloc').addEventListener('click', e => {
  const k = e.target.closest('th[data-k]')?.dataset.k; if (!k) return;
  sort = sort.k === k ? (sort.dir > 0 ? {k, dir: -1} : {k: null, dir: 1}) : {k, dir: 1}; render();
});
$('#btnRefresh').onclick = () => loadStocks().then(() => toast('已重新載入股價資料'));
$('#btnTheme').onclick = () => {
  const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  document.documentElement.dataset.theme = t; try { localStorage.setItem('fh.theme', t); } catch {}
};
$('#deposit').oninput = e => { opts.deposit = +e.target.value || 0; store.set('fh.opts', opts); render(); };
$('#lot').onchange = e => { opts.lot = +e.target.value; store.set('fh.opts', opts); render(); };
$('#btnAdd').onclick = () => addFromInput();
$('#btnCash').onclick = () => addDraft({type: 'cash', code: 'CASH-' + uid().slice(0, 4), name: '現金'});
$('#btnCancel').onclick = () => dlg.close();
$('#btnSave').onclick = saveDraft;
$('#addInput').addEventListener('input', showSuggest);
$('#addInput').addEventListener('keydown', e => {
  const items = [...document.querySelectorAll('#suggest li')];
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault(); if (!items.length) return;
    act = (act + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
    items.forEach((li, i) => li.classList.toggle('on', i === act));
  } else if (e.key === 'Enter') { e.preventDefault(); addFromInput(act >= 0 ? items[act].dataset.c : ''); }
});
$('#suggest').addEventListener('mousedown', e => { const li = e.target.closest('li'); if (li) { e.preventDefault(); addFromInput(li.dataset.c); } });
$('#editTable').addEventListener('input', e => {
  const f = e.target.dataset.f, id = e.target.closest('tr')?.dataset.id, h = draft.find(x => x.id === id);
  if (h && f) {
    h[f] = f === 'name' ? e.target.value : e.target.value === '' ? 0 : +e.target.value; updateSum();
    const tr = e.target.closest('tr'); tr.querySelector('.pp').innerHTML = fmtP(h); tr.querySelector('.pv').textContent = money((priceOf(h) || 0) * (+h.shares || 0));
  }
});
$('#editTable').addEventListener('click', e => {
  const a = e.target.dataset.a, id = e.target.closest('tr')?.dataset.id; if (!a) return;
  const i = draft.findIndex(x => x.id === id);
  if (a === 'del') draft.splice(i, 1);
  else { const j = i + (a === 'up' ? -1 : 1); [draft[i], draft[j]] = [draft[j], draft[i]]; }
  renderDraft();
});

/* ---------- 走勢圖：每日淨值＋累計投入，並備份到 data/history.json ---------- */
let range = store.get('fh.range', 'ALL'), flowEdited = false;
const history = () => store.get('fh.history', []);
const getCapital = () => store.get('fh.capital', null);
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const prevWeekday = s => { const d = new Date(s + 'T00:00:00'); while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1); return ymd(d); };
const sgn = n => (n > 0 ? '+' : '') + money(n);
function normalizeHist(h) {   // 週末日期歸到前一個週五；同日只留最後一筆
  const m = new Map();
  (h || []).forEach(p => { if (p && /^\d{4}-\d{2}-\d{2}$/.test(p.d) && p.v > 0) { const d = prevWeekday(p.d); m.set(d, {...p, d}); } });
  return [...m.values()].sort((x, y) => x.d < y.d ? -1 : 1);
}
function ensureCapital() {   // 累計投入的起點：第一次設定＝配置價值；舊版升級＝當下淨值
  let c = getCapital();
  if (c == null) {
    if (!holdings.length) c = 0;
    else { const cur = compute(); if (cur.rows.some(r => !r.price)) return null; c = Math.round(cur.current); }
    store.set('fh.capital', c);
  }
  return c;
}
function autoFlow(oldH, newH) {   // 股數變動 × 價格 ＝ 本次視為投入（＋）／提領（－）
  const om = new Map(oldH.map(h => [h.id, h])); let f = 0;
  newH.forEach(h => { const o = om.get(h.id), p = priceOf(h); om.delete(h.id); if (p) f += ((+h.shares || 0) - (o ? o.shares : 0)) * p; });
  om.forEach(o => { const p = priceOf(o); if (p) f -= o.shares * p; });
  return f;
}
function updateFlow() { if (!flowEdited) $('#flowInput').value = Math.round(autoFlow(holdings, draft)); }
$('#flowInput').addEventListener('input', () => { flowEdited = true; });

function snapshot() {
  const c = compute();
  if (!holdings.length || c.current <= 0 || c.rows.some(r => !r.price)) return;   // 缺價格就不記錄
  const d = prevWeekday(db.trade_date || (db.fetched_at ? db.fetched_at.slice(0, 10) : ymd(new Date())));
  const p = {d, v: Math.round(c.current), c: ensureCapital()};
  const h = history(), last = h[h.length - 1];
  if (last && last.d === d) h[h.length - 1] = p; else if (!last || last.d < d) h.push(p); else return;
  store.set('fh.history', h.slice(-2000));
}

/* ---------- 匯出／匯入備份（資料只存在這個瀏覽器，請定期匯出） ---------- */
function showExportInfo() {
  const t = store.get('fh.lastExport', null), has = holdings.length || history().length, e = $('#backupStatus');
  e.textContent = t ? `上次匯出備份：${t}` : has ? '尚未匯出備份：資料只存在這個瀏覽器，建議定期匯出' : '';
  e.className = !t && has ? 'warn' : '';
}
function exportData() {
  const data = {app: 'FernHeartAssets', version: 4, exported_at: new Date().toISOString(), holdings, capital: getCapital(), history: history()};
  const el = document.createElement('a');
  el.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 1)], {type: 'application/json'}));
  el.download = `fernheart-backup-${ymd(new Date())}.json`; el.click(); setTimeout(() => URL.revokeObjectURL(el.href), 1000);
  store.set('fh.lastExport', ymd(new Date())); showExportInfo(); toast('已匯出備份檔');
}
function cleanImport(o) {
  const n = v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; };
  if (!o || o.app !== 'FernHeartAssets') throw new Error('不是 FernHeart Assets 的備份檔');
  const hold = (Array.isArray(o.holdings) ? o.holdings : []).slice(0, 200).filter(h => h && h.code).map(h => ({
    id: String(h.id || uid()).slice(0, 64), type: h.type === 'cash' ? 'cash' : 'stock', code: String(h.code).toUpperCase().slice(0, 20),
    name: String(h.name || '').slice(0, 60), shares: Math.max(0, n(h.shares) || 0), ratio: n(h.ratio) || 0, manualPrice: Math.max(0, n(h.manualPrice) || 0)}));
  const hist = (Array.isArray(o.history) ? o.history : []).slice(0, 5000).filter(p => p && /^\d{4}-\d{2}-\d{2}$/.test(p.d) && n(p.v) > 0).map(p => ({d: p.d, v: n(p.v), c: n(p.c)}));
  return {hold, hist, capital: n(o.capital)};
}
$('#btnExport').onclick = exportData;
$('#btnImport').onclick = () => $('#fileImport').click();
$('#fileImport').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    if (f.size > 2e6) throw new Error('檔案過大');
    const d = cleanImport(JSON.parse(await f.text()));
    if (!confirm(`匯入 ${d.hold.length} 個標的、${d.hist.length} 天紀錄？\n目前的配置會被覆蓋；走勢紀錄依日期合併（同日以匯入檔為準）。`)) return;
    holdings = d.hold; store.set('fh.holdings', holdings);
    if (d.capital != null) store.set('fh.capital', d.capital);
    const m = new Map(history().map(p => [p.d, p])); d.hist.forEach(p => m.set(p.d, p));
    store.set('fh.history', normalizeHist([...m.values()]));
    render(); toast('已匯入備份');
  } catch (err) { toast('匯入失敗：' + err.message); }
});

const short = n => n >= 1e8 ? (n / 1e8).toFixed(2) + '億' : n >= 1e4 ? (n / 1e4).toFixed(0) + '萬' : f0(n);
function renderTrend() {
  const box = $('#trend'), now = new Date();
  document.querySelectorAll('#ranges .btn').forEach(b => b.classList.toggle('on', b.dataset.r === range));
  const back = m => { const d = new Date(now); d.setMonth(d.getMonth() - m); return d; };
  const from = {'1M': back(1), '3M': back(3), '6M': back(6), '1Y': back(12), 'YTD': new Date(now.getFullYear(), 0, 1)}[range];
  let h = history(); if (from) h = h.filter(p => p.d >= ymd(from));
  const dl = $('#trendDelta'), hasC = h.some(p => p.c != null);
  $('#trendLegend').innerHTML = hasC ? '<span class="lg a"></span>淨值<span class="lg b"></span>累計投入' : '';
  if (!h.length) { box.innerHTML = '<p class="hint">這個區間還沒有資料。載入股價後會自動記錄，累積兩天以上就能看到走勢。</p>'; dl.innerHTML = ''; return; }
  const f = h[0], l = h[h.length - 1], dv = l.v - f.v;
  let html = `<span class="${dv >= 0 ? 'buy' : 'sell'}">淨值 ${sgn(dv)}</span>`;
  if (f.c != null && l.c != null) {   // 行情損益 = 淨值變動 − 期間投入；報酬率用簡易加權（期間投入視為期中投入）
    const dc = l.c - f.c, pnl = dv - dc, den = f.v + dc / 2, pc = den > 0 ? pnl / den * 100 : 0;
    html += `　<span class="${pnl >= 0 ? 'buy' : 'sell'}">行情損益 ${sgn(pnl)} <small>(${pc >= 0 ? '+' : ''}${pc.toFixed(2)}%)</small></span>`;
  }
  if (l.c != null && l.c > 0) { const t = l.v - l.c; html += `<br><small>累計損益（自開始記錄）${sgn(t)} (${t >= 0 ? '+' : ''}${(t / l.c * 100).toFixed(2)}%)</small>`; }
  dl.innerHTML = html;
  const w = Math.max(280, box.clientWidth), H = w < 520 ? 220 : 300, L = 56, R = 14, T = 14, B = 26;
  const xs = h.map(q => Date.parse(q.d)); let x0 = xs[0], x1 = xs[xs.length - 1];
  if (x0 === x1) { x0 -= 864e5; x1 += 864e5; }
  const all = h.flatMap(q => q.c != null ? [q.v, q.c] : [q.v]); let lo = Math.min(...all), hi = Math.max(...all);
  const pad = (hi - lo) * .12 || hi * .02 || 1; lo -= pad; hi += pad;
  const X = t => L + (t - x0) / (x1 - x0) * (w - L - R), Y = v => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const pts = h.map((q, i) => [X(xs[i]), Y(q.v)]);
  const line = pts.map((q, i) => (i ? 'L' : 'M') + q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('');
  const area = line + `L${pts[pts.length - 1][0].toFixed(1)} ${H - B}L${pts[0][0].toFixed(1)} ${H - B}Z`;
  const cp = h.map((q, i) => q.c != null ? [pts[i][0], Y(q.c)] : null).filter(Boolean);
  const cline = cp.map((q, i) => i ? `H${q[0].toFixed(1)}V${q[1].toFixed(1)}` : `M${q[0].toFixed(1)} ${q[1].toFixed(1)}`).join('');   // 階梯線
  const yt = [0, 1, 2, 3].map(i => lo + (hi - lo) * i / 3);
  const span = (x1 - x0) / 864e5, fd = t => { const d = new Date(t); return span > 300 ? `${String(d.getFullYear()).slice(2)}/${d.getMonth() + 1}` : `${d.getMonth() + 1}/${d.getDate()}`; };
  const xt = [0, 1, 2, 3].map(i => x0 + (x1 - x0) * i / 3);
  box.innerHTML = `<svg viewBox="0 0 ${w} ${H}" role="img" aria-label="資產價值走勢圖">
<defs><linearGradient id="tg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--accent);stop-opacity:.35"/><stop offset="1" style="stop-color:var(--accent);stop-opacity:0"/></linearGradient></defs>
${yt.map(v => `<line class="grid" x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${short(v)}</text>`).join('')}
${xt.map((t, i) => `<text x="${X(t)}" y="${H - 6}" text-anchor="${i === 0 ? 'start' : i === 3 ? 'end' : 'middle'}">${fd(t)}</text>`).join('')}
<path d="${area}" fill="url(#tg)"/>${cline ? `<path class="cap" d="${cline}"/>` : ''}<path class="ln" d="${line}"/>
${h.length <= 40 ? pts.map(q => `<circle cx="${q[0]}" cy="${q[1]}" r="2.5" style="fill:var(--accent)"/>`).join('') : ''}
<line class="cross" id="cx" y1="${T}" y2="${H - B}" style="display:none"/><circle id="cd" r="5" style="fill:var(--accent2);display:none"/></svg><div class="tip" hidden></div>`;
  const svg = box.firstElementChild, tip = box.lastElementChild, cx = $('#cx'), cd = $('#cd');
  const move = e => {
    const rect = svg.getBoundingClientRect(), mx = (e.clientX - rect.left) * (w / rect.width);
    let k = 0; pts.forEach((q, i) => { if (Math.abs(q[0] - mx) < Math.abs(pts[k][0] - mx)) k = i; });
    const q = h[k];
    cx.setAttribute('x1', pts[k][0]); cx.setAttribute('x2', pts[k][0]); cd.setAttribute('cx', pts[k][0]); cd.setAttribute('cy', pts[k][1]);
    cx.style.display = cd.style.display = ''; tip.hidden = false;
    tip.innerHTML = `${q.d}<br>淨值 ${money(q.v)}` + (q.c != null ? `<br>投入 ${money(q.c)}<br>損益 ${sgn(q.v - q.c)}` : '');
    const px = pts[k][0] * rect.width / w; tip.style.left = Math.min(Math.max(px - tip.offsetWidth / 2, 0), box.clientWidth - tip.offsetWidth) + 'px';
  };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerdown', move);
  svg.addEventListener('pointerleave', () => { cx.style.display = cd.style.display = 'none'; tip.hidden = true; });
}
document.getElementById('ranges').addEventListener('click', e => { const r = e.target.dataset.r; if (r) { range = r; store.set('fh.range', r); renderTrend(); } });
$('#btnClearHist').onclick = () => { if (confirm('確定要清除所有走勢紀錄嗎？（建議先匯出備份）')) { store.set('fh.history', []); renderTrend(); } };
let lastW = 0;
new ResizeObserver(() => { const w = $('#trend').clientWidth; if (w && Math.abs(w - lastW) > 2) { lastW = w; renderTrend(); } }).observe($('#trend'));
store.set('fh.history', normalizeHist(history()));

/* ---------- PWA ---------- */
let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('#btnInstall').hidden = false; });
window.addEventListener('appinstalled', () => { installEvt = null; $('#btnInstall').hidden = true; toast('已安裝 FernHeart Assets'); });
$('#btnInstall').onclick = async () => { if (installEvt) { installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#btnInstall').hidden = true; } };
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});

$('#deposit').value = opts.deposit; $('#lot').value = String(opts.lot);
render();
loadStocks();
})();
