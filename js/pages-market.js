/* ============================================================
 * pages-market.js — 玉米行情模块
 *  维度：shandong(山东深加工) / vehicles(到车量) / port(港口) / region+futures(各地+期货)
 *  数据：后端自动抓取（可选） + 本机手动补录（随账套云端同步），二者融合展示
 * ============================================================ */
(function (window) {
  'use strict';
  const { icon, toast, modal, confirmDialog, fmt, formData, exportCSV } = window.ui;
  const api = window.store.api;

  const FEED_KEY = 'corn_market_feed';
  const AUTO_KEY = 'corn_market_auto';      // 自动抓取开关（默认开）
  const CACHE_KEY = 'corn_market_cache';    // 上次行情快照：打开即显示，避免冷启动空白
  const STALE_MS = 20 * 60 * 1000;          // 本地判定"数据过期"的阈值
  const DIMS = {
    shandong: { name: '山东深加工', unit: '元/吨', icon: 'trend' },
    vehicles: { name: '到车量', unit: '辆', icon: 'truck' },
    port: { name: '港口价格', unit: '元/吨', icon: 'db' },
    region: { name: '各地深加工', unit: '元/吨', icon: 'map' },
    futures: { name: '期货盘面', unit: '元/吨', icon: 'chart' }
  };
  const PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#7c3aed', '#0891b2', '#db2777', '#65a30d', '#ea580c', '#0d9488', '#4f46e5', '#b91c1c', '#15803d', '#a16207', '#6d28d9', '#0e7490', '#be185d', '#4d7c0f', '#c2410c', '#115e59'];
  const PERIODS = [['day', '按日'], ['week', '周度'], ['month', '月度'], ['year', '年度']];
  const DEF_SERIES = 8;                        // 默认最多画 8 条，再多就看不清了
  let curPeriod = 'day';
  function colorAt(i) { return i < PALETTE.length ? PALETTE[i] : `hsl(${(i * 47) % 360} 62% 45%)`; }

  /* -------- 主体选择：默认只画 Top N，支持自选 / 图例点击隐藏 -------- */
  const PICK = {};                             // key -> { selected:Set, hidden:Set }
  function lastVal(arr) {
    for (let i = (arr || []).length - 1; i >= 0; i--) { const v = (arr[i] || {}).price; if (v != null && isFinite(v)) return v; }
    return null;
  }
  function pickInit(key, entities, series) {
    const st = PICK[key] || { selected: null, hidden: new Set() };
    if (!st.selected) {
      const scored = entities.map((e) => ({ e, v: lastVal(series[e]) || 0 })).sort((a, b) => b.v - a.v);
      st.selected = new Set(scored.slice(0, DEF_SERIES).map((x) => x.e));
    }
    [...st.selected].forEach((e) => { if (!entities.includes(e)) st.selected.delete(e); });
    [...st.hidden].forEach((e) => { if (!entities.includes(e)) st.hidden.delete(e); });
    PICK[key] = st;
    return st;
  }
  function trendHead(key, label) {
    return `${periodSel()}<button class="btn btn-sm" id="mPick_${key}" style="margin-left:6px">${icon('chart', 14)} ${label || '选主体'}</button>`;
  }

  /* -------- 周期聚合：把日序列按 日/周/月/年 归并，形成周度/月度/年度报表 -------- */
  function bucketKey(date, p) {
    if (p === 'year') return date.slice(0, 4);
    if (p === 'month') return date.slice(0, 7);
    if (p === 'week') {
      const d = new Date(date + 'T00:00:00');
      const off = (d.getDay() + 6) % 7;          // 周一为一周起点
      d.setDate(d.getDate() - off);
      return d.toISOString().slice(0, 10);
    }
    return date;
  }
  function fmtBucket(k, p) {
    if (p === 'year') return k + '年';
    if (p === 'month') return k.slice(5) + '月';
    if (p === 'week') return k.slice(5) + '起';
    return k.slice(5);
  }
  function buildMulti(series, p, entities, colorIdx) {
    colorIdx = colorIdx || {};
    const keys = new Set();
    const perEnt = {};
    for (const e of entities) {
      const b = {};
      (series[e] || []).forEach((pt) => { const k = bucketKey(pt.date, p); (b[k] = b[k] || []).push(pt.price); });
      perEnt[e] = b;
      Object.keys(b).forEach((k) => keys.add(k));
    }
    const rawLabels = [...keys].sort();
    const sers = entities.map((e) => {
      const b = perEnt[e] || {};
      // 缺失周期保留 null（折线断开），不再填充成前值/0，避免画出虚假连线
      const data = rawLabels.map((k) => (b[k] && b[k].length ? Math.round(b[k].reduce((s, v) => s + v, 0) / b[k].length) : null));
      return { name: e, color: colorAt(colorIdx[e] != null ? colorIdx[e] : 0), data };
    });
    return { labels: rawLabels.map((k) => fmtBucket(k, p)), series: sers, rawLabels };
  }
  function drawMulti(container, series, unit, key, label) {
    label = label || '选主体';
    const entities = Object.keys(series);
    if (!entities.length) { container.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-3)">暂无数据</div>'; return; }
    const st = pickInit(key, entities, series);
    const colorIdx = {};
    entities.forEach((e, i) => { colorIdx[e] = i; });

    function paint() {
      const sel = entities.filter((e) => st.selected.has(e));
      const built = sel.length ? buildMulti(series, curPeriod, sel, colorIdx)
        : { labels: [], series: [], rawLabels: [] };
      window.charts.lineChart(container, {
        labels: built.labels,
        series: built.series.map((s) => Object.assign({}, s, { hidden: st.hidden.has(s.name) })),
        unit: unit || '元/吨',
        height: 300,
        area: false,
        onToggle: (name) => {
          if (st.hidden.has(name)) st.hidden.delete(name); else st.hidden.add(name);
          paint();
        }
      });
      const note = document.createElement('div');
      note.style.cssText = 'font-size:11.5px;color:var(--text-3);margin-top:6px;line-height:1.6';
      const shown = sel.filter((e) => !st.hidden.has(e)).length;
      const parts = [`共 ${entities.length} 个主体，当前绘制 ${shown} 条（点击图例可临时隐藏，「${label || '选主体'}」可增删）`];
      if (built.rawLabels.length <= 1) parts.push('当前仅 1 个周期的数据；系统会随每日自动抓取累积历史，周度/月度/年度报表将自动丰富。');
      note.textContent = parts.join('　·　');
      container.appendChild(note);
    }
    paint();

    const btn = document.getElementById('mPick_' + key);
    if (btn) btn.onclick = () => openPickModal(key, entities, series, st, paint);
  }

  /* 选择要画哪些主体 */
  function openPickModal(key, entities, series, st, repaint) {
    const scored = entities.map((e) => ({ e, v: lastVal(series[e]) })).sort((a, b) => (b.v || 0) - (a.v || 0));
    const rowsHTML = scored.map(({ e, v }) => `<label class="mkt-pick" data-e="${e}"><input type="checkbox" ${st.selected.has(e) ? 'checked' : ''}><span>${e}</span><b>${v == null ? '—' : v}</b></label>`).join('');
    const m = modal({
      title: '选择要绘制的主体', icon: 'chart',
      body: `<div style="font-size:12px;color:var(--text-2);margin-bottom:8px">建议不超过 ${DEF_SERIES} 条，太多线条会重叠看不清。已按最新数值排序。</div>
        <input class="th-in" id="mPickQ" placeholder="搜索主体名称" style="width:100%;margin-bottom:8px">
        <div id="mPickList" style="max-height:320px;overflow-y:auto">${rowsHTML}</div>`,
      foot: (() => {
        const f = document.createElement('div');
        f.style.cssText = 'display:flex;gap:10px;justify-content:space-between;align-items:center;width:100%;flex-wrap:wrap';
        f.innerHTML = `<div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn btn-sm btn-ghost" data-t="top">只看前${DEF_SERIES}</button><button class="btn btn-sm btn-ghost" data-t="all">全选</button><button class="btn btn-sm btn-ghost" data-t="none">清空</button></div>
          <div style="display:flex;gap:10px"><button class="btn btn-ghost" data-t="cancel">取消</button><button class="btn btn-primary" data-t="ok">应用</button></div>`;
        const boxes = () => [...m.body.querySelectorAll('#mPickList input[type=checkbox]')];
        f.querySelector('[data-t="cancel"]').onclick = () => m.close();
        f.querySelector('[data-t="all"]').onclick = () => boxes().forEach((c) => { c.checked = true; });
        f.querySelector('[data-t="none"]').onclick = () => boxes().forEach((c) => { c.checked = false; });
        f.querySelector('[data-t="top"]').onclick = () => boxes().forEach((c, i) => { c.checked = i < DEF_SERIES; });
        f.querySelector('[data-t="ok"]').onclick = () => {
          m.body.querySelectorAll('#mPickList .mkt-pick').forEach((l) => {
            const e = l.dataset.e, on = l.querySelector('input').checked;
            if (on) st.selected.add(e); else st.selected.delete(e);
          });
          st.hidden.clear();
          repaint();
          m.close();
        };
        return f;
      })()
    });
    const q = m.body.querySelector('#mPickQ');
    if (q) q.oninput = () => {
      const kw = q.value.trim();
      m.body.querySelectorAll('#mPickList .mkt-pick').forEach((l) => {
        l.style.display = !kw || l.dataset.e.indexOf(kw) !== -1 ? '' : 'none';
      });
    };
  }
  function periodSel() {
    return `<select class="th-in" data-period>${PERIODS.map(([v, n]) => `<option value="${v}" ${curPeriod === v ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  }

  // 打开页面先用本地快照渲染（数据保留），再由后台静默更新
  let AUTO = { quotes: {}, fetchedAt: null, lastRefreshAt: null };
  try { const c = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null'); if (c && c.quotes) AUTO = c; } catch (e) { /* ignore */ }
  let SERIES_CACHE = {};                        // dim -> {entity:[{date,price}]}
  let curTab = 'mill';

  function getFeed() { return (localStorage.getItem(FEED_KEY) || '').trim().replace(/\/+$/, ''); }
  function setFeed(u) { localStorage.setItem(FEED_KEY, (u || '').trim().replace(/\/+$/, '')); }
  // 未单独配置后端时，默认走"同源"接口（后端已自托管前端，/api 同源可用）
  function resolveFeed() { return getFeed() || ''; }
  function autoOn() { return localStorage.getItem(AUTO_KEY) !== '0'; }        // 默认开启
  function setAutoOn(v) { localStorage.setItem(AUTO_KEY, v ? '1' : '0'); }
  function saveCache() { try { localStorage.setItem(CACHE_KEY, JSON.stringify(AUTO)); } catch (e) { /* ignore */ } }
  function isStale() { return !AUTO.lastRefreshAt || (Date.now() - AUTO.lastRefreshAt) > STALE_MS; }

  /* -------- 后端拉取 -------- */
  async function pullAuto(quiet) {
    const feed = resolveFeed();
    try {
      const r = await fetch(feed + '/api/quotes?dim=all', { cache: 'no-store' });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const j = await r.json();
      const map = {};
      (j.data || []).forEach((rec) => { (map[rec.dim] = map[rec.dim] || []).push(rec); });
      AUTO = { quotes: map, fetchedAt: new Date().toISOString(), lastRefreshAt: j.lastRefreshAt || null, refreshing: !!j.refreshing };
      saveCache();
      return true;
    } catch (e) {
      if (!quiet) toast('行情后端连接失败：' + e.message, 'err');
      return false;
    }
  }
  async function pullSeries(dim) {
    const feed = resolveFeed();
    if (SERIES_CACHE[dim]) return SERIES_CACHE[dim];
    try {
      const r = await fetch(feed + '/api/series?dim=' + dim, { cache: 'no-store' });
      const j = await r.json();
      SERIES_CACHE[dim] = j.data || {};
      return SERIES_CACHE[dim];
    } catch (e) { return {}; }
  }

  /* -------- 融合（自动 + 手动） -------- */
  async function mergeLatest(dim) {
    const manual = (await api.marketList()).filter((r) => r.dim === dim);
    const auto = AUTO.quotes[dim] || [];
    const byEntity = {};
    auto.forEach((r) => { const k = r.entity; if (!byEntity[k] || r.date > byEntity[k].date) byEntity[k] = r; });
    manual.forEach((r) => { const k = r.entity; if (!byEntity[k] || r.date >= byEntity[k].date) byEntity[k] = r; });
    // 剔除过旧的自动数据：只保留与该维度最新日期相差 ≤7 天的条目
    // （鲁粮网周度等旧日期条目不再混在当日报价里；手动录入始终保留）
    let rows = Object.values(byEntity);
    const dates = rows.map((r) => r.date).filter(Boolean).sort();
    if (dates.length) {
      const cut = new Date(dates[dates.length - 1]).getTime() - 7 * 864e5;
      rows = rows.filter((r) => r.src === 'manual' || !r.date || new Date(r.date).getTime() >= cut);
    }
    return rows.sort((a, b) => b.price - a.price);
  }
  async function mergeSeries(dim) {
    const auto = await pullSeries(dim);
    const manual = (await api.marketList()).filter((r) => r.dim === dim);
    const out = {};
    const push = (m, rec) => { (out[rec.entity] = out[rec.entity] || []).push({ date: rec.date, price: rec.price }); };
    Object.entries(auto).forEach(([e, arr]) => arr.forEach((p) => push(out, { entity: e, date: p.date, price: p.price })));
    manual.forEach((r) => push(out, r));
    // 同日期手动覆盖自动
    for (const e in out) {
      const byDate = {};
      out[e].forEach((p) => { byDate[p.date] = p; });
      out[e] = Object.values(byDate).sort((a, b) => a.date.localeCompare(b.date));
    }
    return out;
  }

  /* -------- 渲染：页头 -------- */
  function headHTML() {
    const feed = getFeed();
    const status = getFeed()
      ? `<span class="chip on" style="cursor:default">自定义数据源：${getFeed()}</span>`
      : `<span class="chip on" style="cursor:default" title="价格：粮达网（港口/山东深加工/各地深加工，含省份分组与涨跌）｜到车：粮食价格网｜期货：东方财富">粮达网 · 每日粮价（本站点同源）</span>`;
    const on = autoOn();
    const srcAt = AUTO.lastRefreshAt ? new Date(AUTO.lastRefreshAt).toLocaleString('zh-CN') : (AUTO.fetchedAt ? new Date(AUTO.fetchedAt).toLocaleString('zh-CN') : null);
    const at = AUTO.refreshing ? '正在抓取…' : (srcAt ? ('数据更新于 ' + srcAt) : '尚未抓取');
    const autoChip = `<button class="chip ${on ? 'on' : ''}" id="mAuto" title="开启后：打开页面自动抓取、数据在后端常驻，无需手动刷新" style="cursor:pointer">${on ? '自动抓取 · 开' : '自动抓取 · 关'}</button>`;
    return `
      <div class="card card-pad" style="margin-bottom:14px">
        <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:10px">
          <div>
            <div style="font-size:16px;font-weight:800;display:flex;align-items:center;gap:8px">${icon('trend', 18)} 玉米行情</div>
            <div style="font-size:12px;color:var(--text-2);margin-top:4px;display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <span>山东及各地 · 晨间到车 · 港口 · 期货盘面　|　${status}</span>${autoChip}<span>${at}</span>
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap">
            <button class="btn btn-sm" id="mSetFeed">${icon('gear', 14)} 数据源</button>
            <button class="btn btn-sm" id="mRefresh">${icon('refresh', 14)} 立即抓取</button>
            <button class="btn btn-sm" id="mParse">${icon('download', 14)} 粘贴日报链接</button>
            <button class="btn btn-sm btn-primary" id="mAdd">${icon('plus', 14)} 新增记录</button>
            <button class="btn btn-sm btn-ghost" id="mCsv">${icon('download', 14)} 导出CSV</button>
          </div>
        </div>
      </div>`;
  }
  function tabsHTML() {
    const tabs = [['mill', '深加工地图'], ['port', '港口价格'], ['vehicles', '晨间到车'], ['futures', '期货']];
    return `<div class="mkt-tabs" style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap">
      ${tabs.map(([id, name]) => `<button class="chip ${curTab === id ? 'on' : ''}" data-tab="${id}">${name}</button>`).join('')}
    </div>`;
  }

  /* -------- 渲染：各维度 -------- */
  function changeColor(v) { return v > 0 ? 'var(--red)' : v < 0 ? 'var(--green)' : 'var(--text-2)'; }
  function changeText(v) { return v > 0 ? ('▲' + Math.abs(v)) : v < 0 ? ('▼' + Math.abs(v)) : '—'; }

  /* ============================================================
   * 粮达网风格表格：地点 | 价格 | 涨跌 | 备注 | 日期
   *  · 品类 tab（当前仅玉米）+ 区域子 tab（东北/华北/南方…）真实筛选
   *  · 涨跌：优先用记录自带的 change，缺失则用历史序列推算（红涨绿跌）
   *  · 点击任意行 → 弹出该主体的历史走势（手动记录可在弹窗内编辑/删除）
   * ============================================================ */
  const SUBTABS = {
    port: [['all', '全部'], ['ne', '东北'], ['nc', '华北'], ['south', '南方/内河']],
    region: [['all', '全部'], ['ne', '东北'], ['nc', '华北'], ['other', '其他']]
  };
  const curSub = { port: 'all', region: 'all', mill: 'all' };
  // 区域子 tab：优先用数据自带的 group（粮达网给的省份 / 南北港），没有才按名称关键字猜
  const GROUP_ORDER = ['北港', '南港', '山东', '黑龙江', '吉林', '辽宁', '内蒙古', '河北', '河南', '陕西', '安徽', '四川', '其他'];
  function groupsOf(rows, fallbackFn) {
    const gs = [];
    (rows || []).forEach((r) => { const g = r.group || fallbackFn(r.entity); if (g && gs.indexOf(g) === -1) gs.push(g); });
    gs.sort((a, b) => {
      const ia = GROUP_ORDER.indexOf(a), ib = GROUP_ORDER.indexOf(b);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
    return [['all', '全部'], ...gs.map((g) => [g, g])];
  }
  function groupOf(r, fallbackFn) { return r.group || fallbackFn(r.entity); }

  const PORT_METRIC = [['实际成交', '实际成交'], ['散船报价', '散船报价'], ['平舱', '平舱价'], ['收购', '收购价']];
  const PORT_NAMES = '锦州|鲅鱼圈|盘锦|丹东|蛇口|漳州|钦州|南通|宁波|武汉|长沙|南昌|重庆|贵港|秦皇岛|黄骅|大连|营口|连云港|日照|防城|厦门|广州';
  function splitPort(e) {
    let name = String(e || '').trim().replace(/[（(]周度[)）]/g, '');
    let metric = '港口价';
    for (const [k, v] of PORT_METRIC) { if (name.indexOf(k) !== -1) { metric = v; break; } }
    let place = name.replace(new RegExp(PORT_METRIC.map((x) => x[0]).join('|')), '').replace(/港?价$/, '').trim();
    if (place && !/港$/.test(place) && new RegExp(PORT_NAMES).test(place)) place += '港';
    if (/周度/.test(String(e || ''))) metric = '周度';
    return { place: place || name || e, note: metric };
  }
  const PROV_RE = /^(黑龙江|吉林|辽宁|内蒙古|河北|河南|山东|山西|安徽|江苏|四川|陕西|宁夏|甘肃)\s*[·•·|\-／\/]?\s*/;
  function splitMill(e, defProv) {
    let name = String(e || '').trim().replace(/[（(]周度[)）]/g, '');
    let prov = defProv || '';
    const m = name.match(PROV_RE);
    if (m) { prov = m[1]; name = name.slice(m[0].length).trim(); }
    else if (name.indexOf(' · ') !== -1) { const p = name.split(' · '); prov = p[0].trim(); name = p.slice(1).join(' · ').trim(); }
    if (!prov) { const m2 = name.match(/[（(](黑龙江|吉林|辽宁|内蒙古|河北|河南|山东|山西|安徽|江苏)[)）]/); if (m2) prov = m2[1]; }
    if (!prov) prov = { ne: '东北', nc: '华北' }[regionGroup(e)] || '产区';
    return { place: name || e, note: prov + ' · 深加工' };
  }
  const NE_RE = /黑龙江|吉林|辽宁|内蒙古|呼市|扎兰屯|绥化|讷河|嫩江|依安|北安|富锦|鸡东|桦南|青冈|巴彦|成福|万里润达|象屿|鸿展|龙凤|昊天|京粮|鹏程|鹏屿|铁岭|公主岭|榆树|梅河口|阜康|燃料乙醇|梅花|新天龙|龙江|鹏屿生化/;
  const NC_RE = /河北|山西|天津|北京|山东/;
  function regionGroup(e) { const t = String(e || ''); if (NE_RE.test(t)) return 'ne'; if (NC_RE.test(t)) return 'nc'; return 'other'; }
  function portGroup(e) {
    const t = String(e || '');
    if (/锦州|鲅鱼圈|盘锦|丹东|大连|营口|葫芦岛/.test(t)) return 'ne';
    if (/秦皇岛|天津|黄骅|唐山|曹妃甸|京唐|山东|日照/.test(t)) return 'nc';
    return 'south';
  }
  function calcChange(series, entity, rec) {
    const c = rec && rec.change != null ? Number(rec.change) : null;
    if (c != null && isFinite(c) && c !== 0) return c;
    const arr = (series && series[entity]) || [];
    if (arr.length >= 2) {
      const a = arr[arr.length - 1], b = arr[arr.length - 2];
      if (a && b && isFinite(a.price) && isFinite(b.price)) return a.price - b.price;
    }
    return c != null && isFinite(c) ? c : 0;
  }
  function chgCell(v) {
    const up = v > 0, dn = v < 0;
    const cls = up ? 'ld-up' : dn ? 'ld-dn' : 'ld-flat';
    const txt = up ? ('▲' + Math.abs(v)) : dn ? ('▼' + Math.abs(v)) : '持平';
    return `<td class="${cls}">${txt}</td>`;
  }
  function ldSummary(rows) {
    if (!rows.length) return '';
    const vals = rows.map((r) => r.price).filter((v) => isFinite(v));
    const up = rows.filter((r) => r.change > 0).length;
    const dn = rows.filter((r) => r.change < 0).length;
    const hi = rows.reduce((a, b) => (b.price > a.price ? b : a), rows[0]);
    const lo = rows.reduce((a, b) => (b.price < a.price ? b : a), rows[0]);
    const avg = Math.round(vals.reduce((s, v) => s + v, 0) / vals.length);
    return `<div class="mkt-sum">
      <span>共 <b>${rows.length}</b> 家</span>
      <span>均价 <b>${fmt.int(avg)}</b></span>
      <span>最高 <b>${fmt.int(hi.price)}</b> <i>${hi.entity}</i></span>
      <span>最低 <b>${fmt.int(lo.price)}</b> <i>${lo.entity}</i></span>
      <span class="ld-up">上涨 ${up}</span>
      <span class="ld-dn">下跌 ${dn}</span>
      <span class="ld-flat">持平 ${rows.length - up - dn}</span>
    </div>`;
  }
  function ldTable(rows, series, dim, splitFn) {
    if (!rows.length) return `<div style="padding:18px;text-align:center;color:var(--text-3)">该区域暂无数据。可点「立即抓取」更新，或「新增记录」手动录入。</div>`;
    const list = rows.map((r) => Object.assign({}, r, { change: calcChange(series, r.entity, r) }));
    return `${ldSummary(list)}
      <table class="tbl mkt-ld">
        <thead><tr><th>地点</th><th class="num">价格</th><th class="num">涨跌</th><th>备注</th><th class="dt">日期</th></tr></thead>
        <tbody>
        ${list.map((r) => {
      const isLdw = r.source === 'liangdawang';
      // 粮达网数据：地点就是企业/港口名，备注用站点给的等级与价格类型（如「二等散粮 · 主流粮成交价」）
      const sp = isLdw
        ? { place: r.entity, note: [r.note, r.rank && r.note.indexOf(r.rank) === -1 ? r.rank : ''].filter(Boolean).join(' · ') }
        : splitFn(r.entity, r.dim === 'shandong' ? '山东' : '');
      const d = (r.date || '').slice(5).replace('-', '/');
      return `<tr class="ld-row" data-entity="${r.entity}" data-dim="${r.dim}" data-id="${r.id || ''}" data-manual="${r.src === 'manual' ? '1' : '0'}" title="点击查看该主体历史走势">
            <td class="ld-place">${sp.place}${r.src === 'manual' ? '<span class="ld-tag">手动</span>' : ''}</td>
            <td class="num ld-price">${fmt.int(r.price)}</td>
            ${chgCell(r.change)}
            <td class="ld-note">${sp.note}${r.note ? ' · ' + r.note : ''}</td>
            <td class="dt">${d}<span class="ld-go">›</span></td>
          </tr>`;
    }).join('')}
        </tbody></table>`;
  }
  /* 一级品类（左侧品类条）：当前仅接入玉米，其余置灰并说明 */
  function catTabsHTML() {
    const cats = [['玉米', true], ['小麦', false], ['进口粮', false], ['国产大豆', false], ['生猪', false]];
    return `<div class="mkt-cat">${cats.map(([n, on]) => on
      ? `<span class="mkt-cat-on">${n}</span>`
      : `<span class="mkt-cat-off" title="暂未接入该品类数据源">${n}</span>`).join('')}
      <span class="mkt-cat-tip">当前仅接入玉米数据源</span></div>`;
  }
  function subTabsHTML(key, groups, cur, n) {
    return `<div class="mkt-sub">${groups.map(([id, name]) => `<button class="chip sm ${cur === id ? 'on' : ''}" data-sub="${id}" data-key="${key}">${name}</button>`).join('')}<span class="mkt-sub-n">${n} 条</span></div>`;
  }
  function filterByGroup(rows, groupFn, sub) {
    return sub === 'all' ? rows.slice() : rows.filter((r) => groupOf(r, groupFn) === sub);
  }

  /* -------- 点击行 / 气泡 → 该厂历史走势（每日 / 每月 / 每年） -------- */
  const ETPER = {};                 // 记住每个主体选择的周期
  async function openEntityTrend(view, entity, dim, id, manual) {
    const series = await mergeSeries(dim);
    const arr = series[entity] || [];
    const unit = DIMS[dim] ? DIMS[dim].unit : '元/吨';
    const body = document.createElement('div');
    let per = ETPER[entity] || 'day';

    if (arr.length) {
      body.innerHTML = `<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;flex-wrap:wrap">
          <div class="mk-per" id="etPer">
            <button data-per="day" class="${per === 'day' ? 'on' : ''}">每日</button>
            <button data-per="month" class="${per === 'month' ? 'on' : ''}">每月</button>
            <button data-per="year" class="${per === 'year' ? 'on' : ''}">每年</button>
          </div>
          <div class="mkt-sum" id="etStat" style="padding:0"></div>
        </div>
        <div id="etLine"></div>
        <div style="font-size:11.5px;color:var(--text-3);margin-top:6px;line-height:1.7">「每日」为逐日报价；「每月 / 每年」按周期内日报价取<b>均价</b>归档，系统会随每日抓取自动累积历史。</div>`;
    } else {
      body.innerHTML = `<div style="padding:20px;text-align:center;color:var(--text-3)">「${entity}」暂无历史数据。系统会随每日自动抓取累积。</div>`;
    }

    function statOf(built) {
      const vals = (built.series[0] && built.series[0].data || []).filter((v) => v != null && isFinite(v));
      if (!vals.length) return '<span>该周期暂无数据</span>';
      const hi = Math.max.apply(null, vals), lo = Math.min.apply(null, vals);
      const avg = Math.round(vals.reduce((a, v) => a + v, 0) / vals.length);
      const pn = { day: '天', month: '月', year: '年' }[per] || '期';
      return `<span>周期 <b>${built.labels.length}</b> ${pn}</span>
        <span>最新 <b>${fmt.int(vals[vals.length - 1])}</b> ${unit}</span>
        <span>最高 <b>${fmt.int(hi)}</b></span><span>最低 <b>${fmt.int(lo)}</b></span>
        <span>均价 <b>${fmt.int(avg)}</b></span>
        <span>区间 <b>${arr[0].date}</b> → <b>${arr[arr.length - 1].date}</b></span>`;
    }
    function paint() {
      const el = body.querySelector('#etLine');
      if (!el) return;
      const built = buildMulti({ x: arr }, per, ['x'], { x: 0 });
      const data = (built.series[0] || {}).data || [];
      window.charts.lineChart(el, {
        labels: built.labels,
        series: [{ name: entity, color: PALETTE[0], data: data }],
        unit: unit, height: 250, area: true
      });
      const st = body.querySelector('#etStat');
      if (st) st.innerHTML = statOf(built);
    }

    const foot = document.createElement('div');
    foot.style.cssText = 'display:flex;gap:10px;justify-content:space-between;align-items:center;width:100%;flex-wrap:wrap';
    foot.innerHTML = `<div id="etOps"></div><button class="btn btn-ghost" data-t="close">关闭</button>`;
    const m = modal({ title: entity + ' · 价格走势', icon: 'chart', body: body, foot: foot });
    foot.querySelector('[data-t="close"]').onclick = () => m.close();

    if (arr.length) {
      body.querySelectorAll('#etPer button').forEach((b) => b.onclick = () => {
        per = b.dataset.per; ETPER[entity] = per;
        body.querySelectorAll('#etPer button').forEach((x) => x.classList.toggle('on', x.dataset.per === per));
        paint();
      });
      paint();
    }

    if (manual && id) {
      const ops = foot.querySelector('#etOps');
      ops.innerHTML = `<button class="btn btn-sm" data-t="edit">${icon('edit', 14)} 编辑</button> <button class="btn btn-sm btn-danger" data-t="del">${icon('trash', 14)} 删除</button>`;
      ops.querySelector('[data-t="edit"]').onclick = () => { m.close(); openEditModal(view, id); };
      ops.querySelector('[data-t="del"]').onclick = () => {
        confirmDialog('删除记录', '确定删除「' + entity + '」这条手动录入的行情记录吗？', async () => {
          await api.marketDelete(id); toast('已删除', 'ok'); m.close(); await render(view);
        });
      };
    }
  }

  function tableRows(rows, dim) {
    if (!rows.length) return `<div style="padding:18px;text-align:center;color:var(--text-3)">暂无数据。配置后端自动抓取，或点「新增记录」手动录入。</div>`;
    const isManual = (r) => r.src === 'manual';
    return `<table class="tbl" style="margin-top:6px">
      <thead><tr><th>主体</th><th>日期</th><th style="text-align:right">${DIMS[dim] ? DIMS[dim].unit : '数值'}</th><th style="text-align:right">涨跌</th><th>来源</th><th style="text-align:right">操作</th></tr></thead>
      <tbody>
      ${rows.map((r) => `<tr>
        <td>${r.entity}</td>
        <td>${r.date}</td>
        <td style="text-align:right;font-weight:700;font-variant-numeric:tabular-nums">${fmt.int(r.price)}</td>
        <td style="text-align:right;color:${changeColor(r.change)};font-variant-numeric:tabular-nums">${changeText(r.change)}</td>
        <td>${r.src === 'manual' ? '<span class="tag-manual">手动</span>' : (r.source || '自动')}</td>
        <td style="text-align:right">${isManual(r) ? `<button class="btn-link" data-edit="${r.id}">编辑</button><button class="btn-link danger" data-del="${r.id}">删除</button>` : '<span style="color:var(--text-3)">—</span>'}</td>
      </tr>`).join('')}
      </tbody></table>`;
  }

  function panel(title, rightHTML, bodyHTML) {
    return `<div class="card card-pad" style="margin-bottom:14px">
      <div class="panel-head" style="padding:0 0 10px"><div class="panel-title">${title}</div>${rightHTML || ''}</div>
      ${bodyHTML}
    </div>`;
  }

  /* ============================================================
   * 中国地图：各厂今日价格落点（左） + 按地域分组列表（右）
   *   边界数据：window.geoUtil（本地静态，含台湾 / 港澳 / 南海诸岛九段线）
   *   不调用任何在线地图服务与瓦片
   * ============================================================ */
  const MAP_W = 620, MAP_H = 440;
  const MAP_LNG0 = 73, MAP_LNG1 = 135.5, MAP_LAT_TOP = 54.5, MAP_LAT_BOT = 17.5;
  const NH_BOX = [522, 296, 90, 138];           // 南海诸岛插图（右下角，固定不随缩放）
  const REGION_ORDER = ['东北', '华北', '华东', '华中', '西北', '西南', '华南', '其他'];
  const C_UP = '#dc2626', C_DN = '#16a34a', C_FL = '#94a3b8';
  const DOT_R = 4.2;

  function mapProj() {
    const gu = window.geoUtil;
    return gu ? gu.makeProj([0, 0, MAP_W, MAP_H], MAP_LNG0, MAP_LNG1, MAP_LAT_TOP, MAP_LAT_BOT) : null;
  }
  /* 把行情行 + 历史序列 → 带地理坐标的点集 */
  function mapItems(rows, series, dim) {
    const gu = window.geoUtil;
    // 名称兜底：坐标落在省界外（如锦州港等近海点）无法识别省份时，按名称关键字归大区。
    // 港口用 portGroup（认城市名，如锦州/鲅鱼圈），内陆用 regionGroup（认省份名）。
    const nameRegion = (entity, d) => {
      if (d === 'port') {
        const p = portGroup(entity);              // 'ne' | 'nc' | 'south'
        if (p === 'ne') return '东北';
        if (p === 'nc') return '华北';
        const t = String(entity || '');
        if (/广东|广西|海南/.test(t)) return '华南';
        if (/福建|浙江|江苏|上海|安徽|江西/.test(t)) return '华东';
        if (/湖北|湖南|河南/.test(t)) return '华中';
        return '华南';
      }
      return { ne: '东北', nc: '华北', other: '其他' }[regionGroup(entity)] || '其他';
    };
    // 地图数据缺失时降级：仍按名称关键字归大区，保证列表可用（地图区显示提示）
    if (!gu) {
      return (rows || []).map((r) => ({
        entity: r.entity, price: r.price, date: r.date || '', dim: r.dim || dim,
        id: r.id || '', manual: r.src === 'manual', note: r.note || '',
        change: calcChange(series, r.entity, r),
        lng: null, lat: null, prov: '',
        region: nameRegion(r.entity, r.dim || dim)
      }));
    }
    const out = [];
    (rows || []).forEach((r) => {
      const pt = gu.locate(r.entity);
      if (!pt) return;
      const prov = gu.provinceOf(pt[0], pt[1]) || '';
      // 省份可识别 → 用行政区口径；近海坐标识别不到省份 → 退回名称口径（否则会错归「其他」）
      const region = prov ? gu.regionOf(prov, pt[0]) : nameRegion(r.entity, r.dim || dim);
      out.push({
        entity: r.entity, price: r.price, date: r.date || '', dim: r.dim || dim,
        id: r.id || '', manual: r.src === 'manual', note: r.note || '',
        change: calcChange(series, r.entity, r),
        lng: pt[0], lat: pt[1], prov: prov, region: region
      });
    });
    return out;
  }
  function provPathData(proj) {
    const gu = window.geoUtil, out = [];
    for (const name in gu.data.provinces) {
      const d = gu.data.provinces[name].map((ring) => {
        return 'M' + ring.map((p) => { const q = proj(p[0], p[1]); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join('L') + 'Z';
      }).join(' ');
      out.push({ name: name, d: d });
    }
    return out;
  }

  /* 绘制地图：省份底图 + 价格气泡（支持滚轮缩放 / 拖拽平移 / 悬浮提示 / 点击看走势） */
  function drawChinaMap(host, items, onPick) {
    const gu = window.geoUtil;
    if (!gu) { host.innerHTML = '<div class="mk-empty">地图数据未加载（js/china-geo.js）</div>'; return; }
    const proj = mapProj();
    const provs = provPathData(proj);
    const withData = {};
    items.forEach((it) => { if (it.prov) withData[it.prov] = 1; });

    const jdProj = gu.makeProj([NH_BOX[0] + 6, NH_BOX[1] + 14, NH_BOX[2] - 12, NH_BOX[3] - 26], 105, 123, 25, 2);
    const jdPaths = (gu.data.jiuduan || []).map((seg) => {
      return 'M' + seg.map((p) => { const q = jdProj(p[0], p[1]); return q[0].toFixed(1) + ',' + q[1].toFixed(1); }).join('L');
    }).join(' ');

    const st = { s: 1, tx: 0, ty: 0 };
    host.innerHTML = `<div class="mk-map-tools">
        <button class="btn btn-ghost btn-sm" data-z="in" title="放大">＋</button>
        <button class="btn btn-ghost btn-sm" data-z="out" title="缩小">－</button>
        <button class="btn btn-ghost btn-sm" data-z="reset" title="重置">重置</button>
        <span style="font-size:11.5px;color:var(--text-3)">滚轮缩放 · 拖动平移 · 点击气泡看走势</span>
        <span class="mk-legend"><span><i class="u"></i>上涨</span><span><i class="d"></i>下跌</span><span><i class="f"></i>持平</span></span>
      </div>
      <svg class="mk-map" viewBox="0 0 ${MAP_W} ${MAP_H}" preserveAspectRatio="xMidYMid meet">
        <g id="mkG">${provs.map((p) => `<path class="mk-prov ${withData[p.name] ? 'has-data' : ''}" d="${p.d}" data-prov="${p.name}"><title>${p.name}</title></path>`).join('')}</g>
        <g id="mkPts"></g>
        <g id="mkNH">
          <rect x="${NH_BOX[0]}" y="${NH_BOX[1]}" width="${NH_BOX[2]}" height="${NH_BOX[3]}" rx="4" fill="#fff" stroke="#c9d3e0" stroke-width=".8"/>
          <path d="${jdPaths}" fill="none" stroke="#94a3b8" stroke-width="1.4" stroke-linecap="round"/>
          <text x="${NH_BOX[0] + 6}" y="${NH_BOX[1] + NH_BOX[3] - 8}" font-size="9" fill="#64748b">南海诸岛</text>
        </g>
      </svg>
      <div class="mk-tip" id="mkTip"></div>`;

    const svg = host.querySelector('.mk-map');
    const gProv = host.querySelector('#mkG');
    const gPts = host.querySelector('#mkPts');
    const tip = host.querySelector('#mkTip');
    let hoverEnt = '';

    function applyT() { gProv.setAttribute('transform', `translate(${st.tx} ${st.ty}) scale(${st.s})`); }

    /* 悬浮高亮：只切换样式，不整层重绘（避免重建节点导致的闪烁 / 事件循环） */
    function setHover(ent) {
      if (hoverEnt === ent) return;
      hoverEnt = ent;
      gPts.querySelectorAll('.mk-dot').forEach((el) => {
        const on = el.getAttribute('data-mk') === ent;
        el.classList.toggle('on', on);
        const c = el.querySelector('circle');
        if (c) c.setAttribute('r', on ? String(DOT_R + 2) : String(DOT_R));
      });
    }

    /* 气泡层：按屏幕坐标重绘，尺寸恒定；标签做避让，放不下就只留圆点（悬浮可见） */
    function paintPts() {
      const sorted = items.slice().sort((a, b) => b.price - a.price);
      const placed = [];
      const R = DOT_R, LW = 30, LH = 13;
      const cands = [[R + 2, -LH / 2], [-LW - R - 2, -LH / 2], [-LW / 2, -R - LH - 1], [-LW / 2, R + 1]];
      let html = '';
      sorted.forEach((it) => {
        const p = proj(it.lng, it.lat);
        const x = p[0] * st.s + st.tx, y = p[1] * st.s + st.ty;
        if (x < -20 || x > MAP_W + 20 || y < -20 || y > MAP_H + 20) return;
        const col = it.change > 0 ? C_UP : it.change < 0 ? C_DN : C_FL;
        const on = hoverEnt === it.entity;
        let lab = null;
        for (const c of cands) {
          const r = { x: x + c[0], y: y + c[1], w: LW, h: LH };
          if (r.x < 2 || r.y < 2 || r.x + r.w > MAP_W - 2 || r.y + r.h > MAP_H - 2) continue;
          if (placed.some((q) => !(q.x + q.w < r.x - 2 || r.x + r.w < q.x - 2 || q.y + q.h < r.y - 1 || r.y + r.h < q.y - 1))) continue;
          placed.push(r); lab = r; break;
        }
        html += `<g class="mk-dot ${on ? 'on' : ''}" data-mk="${it.entity}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">
          <circle r="${R + (on ? 2 : 0)}" fill="${col}"/>
          ${lab ? `<g transform="translate(${(lab.x - x).toFixed(1)} ${(lab.y - y).toFixed(1)})"><rect class="mk-lab-bg" width="${LW}" height="${LH}"/><text class="mk-lab" x="${LW / 2}" y="${LH - 3.5}" text-anchor="middle" fill="${col}">${fmt.int(it.price)}</text></g>` : ''}
        </g>`;
      });
      gPts.innerHTML = html;
      gPts.querySelectorAll('.mk-dot').forEach((el) => {
        const ent = el.getAttribute('data-mk');
        el.onmouseenter = () => {
          setHover(ent);
          const it = items.find((x) => x.entity === ent);
          if (!it) return;
          const c = it.change > 0 ? 'u' : it.change < 0 ? 'd' : 'f';
          tip.innerHTML = `<b>${it.entity}</b><br>${fmt.int(it.price)} 元/吨 <span class="${c}">${it.change > 0 ? '▲' + Math.abs(it.change) : it.change < 0 ? '▼' + Math.abs(it.change) : '持平'}</span><br><span style="opacity:.75">${it.prov || ''}${it.note ? ' · ' + it.note : ''}${it.date ? ' · ' + it.date.slice(5) : ''}</span>`;
          const m = el.getAttribute('transform').match(/translate\(([-\d.]+) ([-\d.]+)\)/);
          if (m) {
            const px = (+m[1] / MAP_W) * svg.clientWidth, py = (+m[2] / MAP_H) * svg.clientHeight;
            tip.style.left = Math.min(Math.max(px + 10, 4), Math.max(svg.clientWidth - 150, 4)) + 'px';
            tip.style.top = Math.max(py - 34, 2) + 'px';
          }
          tip.classList.add('on');
        };
        el.onmouseleave = () => { setHover(''); tip.classList.remove('on'); };
        el.onclick = () => { const it = items.find((x) => x.entity === ent); if (it && onPick) onPick(it); };
      });
    }
    function setView(s, tx, ty) {
      st.s = Math.max(1, Math.min(9, s));
      st.tx = Math.min(0, Math.max(MAP_W * (1 - st.s), tx));
      st.ty = Math.min(0, Math.max(MAP_H * (1 - st.s), ty));
      applyT(); paintPts();
    }
    function toUser(ev) {
      const r = svg.getBoundingClientRect();
      return [(ev.clientX - r.left) / r.width * MAP_W, (ev.clientY - r.top) / r.height * MAP_H];
    }
    host.querySelectorAll('[data-z]').forEach((b) => b.onclick = () => {
      const z = b.dataset.z;
      if (z === 'reset') return setView(1, 0, 0);
      const f = z === 'in' ? 1.6 : 1 / 1.6;
      const cx = MAP_W / 2, cy = MAP_H / 2;
      setView(st.s * f, cx - (cx - st.tx) * f, cy - (cy - st.ty) * f);
    });
    svg.addEventListener('wheel', (ev) => {
      ev.preventDefault();
      const [cx, cy] = toUser(ev);
      const f = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
      setView(st.s * f, cx - (cx - st.tx) * f, cy - (cy - st.ty) * f);
    }, { passive: false });
    let drag = null;
    svg.addEventListener('mousedown', (ev) => { drag = { x: ev.clientX, y: ev.clientY, tx: st.tx, ty: st.ty }; svg.classList.add('dragging'); });
    window.addEventListener('mouseup', () => { drag = null; svg.classList.remove('dragging'); });
    window.addEventListener('mousemove', (ev) => {
      if (!drag) return;
      const r = svg.getBoundingClientRect();
      setView(st.s, drag.tx + (ev.clientX - drag.x) / r.width * MAP_W, drag.ty + (ev.clientY - drag.y) / r.height * MAP_H);
    });
    host.highlight = (ent) => setHover(ent || '');
    applyT(); paintPts();
  }

  /* 右侧：按地域（大区）分组的列表 */
  function regionListHTML(items, openSet) {
    if (!items.length) return '<div class="mk-empty">暂无可定位的报价主体</div>';
    const by = {};
    items.forEach((it) => { (by[it.region] = by[it.region] || []).push(it); });
    return REGION_ORDER.filter((r) => by[r] && by[r].length).map((r) => {
      const list = by[r].slice().sort((a, b) => b.price - a.price);
      const avg = Math.round(list.reduce((a, x) => a + x.price, 0) / list.length);
      const up = list.filter((x) => x.change > 0).length, dn = list.filter((x) => x.change < 0).length;
      const open = openSet.has(r);
      return `<div class="mk-region" data-region="${r}">
        <div class="mk-region-hd" data-toggle="${r}">
          <span class="mk-region-n">${r}</span>
          <span class="mk-region-meta">${list.length} 家 · 均价 <b>${fmt.int(avg)}</b>
            <span class="ld-up">涨 ${up}</span><span class="ld-dn">跌 ${dn}</span><span class="ld-flat">平 ${list.length - up - dn}</span></span>
          <span class="mk-region-go">${open ? '收起' : '展开'}</span>
        </div>
        ${open ? `<table class="tbl mkt-ld">
          <thead><tr><th>主体</th><th class="num">价格</th><th class="num">涨跌</th><th>备注</th><th class="dt">日期</th></tr></thead>
          <tbody>${list.map((it) => `<tr class="ld-row" data-entity="${it.entity}" data-dim="${it.dim}" data-id="${it.id}" data-manual="${it.manual ? '1' : '0'}" title="点击查看该厂日 / 月 / 年走势">
            <td class="ld-place">${it.entity}${it.manual ? '<span class="ld-tag">手动</span>' : ''}</td>
            <td class="num ld-price">${fmt.int(it.price)}</td>
            ${chgCell(it.change)}
            <td class="ld-note">${[it.prov, it.note].filter(Boolean).join(' · ')}</td>
            <td class="dt">${(it.date || '').slice(5).replace('-', '/')}<span class="ld-go">›</span></td>
          </tr>`).join('')}</tbody></table>` : ''}
      </div>`;
    }).join('');
  }

  const openRegions = new Set(['东北', '华北', '华东']);

  /* -------- 深加工：左中国地图（各厂今日价） + 右按地域分组列表 -------- */
  async function renderMill(view) {
    const sRows = await mergeLatest('shandong');
    const sSeries = await mergeSeries('shandong');
    const rRows = await mergeLatest('region');
    const rSeries = await mergeSeries('region');
    const series = Object.assign({}, sSeries, rSeries);
    const rows = sRows.concat(rRows);
    const all = mapItems(rows, series, 'region');
    const sub = curSub.mill || 'all';
    const items = sub === 'all' ? all : all.filter((x) => x.region === sub);
    const locatable = all.length;
    const chips = [['all', '全部']].concat(REGION_ORDER.filter((r) => all.some((x) => x.region === r)).map((r) => [r, r]));
    const body = `
      ${catTabsHTML()}
      <div class="mk-layout">
        <div class="card card-pad">
          <div class="panel-head" style="padding:0 0 10px">
            <div class="panel-title">${icon('map', 16)} 全国玉米深加工 · 今日报价分布</div>
            <span class="panel-sub">共 ${locatable} 家已定位${rows.length > locatable ? `（${rows.length - locatable} 家缺坐标，仅在右侧列表）` : ''}</span>
          </div>
          <div id="mkMap"></div>
          <div style="font-size:11.5px;color:var(--text-3);margin-top:8px;line-height:1.7">气泡为各厂今日价格（元/吨），<b style="color:var(--red)">红涨</b> / <b style="color:var(--green)">绿跌</b> / 灰持平；点击气泡或右侧列表任一行，查看该厂<b>每日 / 每月 / 每年</b>价格折线图。</div>
        </div>
        <div class="card card-pad">
          <div class="panel-head" style="padding:0 0 10px">
            <div class="panel-title">${icon('db', 16)} 按地域划分 · 深加工企业</div>
            ${subTabsHTML('mill', chips, sub, items.length)}
          </div>
          <div class="mk-side" id="mkSide">${regionListHTML(items, openRegions)}</div>
        </div>
      </div>
      ${panel('深加工报价走势对比', trendHead('sd', '选企业'), `<div id="mSDLine"></div>`)}
    `;
    view.innerHTML = headHTML() + tabsHTML() + body;
    drawChinaMap(view.querySelector('#mkMap'), items, (it) => openEntityTrend(view, it.entity, it.dim, it.id, it.manual));
    drawMulti(view.querySelector('#mSDLine'), series, '元/吨', 'sd', '选企业');
    wireCommon(view);
    wireRegions(view, items);
  }

  /* 地域列表：展开收起 + 悬浮联动高亮地图气泡 */
  function wireRegions(view, items) {
    const side = view.querySelector('#mkSide');
    if (!side) return;
    const mapHost = view.querySelector('#mkMap');
    side.querySelectorAll('[data-toggle]').forEach((h) => h.onclick = () => {
      const r = h.dataset.toggle;
      if (openRegions.has(r)) openRegions.delete(r); else openRegions.add(r);
      const cur = curSub.mill || 'all';
      const list = cur === 'all' ? items : items.filter((x) => x.region === cur);
      side.innerHTML = regionListHTML(list, openRegions);
      wireRegions(view, items);
    });
    side.querySelectorAll('.ld-row').forEach((tr) => {
      const ent = tr.dataset.entity;
      tr.onmouseenter = () => { if (mapHost && mapHost.highlight) mapHost.highlight(ent); };
      tr.onmouseleave = () => { if (mapHost && mapHost.highlight) mapHost.highlight(''); };
      tr.onclick = () => openEntityTrend(view, ent, tr.dataset.dim, tr.dataset.id, tr.dataset.manual === '1');
    });
  }

  async function renderVehicles(view) {
    const rows = await mergeLatest('vehicles');
    const series = await mergeSeries('vehicles');
    const body = `
      ${panel('晨间到车明细（当日）', null, tableRows(rows, 'vehicles'))}
      ${panel('到车量走势', trendHead('veh', '选主体'), `<div id="mVLine"></div>`)}
    `;
    view.innerHTML = headHTML() + tabsHTML() + body;
    drawMulti(view.querySelector('#mVLine'), series, '辆', 'veh', '选主体');
    wireCommon(view);
  }

  async function renderPort(view) {
    const rowsAll = await mergeLatest('port');
    const series = await mergeSeries('port');
    const all = mapItems(rowsAll, series, 'port');
    const sub = curSub.port || 'all';
    const groups = [['all', '全部']].concat(REGION_ORDER.filter((r) => all.some((x) => x.region === r)).map((r) => [r, r]));
    if (!groups.some((g) => g[0] === sub)) sub = curSub.port = 'all';
    const items = sub === 'all' ? all : all.filter((x) => x.region === sub);
    const body = `
      ${catTabsHTML()}
      <div class="mk-layout">
        <div class="card card-pad">
          <div class="panel-head" style="padding:0 0 10px">
            <div class="panel-title">${icon('map', 16)} 全国港口玉米 · 今日报价分布</div>
            <span class="panel-sub">共 ${all.length} 个港口已定位</span>
          </div>
          <div id="mkMap"></div>
        </div>
        <div class="card card-pad">
          <div class="panel-head" style="padding:0 0 10px">
            <div class="panel-title">${icon('db', 16)} 按地域划分 · 港口</div>
            ${subTabsHTML('port', groups, sub, items.length)}
          </div>
          <div class="mk-side" id="mkSide">${regionListHTML(items, openRegions)}</div>
        </div>
      </div>
      ${panel('港口报价走势', trendHead('port', '选港口'), `<div id="mPLine"></div>`)}
    `;
    view.innerHTML = headHTML() + tabsHTML() + body;
    drawChinaMap(view.querySelector('#mkMap'), items, (it) => openEntityTrend(view, it.entity, it.dim, it.id, it.manual));
    drawMulti(view.querySelector('#mPLine'), series, '元/吨', 'port', '选港口');
    wireCommon(view);
    wireRegions(view, items);
  }

  async function renderFutures(view) {
    const fRows = await mergeLatest('futures');
    const fSeries = await mergeSeries('futures');
    const body = `
      ${panel('期货明细（当日）', null, tableRows(fRows, 'futures'))}
      ${panel('期货盘面走势', trendHead('fut', '选合约'), `<div id="mFLine"></div>`)}
    `;
    view.innerHTML = headHTML() + tabsHTML() + body;
    drawMulti(view.querySelector('#mFLine'), fSeries, '元/吨', 'fut', '选合约');
    wireCommon(view);
  }

  function drawLine(container, series, entity) {
    const arr = series[entity] || [];
    if (!arr.length) { container.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-3)">该主体暂无历史数据</div>'; return; }
    const labels = arr.map((p) => p.date.slice(5));
    window.charts.lineChart(container, { labels, series: [{ name: entity, color: PALETTE[0], data: arr.map((p) => p.price) }], unit: '元/吨', height: 230 });
  }

  // 期货等多序列：对缺失日期做前向/后向填充，避免折线出现 NaN 断点
  function fillSeries(points, labels) {
    const byDate = {}; points.forEach((p) => { byDate[p.date] = p.price; });
    const raw = labels.map((d) => (d in byDate ? byDate[d] : null));
    const out = raw.slice();
    let last = null;
    for (let i = 0; i < raw.length; i++) { if (raw[i] != null) last = raw[i]; if (out[i] == null) out[i] = last != null ? last : 0; }
    let nxt = null;
    for (let i = raw.length - 1; i >= 0; i--) { if (raw[i] != null) nxt = raw[i]; else out[i] = nxt != null ? nxt : 0; }
    return out;
  }

  /* -------- 公共交互 -------- */
  function wireCommon(view) {
    view.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { curTab = b.dataset.tab; render(view); });
    view.querySelectorAll('[data-sub]').forEach((b) => b.onclick = () => { curSub[b.dataset.key] = b.dataset.sub; render(view); });
    view.querySelectorAll('.ld-row').forEach((tr) => tr.onclick = () => {
      openEntityTrend(view, tr.dataset.entity, tr.dataset.dim, tr.dataset.id, tr.dataset.manual === '1');
    });
    view.querySelectorAll('[data-period]').forEach((s) => s.onchange = (e) => { curPeriod = e.target.value; render(view, { silentAuto: true }); });
    const setFeedBtn = view.querySelector('#mSetFeed');
    if (setFeedBtn) setFeedBtn.onclick = () => openFeedModal(view);
    const autoBtn = view.querySelector('#mAuto');
    if (autoBtn) autoBtn.onclick = () => { const v = !autoOn(); setAutoOn(v); toast(v ? '已开启自动抓取：打开页面即自动更新，数据常驻后端' : '已关闭自动抓取（仍可手动点「立即抓取」）', v ? 'ok' : 'warn'); render(view); };
    const refresh = view.querySelector('#mRefresh');
    if (refresh) refresh.onclick = async () => {
      refresh.disabled = true; const old = refresh.innerHTML; refresh.innerHTML = '抓取中…';
      try {
        await fetch(resolveFeed() + '/api/refresh?force=1', { cache: 'no-store' });
        SERIES_CACHE = {}; const ok = await pullAuto(true);
        toast(ok ? '已抓取最新行情' : '抓取失败，请稍后重试', ok ? 'ok' : 'warn');
      } catch (e) { toast('抓取失败：' + e.message, 'err'); }
      refresh.disabled = false; refresh.innerHTML = old; await render(view, { silentAuto: true });
    };
    const parse = view.querySelector('#mParse');
    if (parse) parse.onclick = () => openParseModal(view);
    const add = view.querySelector('#mAdd');
    if (add) add.onclick = () => openEditModal(view, null);
    const csv = view.querySelector('#mCsv');
    if (csv) csv.onclick = exportCurrentCSV;
    view.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => openEditModal(view, b.dataset.edit));
    view.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
      const id = b.dataset.del;
      confirmDialog('删除记录', '确定删除这条手动录入的行情记录吗？', async () => { await api.marketDelete(id); toast('已删除', 'ok'); await render(view); });
    });
  }

  /* 打开页面时的自动补抓：后端仅在数据过期时才真抓，抓到后静默重绘 */
  let autoBusy = false;
  async function kickAutoRefresh(view) {
    if (!autoOn() || autoBusy) return;
    if (!isStale()) return;                      // 数据仍新鲜 → 不打扰源站
    autoBusy = true;
    try {
      const r = await fetch(resolveFeed() + '/api/refresh', { cache: 'no-store' });
      const j = await r.json().catch(() => ({}));
      SERIES_CACHE = {};
      await pullAuto(true);
      if (!j.skipped) await render(view, { silentAuto: true });
    } catch (e) { /* 静默失败：保留已有数据 */ }
    finally { autoBusy = false; }
  }

  async function render(view, opts) {
    // 每次渲染都先拉取后端最新行情，避免停留在 localStorage 的旧缓存（否则在缓存未过期前看不到新抓取的数据）
    await pullAuto(true);
    if (curTab === 'mill' || curTab === 'sdreg') await renderMill(view);
    else if (curTab === 'vehicles') await renderVehicles(view);
    else if (curTab === 'port') await renderPort(view);
    else await renderFutures(view);
    view.scrollTop = 0;
    if (!opts || !opts.silentAuto) kickAutoRefresh(view);
  }

  /* -------- 弹窗：数据源设置 -------- */
  function openFeedModal(view) {
    const feed = getFeed();
    const m = modal({
      title: '行情数据源设置', icon: 'gear',
      body: `<div style="font-size:12.5px;color:var(--text-2);line-height:1.7;margin-bottom:10px">
        填写你部署的「玉米行情后端」地址。本站点已内置同源数据源（后端自动抓取并一并托管前端），<b>留空即可直接使用</b>。<br>
        若想接自有/独立的后端实例，填入其地址并保存（会做连通性测试）。部署与接口说明见项目 <code>server/README.md</code>。</div>
        <div class="form-row"><label>后端地址</label><input name="feed" class="inp" placeholder="https://xxxx.cloudstudio.app" value="${feed}"></div>
        <div id="feedTest" style="font-size:12px;color:var(--text-2);margin-top:6px"></div>`,
      foot: (() => { const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:10px;justify-content:flex-end';
        f.innerHTML = `<button class="btn btn-ghost" data-t="cancel">取消</button><button class="btn btn-primary" data-t="ok">保存</button>`;
        f.querySelector('[data-t="ok"]').onclick = async () => {
          const v = formData(m.body).feed.trim().replace(/\/+$/, '');
          if (v) {
            const t = m.body.querySelector('#feedTest'); t.textContent = '连接测试…';
            try { const r = await fetch(v + '/api/health', { cache: 'no-store' }); const j = await r.json(); if (!j.ok) throw new Error('后端返回异常'); t.style.color = 'var(--green)'; t.textContent = '✓ 连接成功'; }
            catch (e) { t.style.color = 'var(--red)'; t.textContent = '✕ 无法连接：' + e.message + '（仍会保存，部署后可再测）'; }
          }
          setFeed(v); m.close(); await render(view);
        };
        f.querySelector('[data-t="cancel"]').onclick = () => m.close();
        return f; })()
    });
  }

  /* -------- 弹窗：粘贴日报链接解析 -------- */
  function openParseModal(view) {
    const feed = resolveFeed();
    const m = modal({
      title: '粘贴行情日报链接', icon: 'download',
      body: `<div style="font-size:12.5px;color:var(--text-2);line-height:1.7;margin-bottom:10px">
        把粮食价格网（enongzi.com）的「玉米价格涨跌表」文章链接粘进来，后端会代抓并解析出<b>各家深加工收购价 + 晨间到车量</b>自动入库。<br>示例：<code>https://www.enongzi.com/news/details?id=xxxx</code></div>
        <div class="form-row"><label>文章链接</label><input name="url" class="inp" placeholder="https://www.enongzi.com/news/details?id=..."></div>
        <div id="parseMsg" style="font-size:12px;color:var(--text-2);margin-top:6px"></div>`,
      foot: (() => { const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:10px;justify-content:flex-end';
        f.innerHTML = `<button class="btn btn-ghost" data-t="cancel">取消</button><button class="btn btn-primary" data-t="ok">解析入库</button>`;
        f.querySelector('[data-t="ok"]').onclick = async () => {
          const url = formData(m.body).url.trim();
          if (!url) return;
          const msg = m.body.querySelector('#parseMsg'); msg.textContent = '解析中…'; msg.style.color = 'var(--text-2)';
          try {
            const r = await fetch(feed + '/api/parse', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
            const j = await r.json();
            if (!j.ok) throw new Error(j.error || '解析失败');
            msg.style.color = 'var(--green)'; msg.textContent = `✓ 已入库：山东 ${j.shandong} 家 / 外地 ${j.region} 家 / 到车 ${j.vehicles} 台（${j.date}）`;
            setTimeout(async () => { m.close(); AUTO = { quotes: {}, fetchedAt: AUTO.fetchedAt }; SERIES_CACHE = {}; await pullAuto(); await render(view); }, 900);
          } catch (e) { msg.style.color = 'var(--red)'; msg.textContent = '✕ ' + e.message; }
        };
        f.querySelector('[data-t="cancel"]').onclick = () => m.close();
        return f; })()
    });
  }

  /* -------- 弹窗：新增/编辑手动记录 -------- */
  const DIM_OPTIONS = [['shandong', '山东深加工'], ['vehicles', '晨间到车量'], ['port', '港口价格'], ['region', '各地深加工'], ['futures', '期货盘面']];
  async function openEditModal(view, id) {
    const list = await api.marketList();
    const rec = id ? list.find((r) => r.id === id) : null;
    const unitByDim = { shandong: '元/吨', vehicles: '辆', port: '元/吨', region: '元/吨', futures: '元/吨' };
    const m = modal({
      title: rec ? '编辑行情记录' : '新增行情记录', icon: 'edit',
      body: `<div class="form-row"><label>维度</label><select name="dim" class="inp">${DIM_OPTIONS.map(([v, n]) => `<option value="${v}" ${rec && rec.dim === v ? 'selected' : ''}>${n}</option>`).join('')}</select></div>
        <div class="form-row"><label>日期</label><input name="date" class="inp" type="date" value="${rec ? rec.date : new Date().toISOString().slice(0, 10)}"></div>
        <div class="form-row"><label>主体名称</label><input name="entity" class="inp" placeholder="如：潍坊英轩 / 锦州港 / 山东深加工晨间到车" value="${rec ? rec.entity : ''}"></div>
        <div class="form-row"><label>数值</label><input name="price" class="inp" type="number" step="0.01" placeholder="价格(元/吨) 或 到车量(辆)" value="${rec ? rec.price : ''}"></div>
        <div class="form-row"><label>涨跌</label><input name="change" class="inp" type="number" step="0.01" placeholder="相对前日的变动，可空" value="${rec ? rec.change : ''}"></div>
        <div class="form-row"><label>单位</label><input name="unit" class="inp" value="${rec ? rec.unit : '元/吨'}"></div>
        <div class="form-row"><label>备注</label><input name="note" class="inp" value="${rec ? rec.note : ''}"></div>`,
      foot: (() => { const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:10px;justify-content:flex-end';
        f.innerHTML = `<button class="btn btn-ghost" data-t="cancel">取消</button><button class="btn btn-primary" data-t="ok">保存</button>`;
        f.querySelector('[data-t="ok"]').onclick = async () => {
          const o = formData(m.body);
          try { await api.marketSave(rec ? { id: rec.id, ...o } : o); toast('已保存', 'ok'); m.close(); await render(view); }
          catch (e) { toast(e.message, 'err'); }
        };
        f.querySelector('[data-t="cancel"]').onclick = () => m.close();
        return f; })()
    });
  }

  /* -------- 导出 CSV -------- */
  async function exportCurrentCSV() {
    const dimMap = { shandong: 'shandong', vehicles: 'vehicles', port: 'port', mix: null };
    const dims = curTab === 'sdreg' ? ['shandong', 'region'] : [curTab];
    const rows = [];
    for (const d of dims) { const latest = await mergeLatest(d); (latest || []).forEach((r) => rows.push([r.date, DIMS[d] ? DIMS[d].name : d, r.entity, r.price, r.change, r.unit, r.src || r.source || ''])); }
    if (!rows.length) { toast('没有可导出的数据', 'warn'); return; }
    exportCSV(`玉米行情_${curTab}_${new Date().toISOString().slice(0, 10)}.csv`, [['日期', '维度', '主体', '数值', '涨跌', '单位', '来源'], ...rows]);
    toast('已导出 CSV', 'ok');
  }

  /* 进入页面：先静默拉一次（后端数据常驻，通常立刻有内容），再渲染 */
  window.pages = window.pages || {};
  window.pages.market = async function (view) { await pullAuto(true); await render(view); };

  /* 注入少量样式 */
  if (!document.getElementById('mkt-style')) {
    const s = document.createElement('style'); s.id = 'mkt-style';
    s.textContent = `.form-row{display:flex;align-items:center;gap:10px;margin-bottom:11px}.form-row label{width:74px;font-size:13px;color:var(--text-2);flex-shrink:0}.inp{flex:1;padding:7px 10px;border:1px solid var(--border);border-radius:7px;font-size:13.5px;background:#fff}.tag-manual{font-size:11px;color:#fff;background:var(--primary);padding:1px 7px;border-radius:9px}.mkt-tabs .chip{cursor:pointer}.mkt-pick{display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;cursor:pointer;font-size:13px;color:var(--text)}.mkt-pick:hover{background:var(--border-2,#f3f4f6)}.mkt-pick input{width:15px;height:15px;flex-shrink:0}.mkt-pick span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mkt-pick b{font-weight:700;font-size:12.5px;color:var(--text-2)}
.mkt-cat{display:flex;align-items:center;gap:16px;flex-wrap:wrap;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--border-2)}
.mkt-cat-on{font-size:15px;font-weight:800;color:var(--text);border-bottom:2px solid var(--primary);padding-bottom:3px}
.mkt-cat-off{font-size:13px;color:var(--text-3);cursor:not-allowed}
.mkt-cat-tip{font-size:11.5px;color:var(--text-3)}
.mkt-sub{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mkt-sub .chip{cursor:pointer;font-size:12px;padding:3px 10px}
.mkt-sub-n{font-size:11.5px;color:var(--text-3);margin-left:2px}
.mkt-sum{display:flex;align-items:center;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--text-2);padding:6px 2px 8px}
.mkt-sum b{color:var(--text);font-weight:700}
.mkt-sum i{font-style:normal;color:var(--text-3);font-size:11.5px}
table.mkt-ld{width:100%;border-collapse:collapse;font-size:13px}
table.mkt-ld th{font-size:12px;font-weight:600;color:var(--text-3);text-align:left;padding:8px 12px;border-bottom:1px solid var(--border)}
table.mkt-ld td{padding:9px 12px;border-bottom:1px solid var(--border-2);white-space:nowrap}
table.mkt-ld .num{text-align:right;font-variant-numeric:tabular-nums}
table.mkt-ld .dt{text-align:right;color:var(--text-3);font-size:12px;width:78px}
table.mkt-ld tbody tr{cursor:pointer}
table.mkt-ld tbody tr:hover{background:var(--border-2,#f6f7f9)}
.ld-price{font-weight:800;font-size:14.5px;color:var(--text)}
.ld-place{font-weight:600;color:var(--text)}
.ld-note{color:var(--text-2);font-size:12.5px}
.ld-up{color:var(--red);font-variant-numeric:tabular-nums;text-align:right;font-weight:600}
.ld-dn{color:var(--green);font-variant-numeric:tabular-nums;text-align:right;font-weight:600}
.ld-flat{color:var(--text-3);font-variant-numeric:tabular-nums;text-align:right}
.mkt-sum .ld-up,.mkt-sum .ld-dn,.mkt-sum .ld-flat{text-align:left;font-weight:600}
.ld-go{margin-left:5px;color:var(--text-3);font-size:13px}
.ld-tag{font-size:10.5px;color:var(--primary);border:1px solid var(--primary);border-radius:8px;padding:0 5px;margin-left:6px;font-weight:500}
.mk-layout{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:14px;align-items:start}
@media (max-width:1180px){.mk-layout{grid-template-columns:1fr}}
.mk-map-wrap{position:relative;background:linear-gradient(180deg,#f8fafc,#eef2f7);border:1px solid var(--border);border-radius:10px;overflow:hidden}
.mk-map-tools{display:flex;align-items:center;gap:6px;padding:7px 10px;border-bottom:1px solid var(--border);background:#fff;flex-wrap:wrap}
.mk-map-tools .btn{min-width:28px;height:26px;padding:0 8px;font-size:13px;line-height:1;display:inline-flex;align-items:center;justify-content:center}
.mk-legend{margin-left:auto;display:flex;align-items:center;gap:10px;font-size:11.5px;color:var(--text-2)}
.mk-legend i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px;vertical-align:middle}
.mk-legend .u{background:#dc2626}.mk-legend .d{background:#16a34a}.mk-legend .f{background:#94a3b8}
.mk-map{display:block;width:100%;height:auto;touch-action:none;cursor:grab}
.mk-map.dragging{cursor:grabbing}
.mk-prov{fill:#e8edf4;stroke:#c9d3e0;stroke-width:.7;vector-effect:non-scaling-stroke}
.mk-prov.has-data{fill:#dbeafe}
.mk-prov:hover{fill:#cfe0f8}
.mk-dot{cursor:pointer}
.mk-dot circle{stroke:#fff;stroke-width:1.2}
.mk-lab{font-size:10.5px;font-weight:700;font-family:ui-monospace,Menlo,Consolas,monospace;pointer-events:none}
.mk-lab-bg{fill:#fff;stroke:#d6dee8;stroke-width:.8;rx:3}
.mk-dot.on circle{stroke:#0f172a;stroke-width:2}
.mk-tip{position:absolute;z-index:9;pointer-events:none;background:rgba(17,24,39,.94);color:#fff;border-radius:7px;padding:7px 10px;font-size:12px;line-height:1.6;white-space:nowrap;box-shadow:0 8px 20px rgba(15,23,42,.3);opacity:0;transition:opacity .12s}
.mk-tip.on{opacity:1}
.mk-tip b{font-size:13px}
.mk-tip .u{color:#fca5a5}.mk-tip .d{color:#86efac}.mk-tip .f{color:#cbd5e1}
.mk-side{display:flex;flex-direction:column;gap:10px;max-height:640px;overflow:auto}
.mk-region{border:1px solid var(--border);border-radius:10px;overflow:hidden;background:#fff}
.mk-region-hd{display:flex;align-items:center;gap:8px;padding:9px 12px;background:var(--bg-2,#f6f7f9);cursor:pointer;flex-wrap:wrap}
.mk-region-n{font-size:13.5px;font-weight:800;color:var(--text)}
.mk-region-meta{font-size:11.5px;color:var(--text-2);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.mk-region-meta b{color:var(--text)}
.mk-region-go{margin-left:auto;font-size:11.5px;color:var(--text-3)}
.mk-region table{margin:0}
.mk-region table td:first-child{padding-left:12px}
.mk-empty{padding:22px;text-align:center;color:var(--text-3);font-size:13px}
.mk-per{display:inline-flex;border:1px solid var(--border);border-radius:7px;overflow:hidden}
.mk-per button{border:0;background:#fff;padding:4px 12px;font-size:12.5px;color:var(--text-2);cursor:pointer}
.mk-per button+button{border-left:1px solid var(--border)}
.mk-per button.on{background:var(--primary);color:#fff;font-weight:700}`;
    document.head.appendChild(s);
  }
})(window);
