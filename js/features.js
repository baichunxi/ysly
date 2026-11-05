/* ============================================================
 * features.js — 功能中心（推荐 · 点选安装 · 即时生效）
 * ------------------------------------------------------------
 * - 面向「烘干 / 仓储 / 贸易」业务场景
 *   提供可点选安装的扩展功能；安装后出现在侧边栏「我的功能」，
 *   部分功能带看板挂件。
 * - 「合同管理 / 客户对账单 / 每日收付款」为内置业务功能（BUILTIN），固定在
 *   侧边栏「业务管理」组，免安装直接打开，不在安装列表内。
 * - 安装状态与运行时数据持久化在 store 的 db.features（随备份/恢复）。
 * ============================================================ */
(function (window) {
  'use strict';
  const { api } = window.store;
  const { icon, toast, modal, confirmDialog, fmt, formData, exportCSV } = window.ui;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.prototype.slice.call((r || document).querySelectorAll(s));
  const rnd = (a, b, d = 2) => { const v = a + Math.random() * (b - a); return d === 0 ? Math.round(v) : Math.round(v * 10 ** d) / 10 ** d; };
  const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  /* ---------- 分类元数据 ---------- */
  const CATS = {
    '烘干': { color: '#f97316' },
    '仓储': { color: '#0ea5e9' },
    '贸易': { color: '#8b5cf6' },
    '效率工具': { color: '#64748b' }
  };

  /* ---------- 状态 ---------- */
  let state = { installed: [], pinned: [], data: {} };
  const listeners = [];
  let centerRedraw = null; // 功能中心页面重绘回调（状态变化时自动刷新）
  async function loadState() {
    state = await api.features();
    // 清理已下架功能的安装残留（合同管理 / 客户对账单已内置到侧边栏「业务管理」）
    const valid = (id) => LIST.some((f) => f.id === id);
    if (state.installed.some((id) => !valid(id)) || state.pinned.some((id) => !valid(id))) {
      state.installed = state.installed.filter(valid);
      state.pinned = state.pinned.filter(valid);
      await api.featureSave(state);
    }
    emit();
  }
  function emit() {
    listeners.forEach((cb) => { try { cb(); } catch (e) { console.error(e); } });
    if (centerRedraw) { try { centerRedraw(); } catch (e) { console.error(e); } }
  }
  async function saveState() { await api.featureSave(state); emit(); }
  function data(key, initFn) {
    if (state.data[key] == null) state.data[key] = initFn ? initFn() : null;
    return state.data[key];
  }
  const isInstalled = (id) => state.installed.indexOf(id) >= 0;

  /* ---------- 迷你 SVG 工具 ---------- */
  function spark(vals, w, h, color) {
    const min = Math.min.apply(null, vals), max = Math.max.apply(null, vals), r = (max - min) || 1;
    const pts = vals.map((v, i) => `${(i / (vals.length - 1) * w).toFixed(1)},${(h - 3 - ((v - min) / r) * (h - 8)).toFixed(1)}`).join(' ');
    return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linejoin="round"/></svg>`;
  }
  const badge = (t, c) => `<span class="badge ${c || 'b-gray'}">${t}</span>`;
  function kv(label, value, extra) {
    return `<div class="fp-kv"><span>${label}</span><b>${value}${extra ? ' ' + extra : ''}</b></div>`;
  }
  function emptyRow(text, colspan) {
    return `<tr><td colspan="${colspan || 5}" style="text-align:center;color:var(--text-3);padding:22px">${text}</td></tr>`;
  }

  /* ============================================================
   * 功能面板实现（el 为模态框内容容器）
   * ============================================================ */

  /* ---- 1. 烘干在线监测 ---- */
  async function panelDryer(el) {
    const towers = data('dryers', () => [1, 2, 3, 4, 5].map((i) => ({
      id: 'DR-0' + i, name: i + '号烘干塔', status: i <= 3 ? 'running' : 'standby',
      temp: 118 + i * 7, inM: 25 + rnd(0, 2, 1), outM: 13.8 + rnd(0, 0.8, 1), rate: 2.6 + i * 0.15
    })));
    const series = data('dryerSeries', () => ({}));
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">实时监测各烘干塔运行状态与热风温度，支持远程启停与温度曲线查看。</div>
        <div class="fp-grid4">
          ${towers.map((t) => `
            <div class="fp-tower st-${t.status}">
              <div class="fp-tower-head"><b>${t.name}</b>${badge(t.status === 'running' ? '运行中' : t.status === 'fault' ? '故障' : '待机', t.status === 'running' ? 'b-green' : t.status === 'fault' ? 'b-red' : 'b-gray')}</div>
              <div class="fp-tower-body">
                ${kv('热风温度', t.temp.toFixed(0) + ' ℃')}
                ${kv('进料水分', t.inM.toFixed(1) + ' %')}
                ${kv('出料水分', t.outM.toFixed(1) + ' %')}
                ${kv('降水速率', t.rate.toFixed(2) + ' %/h')}
              </div>
              <div class="fp-tower-foot">
                ${t.status === 'running'
                  ? `<button class="btn btn-sm btn-ghost" data-t="${t.id}" data-a="stop">停机</button>`
                  : `<button class="btn btn-sm btn-primary" data-t="${t.id}" data-a="start">启动</button>`}
                <button class="btn btn-sm btn-ghost" data-t="${t.id}" data-a="curve">温度曲线</button>
              </div>
            </div>`).join('')}
        </div>
        <div class="card card-pad" style="margin-top:12px">
          <div class="panel-head" style="padding:0 0 8px;border:none">
            <div class="panel-title">${icon('chart', 15)}<span id="curveTitle">热风温度曲线</span></div>
            <span class="panel-sub">近 24 次采样</span>
          </div>
          <div id="curveBody"></div>
        </div>
        <div style="margin-top:12px;display:flex;gap:8px">
          <button class="btn btn-ghost" id="dAllStop">全部停机</button>
          <button class="btn btn-ghost" id="dRefresh">${icon('refresh', 13)} 刷新数据</button>
        </div>`;
      drawCurve(towers[0]);
      $$('[data-a]', el).forEach((b) => b.onclick = async () => {
        const t = towers.find((x) => x.id === b.dataset.t);
        if (b.dataset.a === 'start') { t.status = 'running'; t.temp = rnd(122, 148, 0); toast(t.name + ' 已启动'); }
        if (b.dataset.a === 'stop') { t.status = 'standby'; t.temp = rnd(28, 45, 0); toast(t.name + ' 已停机', 'warn'); }
        if (b.dataset.a === 'curve') { drawCurve(t); return; }
        await saveState(); draw();
      });
      $('#dAllStop', el).onclick = async () => {
        towers.forEach((t) => { if (t.status === 'running') { t.status = 'standby'; t.temp = rnd(28, 45, 0); } });
        await saveState(); draw(); toast('已全部停机', 'warn');
      };
      $('#dRefresh', el).onclick = async () => {
        towers.forEach((t) => { if (t.status === 'running') { t.temp = Math.max(100, Math.min(165, t.temp + rnd(-6, 6, 1))); t.outM = Math.max(12, t.outM + rnd(-0.3, 0.3, 1)); } });
        await saveState(); draw(); toast('数据已刷新', 'info');
      };
    }
    function drawCurve(t) {
      if (!series[t.id]) series[t.id] = Array.from({ length: 24 }, (_, i) => Math.round(t.temp + Math.sin(i / 3) * 6 + rnd(-3, 3, 1)));
      const s = series[t.id];
      $('#curveTitle', el).textContent = `${t.name} · 当前 ${t.temp.toFixed(0)}℃`;
      $('#curveBody', el).innerHTML = `<div style="display:flex;align-items:flex-end;gap:14px;flex-wrap:wrap">
        ${spark(s, 260, 64, CATS['烘干'].color)}
        <div style="font-size:12.5px;color:var(--text-2);line-height:2">
          <div>最高 <b style="color:var(--text)">${Math.max.apply(null, s).toFixed(0)} ℃</b></div>
          <div>最低 <b style="color:var(--text)">${Math.min.apply(null, s).toFixed(0)} ℃</b></div>
          <div>均值 <b style="color:var(--text)">${(s.reduce((a, b) => a + b, 0) / s.length).toFixed(1)} ℃</b></div>
        </div></div>`;
    }
    draw();
  }

  /* ---- 2. 烘干预约排班 ---- */
  async function panelDryerBooking(el) {
    const list = data('bookings', () => []);
    const towers = ['DR-01', 'DR-02', 'DR-03', 'DR-04', 'DR-05'];
    const slots = ['上午 8-12', '下午 13-17', '夜间 18-22'];
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">按「塔号 + 日期 + 时段」预约烘干能力，避免排队冲突；支持开始烘干、完成与取消。</div>
        <div class="form-grid">
          <div class="form-item"><label>车牌<span class="req">*</span></label><input name="plate" placeholder="如 鲁C12345"></div>
          <div class="form-item"><label>货主</label><input name="owner" placeholder="售粮人 / 单位"></div>
          <div class="form-item"><label>吨数<span class="req">*</span></label><input name="tons" type="number" step="0.1" placeholder="待烘干吨数"></div>
          <div class="form-item"><label>日期</label><input name="date" type="date" value="${window.store.today()}"></div>
          <div class="form-item"><label>时段</label><select name="slot">${slots.map((s) => `<option>${s}</option>`).join('')}</select></div>
          <div class="form-item"><label>烘干塔</label><select name="tower">${towers.map((t) => `<option>${t}</option>`).join('')}</select></div>
        </div>
        <div style="margin:10px 0 14px"><button class="btn btn-primary" id="bkAdd">${icon('plus', 13)} 添加预约</button></div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>批次</th><th>车牌 / 货主</th><th class="num">吨数</th><th>日期 · 时段</th><th>塔号</th><th>状态</th><th style="width:150px">操作</th></tr></thead>
          <tbody id="bkBody"></tbody>
        </table></div>`;
      const body = $('#bkBody', el);
      body.innerHTML = list.length ? list.map((b) => `
        <tr>
          <td class="num">${b.batch}</td>
          <td><b>${b.plate}</b><div style="font-size:12px;color:var(--text-3)">${b.owner || '-'}</div></td>
          <td class="num">${fmt.num(b.tons, 1)}</td>
          <td class="num">${b.date} ${b.slot}</td>
          <td class="num">${b.tower}</td>
          <td>${badge(b.status, b.status === '待烘干' ? 'b-blue' : b.status === '烘干中' ? 'b-amber' : b.status === '已完成' ? 'b-green' : 'b-red')}</td>
          <td>${b.status === '待烘干' ? `<button class="btn-link" data-id="${b.id}" data-a="run">开始</button> ` : ''}
              ${b.status === '烘干中' ? `<button class="btn-link" data-id="${b.id}" data-a="done">完成</button> ` : ''}
              ${b.status !== '已完成' && b.status !== '已取消' ? `<button class="btn-link danger" data-id="${b.id}" data-a="cancel">取消</button>` : ''}</td>
        </tr>`).join('') : emptyRow('暂无预约，先添加一条排班', 7);
      $('#bkAdd', el).onclick = async () => {
        const d = formData(el);
        if (!d.plate || !d.tons) return toast('请填写车牌与吨数', 'warn');
        const dup = list.find((b) => b.tower === d.tower && b.date === d.date && b.slot === d.slot && b.status !== '已取消');
        if (dup) return toast(`冲突：${d.tower} 在该时段已有预约（${dup.batch}）`, 'err');
        list.unshift({ id: uid('BK'), batch: 'BK' + String(list.length + 1).padStart(3, '0'), plate: d.plate, owner: d.owner, tons: +d.tons, date: d.date, slot: d.slot, tower: d.tower, status: '待烘干' });
        await saveState(); draw(); toast('预约已添加');
      };
      $$('[data-a]', body).forEach((b) => b.onclick = async () => {
        const b0 = list.find((x) => x.id === b.dataset.id);
        b0.status = b.dataset.a === 'run' ? '烘干中' : b.dataset.a === 'done' ? '已完成' : '已取消';
        await saveState(); draw(); toast('预约状态 → ' + b0.status, 'info');
      });
    }
    draw();
  }

  /* ---- 3. 烘干成本核算 ---- */
  async function panelDryerCost(el) {
    const list = data('costs', () => []);
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">按批次核算烘干成本：电费 = 吨数 × 耗电度数 × 电价，再加人工与其他费用，自动得出单吨成本。</div>
        <div class="form-grid">
          <div class="form-item"><label>批次号</label><input name="batch" value="PC${String(list.length + 1).padStart(3, '0')}"></div>
          <div class="form-item"><label>烘干吨数<span class="req">*</span></label><input name="tons" type="number" step="0.1" placeholder="如 30"></div>
          <div class="form-item"><label>耗电（度/吨）</label><input name="power" type="number" step="1" value="55"></div>
          <div class="form-item"><label>电价（元/度）</label><input name="pprice" type="number" step="0.01" value="0.65"></div>
          <div class="form-item"><label>人工费（元）</label><input name="labor" type="number" step="1" value="800"></div>
          <div class="form-item"><label>其他费用（元）</label><input name="other" type="number" step="1" value="0"></div>
        </div>
        <div style="margin:10px 0 14px"><button class="btn btn-primary" id="costAdd">${icon('plus', 13)} 录入并核算</button></div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>批次</th><th class="num">吨数</th><th class="num">电费</th><th class="num">人工</th><th class="num">其他</th><th class="num">总成本</th><th class="num">单吨成本</th></tr></thead>
          <tbody id="costBody"></tbody>
        </table></div>`;
      const body = $('#costBody', el);
      body.innerHTML = list.length ? list.map((c) => `
        <tr><td class="num">${c.batch}</td><td class="num">${fmt.num(c.tons, 1)}</td>
        <td class="num">${fmt.money(c.powerCost)}</td><td class="num">${fmt.money(c.labor)}</td>
        <td class="num">${fmt.money(c.other)}</td><td class="num"><b>${fmt.money(c.total)}</b></td>
        <td class="num"><b style="color:var(--primary)">${fmt.money(c.unit)}</b></td></tr>`).join('')
        + `<tr style="background:var(--bg-2)"><td><b>合计</b></td><td class="num"><b>${fmt.num(list.reduce((s, c) => s + c.tons, 0), 1)}</b></td>
           <td class="num" colspan="3"></td><td class="num"><b>${fmt.money(list.reduce((s, c) => s + c.total, 0))}</b></td>
           <td class="num"><b>${fmt.money(list.reduce((s, c) => s + c.total, 0) / Math.max(0.001, list.reduce((s, c) => s + c.tons, 0)))}</b></td></tr>`
        : emptyRow('暂无核算记录', 7);
      $('#costAdd', el).onclick = async () => {
        const d = formData(el);
        if (!d.tons || +d.tons <= 0) return toast('请填写烘干吨数', 'warn');
        const powerCost = Math.round(+d.tons * d.power * d.pprice * 100) / 100;
        const total = Math.round((powerCost + +d.labor + +d.other) * 100) / 100;
        list.unshift({ id: uid('PC'), batch: d.batch || 'PC', tons: +d.tons, powerCost, labor: +d.labor, other: +d.other, total, unit: Math.round(total / +d.tons * 100) / 100 });
        await saveState(); draw(); toast('核算完成，单吨成本 ' + fmt.money(list[0].unit));
      };
    }
    draw();
  }

  /* ---- 4. 库存一览（含看板挂件） ---- */
  async function panelStockAlert(el) {
    let positions = [], inv = {}, fin = {};
    positions = await api.positions(); inv = await api.inventory(); fin = await api.positionFinance();
    function draw() {
      const rows = positions.map((p) => {
        const cur = inv[p.id] || 0;
        const cap = (fin[p.id] || {}).tons || 0;   // 仓容 = 累计入库吨数
        return { p, cur, cap };
      }).sort((a, b) => b.cur - a.cur);
      el.innerHTML = `
        <div class="fp-desc">各货位实时库存与仓容（累计入库吨数）一览，便于掌握在库规模与周转情况。</div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>货位</th><th class="num">库存(吨)</th><th class="num">仓容(吨)</th></tr></thead>
          <tbody>${rows.map((r) => `
            <tr>
              <td><b>${r.p.name}</b><div style="font-size:12px;color:var(--text-3)">${r.p.id}</div></td>
              <td class="num">${fmt.num(r.cur, 0)}</td>
              <td class="num">${fmt.num(r.cap, 0)}</td>
            </tr>`).join('') || '<tr><td colspan="3" class="empty">暂无货位</td></tr>'}</tbody>
        </table></div>`;
    }
    draw();
  }
  function widgetStockAlert(el) {
    return (async () => {
      const positions = await api.positions(); const inv = await api.inventory(); const fin = await api.positionFinance();
      const rows = positions.map((p) => ({ p, cur: inv[p.id] || 0, cap: (fin[p.id] || {}).tons || 0 }))
        .sort((a, b) => b.cur - a.cur).slice(0, 4);
      el.innerHTML = rows.length ? rows.map((r) => `
        <div class="w-row">
          <span class="w-name">${r.p.name}</span>
          <span class="w-val">库存 ${fmt.num(r.cur, 0)} / 仓容 ${fmt.num(r.cap, 0)} 吨</span>
        </div>`).join('') : '<div class="w-empty">暂无货位</div>';
    })();
  }

  /* ---- 5. 粮情巡检记录 ---- */
  async function panelInspect(el) {
    const list = data('inspections', () => []);
    const positions = await api.positions();
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">按货位记录粮温、水分与虫害情况，形成可追溯的巡检台账。</div>
        <div class="form-grid">
          <div class="form-item"><label>货位</label><select name="pos">${positions.filter((p) => !p.closed).map((p) => `<option value="${p.id}">${p.name}</option>`).join('')}</select></div>
          <div class="form-item"><label>粮温（℃）</label><input name="temp" type="number" step="0.5" placeholder="如 18"></div>
          <div class="form-item"><label>水分（%）</label><input name="moisture" type="number" step="0.1" placeholder="如 14.2"></div>
          <div class="form-item"><label>虫害情况</label><select name="pest"><option>无</option><option>轻微</option><option>严重</option></select></div>
          <div class="form-item" style="grid-column:1/-1"><label>备注</label><input name="note" placeholder="处理措施 / 异常说明"></div>
        </div>
        <div style="margin:10px 0 14px"><button class="btn btn-primary" id="inspAdd">${icon('plus', 13)} 提交巡检</button></div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>时间</th><th>货位</th><th class="num">粮温</th><th class="num">水分</th><th>虫害</th><th>备注</th></tr></thead>
          <tbody id="inspBody"></tbody>
        </table></div>`;
      const body = $('#inspBody', el);
      body.innerHTML = list.length ? list.map((r) => `
        <tr><td class="num">${r.time}</td><td>${r.posName}</td><td class="num">${fmt.num(r.temp, 1)}</td>
        <td class="num">${fmt.num(r.moisture, 1)}</td>
        <td>${badge(r.pest, r.pest === '无' ? 'b-green' : r.pest === '轻微' ? 'b-amber' : 'b-red')}</td>
        <td style="font-size:12.5px;color:var(--text-2)">${r.note || '-'}</td></tr>`).join('') : emptyRow('暂无巡检记录', 6);
      $('#inspAdd', el).onclick = async () => {
        const d = formData(el);
        if (!d.temp || !d.moisture) return toast('请填写粮温与水分', 'warn');
        if (+d.moisture > 16) toast('水分偏高，建议加强通风', 'warn');
        const pos = positions.find((p) => p.id === d.pos);
        list.unshift({ id: uid('IN'), time: window.store.fmtTime(new Date()), pos: d.pos, posName: pos ? pos.name : d.pos, temp: +d.temp, moisture: +d.moisture, pest: d.pest, note: d.note });
        await saveState(); draw(); toast('巡检记录已提交');
      };
    }
    draw();
  }

  /* ---- 6. 仓房温湿度监控（含看板挂件） ---- */
  async function panelSiloSensor(el) {
    const sensors = data('sensors', () => [
      { id: 'S1', name: '一号仓', temp: 16.5, hum: 62 }, { id: 'S2', name: '二号仓', temp: 17.2, hum: 58 }, { id: 'S3', name: '三号仓', temp: 15.8, hum: 65 }
    ]);
    const hist = data('sensorHist', () => ({}));
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">各仓房温度 / 湿度传感器读数，点击刷新获取最新采样并查看趋势。</div>
        <div class="fp-grid3">
          ${sensors.map((s) => {
            if (!hist[s.id]) hist[s.id] = { t: [s.temp], h: [s.hum] };
            return `<div class="card card-pad">
              <div class="panel-head" style="padding:0 0 8px;border:none">
                <div class="panel-title">${icon('db', 15)}${s.name}</div>
                ${badge('在线', 'b-green')}
              </div>
              ${kv('温度', s.temp.toFixed(1) + ' ℃')}
              ${kv('湿度', s.hum.toFixed(0) + ' %')}
              <div style="display:flex;gap:10px;margin-top:8px;align-items:flex-end">
                <div><div style="font-size:11.5px;color:var(--text-3);margin-bottom:2px">温度趋势</div>${spark(hist[s.id].t, 96, 30, '#f97316')}</div>
                <div><div style="font-size:11.5px;color:var(--text-3);margin-bottom:2px">湿度趋势</div>${spark(hist[s.id].h, 96, 30, '#0ea5e9')}</div>
              </div>
            </div>`;
          }).join('')}
        </div>
        <div style="margin-top:12px"><button class="btn btn-ghost" id="ssRefresh">${icon('refresh', 13)} 重新采样</button></div>`;
      $('#ssRefresh', el).onclick = async () => {
        sensors.forEach((s) => {
          s.temp = Math.round((s.temp + rnd(-0.6, 0.6, 1)) * 10) / 10;
          s.hum = Math.max(40, Math.min(80, Math.round(s.hum + rnd(-3, 3, 0))));
          hist[s.id].t.push(s.temp); hist[s.id].h.push(s.hum);
          if (hist[s.id].t.length > 12) { hist[s.id].t.shift(); hist[s.id].h.shift(); }
        });
        await saveState(); draw(); toast('采样已更新', 'info');
      };
    }
    draw();
  }
  function widgetSiloSensor(el) {
    const sensors = data('sensors', () => [
      { id: 'S1', name: '一号仓', temp: 16.5, hum: 62 }, { id: 'S2', name: '二号仓', temp: 17.2, hum: 58 }, { id: 'S3', name: '三号仓', temp: 15.8, hum: 65 }
    ]);
    el.innerHTML = sensors.map((s) => `<div class="w-chip"><b>${s.name}</b><span style="color:#f97316">${s.temp.toFixed(1)}℃</span><span style="color:#0ea5e9">${s.hum.toFixed(0)}%</span></div>`).join('');
  }

  /* ---- 7. 行情速览 ---- */
  async function panelMarket(el) {
    const prices = await api.prices();
    const varieties = window.store.varieties();
    const board = varieties.map((v) => {
      const rows = prices.filter((p) => p.variety === v.code).sort((a, b) => a.date < b.date ? 1 : -1);
      const last = rows[0] || { price: v.price, date: window.store.today(), source: '期初标准' };
      const prev = rows[1] || last;
      const diff = last.price - prev.price;
      return { v, last, diff, pct: prev.price ? (diff / prev.price * 100) : 0 };
    });
    el.innerHTML = `
      <div class="fp-desc">各品种最新挂牌价与日涨跌（红涨绿跌），数据来自价格维护记录。</div>
      <div class="fp-grid3">
        ${board.map((b) => `
          <div class="card card-pad" style="text-align:center">
            <div style="font-size:13px;color:var(--text-2)">${b.v.name}</div>
            <div style="font-size:26px;font-weight:800;margin:6px 0">${fmt.num(b.last.price, 0)}<span style="font-size:12px;color:var(--text-3)"> 元/吨</span></div>
            <div style="font-size:13px;font-weight:700;color:${b.diff > 0 ? 'var(--red)' : b.diff < 0 ? 'var(--green)' : 'var(--text-3)'}">
              ${b.diff > 0 ? '▲' : b.diff < 0 ? '▼' : '—'} ${fmt.num(Math.abs(b.diff), 0)}（${b.diff > 0 ? '+' : ''}${b.pct.toFixed(2)}%）
            </div>
            <div style="font-size:11.5px;color:var(--text-3);margin-top:6px">${b.last.date} 更新</div>
          </div>`).join('')}
      </div>`;
  }

  /* ---- 8. 合同管理 ---- */
  async function panelContract(el) {
    const list = data('contracts', () => []);
    let confirming = null; // 行内二次确认，避免弹出式对话框
    let paying = null;     // 行内登记收/付款（同样不弹窗）
    // 本地时间戳（YYYY-MM-DD HH:mm）：与结算单付款时间口径一致，按日汇总时不会因时区串到前一天
    const nowStr = () => {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
    };
    // 合同金额 = 数量 × 单价；欠款 = 金额 − 已付。采购=我方付款，销售=我方收款
    const amtOf = (c) => Math.round(((+c.qty || 0) * (+c.price || 0)) * 100) / 100;
    const paidOf = (c) => Math.round((+c.paid || 0) * 100) / 100;
    const unpaidOf = (c) => Math.round((amtOf(c) - paidOf(c)) * 100) / 100;
    const payLabel = (c) => (c.type === 'sale' ? '收款' : '付款');
    /* 库存联动（安全版）：删除/回滚时库存不足不阻断操作，只把仓内实际存在的量冲销到 0。
       返回 { applied: 实际冲销量, skipped: 因货物已出库而无法冲销的量 } */
    async function adjustSafe(positionId, delta, reason) {
      const want = Math.round(Math.abs(+delta) * 1000) / 1000;
      if (!positionId || want < 0.0001) return { applied: 0, skipped: 0, missing: false };
      const all = await api.positions();
      if (!all.some((p) => p.id === positionId)) return { applied: 0, skipped: want, missing: true };
      const cur = Math.round(((await api.inventory())[positionId] || 0) * 1000) / 1000;
      const d = +delta > 0 ? Math.round(+delta * 1000) / 1000 : -Math.min(want, Math.max(0, cur));
      if (Math.abs(d) < 0.0001) return { applied: 0, skipped: want, missing: false };
      await api.stockAdjust(positionId, d, reason);
      return { applied: Math.round(Math.abs(d) * 1000) / 1000, skipped: Math.round((want - Math.abs(d)) * 1000) / 1000, missing: false };
    }
    // 删除后的统一提示
    const wipeTip = (r, keepText) => {
      if (r.missing) return '合同已删除（关联货位已不存在，未做库存冲销）';
      if (r.skipped > 0) return `合同已删除；仓内实际冲销 ${fmt.num(r.applied, 1)} 吨，另有 ${fmt.num(r.skipped, 1)} 吨已出库/不在库，未冲销`;
      if (r.applied > 0) return `合同已删除，货位库存已冲销 ${fmt.num(r.applied, 1)} 吨`;
      return keepText;
    };
    async function draw() {
      const positions = await api.positions();
      const fin = await api.positionFinance();
      const invNow = await api.inventory();
      // 收付款汇总（不含已作废合同）
      const active = list.filter((c) => c.status !== '已作废');
      const sumAmt = Math.round(active.reduce((a, c) => a + amtOf(c), 0) * 100) / 100;
      const sumPaid = Math.round(active.reduce((a, c) => a + paidOf(c), 0) * 100) / 100;
      const sumUnpaid = Math.round((sumAmt - sumPaid) * 100) / 100;
      const payCount = active.reduce((a, c) => a + (c.payments || []).length, 0);
      el.innerHTML = `
        <div class="fp-desc">合同款项按合同单独跟踪：登记时可填已付金额，之后在列表行内<b>登记收 / 付款</b>或<b>结清剩余</b>，欠款实时显示。删除建仓入账过的合同时可选择<b>冲销实际仓储</b>或<b>保留库存</b>。登记新合同请点页头右上角<b>「＋ 新增合同」</b>。</div>
        <div class="kpi-grid" style="grid-template-columns:repeat(3,1fr);margin:0 0 14px">
          <div class="kpi k-indigo"><div class="k-label">合同金额合计</div><div><span class="k-value">${fmt.money(sumAmt)}</span><span class="k-unit">元</span></div><div class="k-trend">有效合同 ${active.length} 份（不含已作废）</div></div>
          <div class="kpi k-green"><div class="k-label">已收付合计</div><div><span class="k-value">${fmt.money(sumPaid)}</span><span class="k-unit">元</span></div><div class="k-trend">共 ${payCount} 笔收付款记录</div></div>
          <div class="kpi ${sumUnpaid > 0 ? 'k-rose' : 'k-green'}"><div class="k-label">${sumUnpaid > 0 ? '待收付合计（欠款）' : '款项已全部结清'}</div><div><span class="k-value">${fmt.money(sumUnpaid)}</span><span class="k-unit">元</span></div><div class="k-trend">${sumUnpaid > 0 ? '有合同未付清，见列表「欠款」列' : '所有合同款项均已结清'}</div></div>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>编号</th><th>类型</th><th>客户</th><th>货位（采购总吨数）</th><th class="num">数量</th><th class="num">单价</th><th class="num">金额</th><th class="num">已付</th><th class="num">欠款</th><th>交期</th><th>状态</th><th style="width:210px">操作</th></tr></thead>
          <tbody id="ctBody"></tbody>
        </table></div>`;

      const body = $('#ctBody', el);
      body.innerHTML = list.length ? list.map((c) => {
        const p = positions.find((x) => x.id === c.positionId);
        const stock = c.positionId ? `采购总 ${fmt.num((fin[c.positionId] || {}).tons || 0, 1)} 吨` : '-';
        const amount = amtOf(c), paid = paidOf(c), unpaid = unpaidOf(c);
        const cnt = (c.payments || []).length;
        return `<tr>
          <td class="num">${c.no}${c.signDate ? `<div style="font-size:11px;color:var(--text-3);font-weight:400">签：${c.signDate}</div>` : ''}</td>
          <td><span class="badge ${c.type === 'sale' ? 'b-orange' : 'b-blue'}">${c.type === 'sale' ? '销售' : '采购'}</span></td>
          <td>${c.customer}</td>
          <td>${p ? p.name : '-'}<span style="color:var(--text-3);font-size:12px">（${stock}）</span></td>
          <td class="num">${fmt.num(c.qty, 1)}</td><td class="num">${fmt.num(c.price, 0)}</td>
          <td class="num">${fmt.money(amount)}</td>
          <td class="num" style="color:${paid > 0 ? 'var(--green)' : 'var(--text-3)'}">${paid > 0 ? fmt.money(paid) : '-'}${cnt > 0 ? `<div style="font-size:11px;color:var(--text-3);font-weight:400">${cnt} 笔</div>` : ''}</td>
          <td class="num" style="color:${unpaid > 0 ? 'var(--red)' : 'var(--green)'};font-weight:${unpaid > 0 ? 700 : 400}">${unpaid > 0 ? fmt.money(unpaid) : '已结清'}</td>
          <td class="num">${c.deadline || '-'}</td>
          <td>${badge(c.status, c.status === '履行中' ? 'b-blue' : c.status === '已完成' ? 'b-green' : 'b-red')}</td>
          <td>${c.status === '履行中' ? `<button class="btn-link" data-id="${c.id}" data-a="done">完成</button> <button class="btn-link danger" data-id="${c.id}" data-a="cancel">作废</button> ` : ''}
            ${unpaid > 0 ? `<button class="btn-link" data-id="${c.id}" data-a="pay">${payLabel(c)}</button> ` : ''}
            ${confirming === c.id
              ? (c.stockBooked
                ? `<span style="font-size:12px;color:var(--red);font-weight:600">请在下方选择 ↓</span> <button class="btn-link" data-id="${c.id}" data-a="x">取消</button>`
                : `<span style="color:var(--red)">确认删除？</span> <button class="btn-link danger" data-id="${c.id}" data-a="del">删除</button> <button class="btn-link" data-id="${c.id}" data-a="x">取消</button>`)
              : `<button class="btn-link danger" data-id="${c.id}" data-a="del">删除</button>`}</td>
        </tr>${paying === c.id ? `<tr><td colspan="12" style="background:var(--primary-light)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600">登记${payLabel(c)}</span>
            <input class="inline-input" name="payAmt" type="number" step="1" min="0" placeholder="金额（元）">
            <button class="btn-link" data-id="${c.id}" data-a="payok">确认</button>
            <button class="btn-link" data-id="${c.id}" data-a="payall">结清剩余 ${fmt.money(unpaid)}</button>
            <button class="btn-link" data-id="${c.id}" data-a="payx">取消</button>
            <span style="font-size:12px;color:var(--text-3)">合同金额 ${fmt.money(amount)} · 已付 ${fmt.money(paid)} · 欠款 ${fmt.money(unpaid)}</span>
          </div></td></tr>` : ''}${confirming === c.id && c.stockBooked ? `<tr><td colspan="12" style="background:var(--red-bg)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600;color:var(--red)">删除合同「${c.no}」</span>
            <span style="font-size:12px;color:var(--text-2)">该合同建仓时入账 ${fmt.num(c.qty, 1)} 吨实际仓储${c.status === '已完成' ? '（合同已完成）' : ''}，仓内现有 ${fmt.num(invNow[c.positionId] || 0, 1)} 吨，请选择：</span>
            <button class="btn-link danger" data-id="${c.id}" data-a="delwipe">删除并冲销 ${fmt.num(Math.min(c.qty, invNow[c.positionId] || 0), 1)} 吨</button>
            <button class="btn-link" data-id="${c.id}" data-a="delkeep">仅删合同，保留库存</button>
            <button class="btn-link" data-id="${c.id}" data-a="x">取消</button>
          </div></td></tr>` : ''}`;
      }).join('') : emptyRow('暂无合同', 12);
      // 登记模态框：与收购登记/出库登记/新增客户一致的弹窗式登记（由页头右上角「＋ 新增合同」打开）
      el.__ctModal = async () => {
        const positions = await api.positions();
        const fin = await api.positionFinance();
        // 签订日期：默认今天（补录往日合同在此修改）
        const nd = new Date();
        const todayStr = `${nd.getFullYear()}-${String(nd.getMonth() + 1).padStart(2, '0')}-${String(nd.getDate()).padStart(2, '0')}`;
        const m = modal({
          title: '新增合同', icon: 'file', wide: true,
          body: `<div class="fp-desc" style="margin:0 0 12px">登记采购 / 销售合同并关联货位：<b>采购合同完成 → 货位库存自动增加</b>；<b>销售合同完成 → 货位库存自动扣减</b>（库存不足将阻止完成）。货位名称可自由输入，<b>输入新名称将自动创建货位</b>：填写的<b>数量即该货位的实际仓储数量</b>（建仓时直接入账，不是仓容；容量默认 500 吨、数量更大时按数量取，之后可在「仓储货位」页调整）。<b>签订日期</b>默认今天，补录往日合同可改。</div>
            <div class="form-grid">
              <div class="form-item"><label>合同编号<span class="req">*</span></label><input name="no" placeholder="如 HT-2026-001"></div>
              <div class="form-item"><label>合同类型<span class="req">*</span></label>
                <select name="type" id="ctType"><option value="purchase">采购（收货入库存）</option><option value="sale">销售（发货扣库存）</option></select><small id="ctHint" style="display:block;font-size:12px;color:var(--text-3);margin-top:4px;min-height:15px;line-height:15px"></small></div>
              <div class="form-item"><label>客户单位</label><input name="customer" placeholder="买方 / 卖方"></div>
              <div class="form-item"><label>数量（吨）<span class="req">*</span></label><input name="qty" type="number" step="0.1" min="0" placeholder="如 100"><small id="ctQtyHint" style="display:block;font-size:12px;color:var(--text-3);margin-top:4px;min-height:15px;line-height:15px"></small></div>
              <div class="form-item"><label>单价（元/吨）</label><input name="price" type="number" step="1" placeholder="如 2500"></div>
              <div class="form-item"><label>已付金额（元）</label><input name="paid" type="number" step="1" min="0" placeholder="未付款留空或 0"></div>
              <div class="form-item"><label>关联货位<span class="req">*</span></label>
                <input name="positionName" id="ctPosName" list="ctPosList" placeholder="输入或选择货位名称" autocomplete="off">
                <datalist id="ctPosList">${positions.map((p) => `<option value="${p.name}">采购总 ${fmt.num((fin[p.id] || {}).tons || 0, 1)} 吨</option>`).join('')}</datalist></div>
              <div class="form-item"><label>交期</label><input name="deadline" type="date"></div>
              <div class="form-item"><label>签订日期</label><input name="signDate" type="date" value="${todayStr}"></div>
            </div>`,
          foot: (() => {
            const f = document.createElement('div');
            f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">${icon('plus', 13)} 登记合同</button>`;
            f.querySelector('[data-a="c"]').onclick = () => m.close();
            return f;
          })()
        });
        // 类型提示：采购/销售对库存的相反影响
        const typeSel = m.body.querySelector('#ctType');
        const syncHint = () => {
          const sale = typeSel.value === 'sale';
          m.body.querySelector('#ctHint').textContent = `${sale ? '销售' : '采购'}合同完成时将${sale ? '扣减' : '增加'}所选货位库存`;
        };
        typeSel.onchange = syncHint;
        syncHint();
        // 数量即实际仓储：输入新货位名 + 数量时给出联动提示
        const qtyInput = m.body.querySelector('[name="qty"]');
        const posInput = m.body.querySelector('#ctPosName');
        const syncQtyHint = () => {
          const q = Math.round((+qtyInput.value || 0) * 1000) / 1000;
          const nm = (posInput.value || '').trim();
          const isNew = !!nm && !positions.some((p) => p.name === nm);
          m.body.querySelector('#ctQtyHint').textContent = isNew && q > 0
            ? `将自动创建货位「${nm}」：${fmt.num(q, 1)} 吨作为实际仓储入账（非仓容）`
            : '';
        };
        qtyInput.addEventListener('input', syncQtyHint);
        posInput.addEventListener('input', syncQtyHint);
        // 提交：校验 → 货位匹配/自动创建 → 入账 → 保存并刷新列表
        m.foot.querySelector('[data-a="s"]').onclick = async () => {
          const d = formData(m.body);
          if (!d.no) return toast('请填写合同编号', 'warn');
          if (!d.qty || +d.qty <= 0) return toast('请填写合同数量', 'warn');
          const posName = (d.positionName || '').trim();
          if (!posName) return toast('请填写关联货位名称', 'warn');
          const qty = Math.round(+d.qty * 1000) / 1000;
          const price = Math.round((+d.price || 0) * 100) / 100;
          const amount = Math.round(qty * price * 100) / 100;
          let paid0 = Math.round((+d.paid || 0) * 100) / 100;
          if (paid0 < 0) paid0 = 0;
          if (paid0 > amount) paid0 = amount; // 已付不超过合同金额
          // 货位名称匹配已有货位；不存在则无缝自动创建：
          // 填写的数量即实际仓储数量（建仓时直接入账，并非仓容）；容量默认 500 吨、数量更大时按数量取
          let pos = positions.find((p) => p.name === posName);
          let stockBooked = false;
          if (!pos) {
            try {
              pos = await api.positionSave({ name: posName, variety: 'YM', capacity: Math.max(500, Math.ceil(qty)) });
              await api.stockAdjust(pos.id, qty, `合同建仓：实际仓储 ${fmt.num(qty, 1)} 吨`);
              stockBooked = true;
              toast(`货位「${posName}」不存在，已自动创建（容量 ${fmt.int(pos.capacity)} 吨，实际仓储 ${fmt.num(qty, 1)} 吨）`, 'ok');
            } catch (e) { return toast('创建货位失败：' + e.message, 'err'); }
          }
        list.unshift({
          id: uid('CT'), no: d.no, type: d.type, customer: d.customer || '-',
          variety: 'YM', qty, price,
          paid: paid0, payments: paid0 > 0 ? [{ amount: paid0, time: nowStr(), note: '建单录入' }] : [],
          positionId: pos.id, signDate: d.signDate || '', deadline: d.deadline, status: '履行中', stockBooked
        });
          await saveState(); draw();
          toast(paid0 > 0 && amount > paid0
            ? `合同已登记：金额 ${fmt.money(amount)}，已付 ${fmt.money(paid0)}，欠款 ${fmt.money(amount - paid0)}`
            : '合同已登记');
          m.close();
        };
      };
      $$('[data-a]', body).forEach((b) => b.onclick = async () => {
        const c = list.find((x) => x.id === b.dataset.id);
        const a = b.dataset.a;
        if (a === 'done') {
          try {
            if (c.stockBooked && c.type === 'purchase') {
              // 建仓时数量已按实际仓储入账，完成时不再重复增加库存
              c.status = '已完成'; await saveState(); draw();
              toast(`合同完成（建仓时已计入实际仓储 ${fmt.num(c.qty, 1)} 吨，库存不变）`, 'ok');
            } else {
              const delta = c.type === 'sale' ? -c.qty : c.qty;
              await api.stockAdjust(c.positionId, delta, `合同 ${c.no} 完成（${c.type === 'sale' ? '销售发货' : '采购到货'}）`);
              c.status = '已完成'; await saveState(); draw();
              toast(`合同完成，货位库存已${c.type === 'sale' ? '扣减' : '增加'} ${fmt.num(c.qty, 1)} 吨`, 'ok');
            }
          } catch (e) { toast('操作失败：' + e.message, 'err'); }
        } else if (a === 'cancel') {
          c.status = '已作废'; await saveState(); draw(); toast('合同状态 → 已作废', 'info');
        } else if (a === 'del') {
          // 行内二次确认：首次点击进入确认态（不弹窗），再次点击才执行删除
          // 建仓入账过的合同由 delwipe / delkeep 两个选项处理，这里只处理无库存影响的合同
          if (confirming !== c.id) { confirming = c.id; paying = null; draw(); return; }
          if (c.stockBooked) return;
          const done = c.status === '已完成';
          const rollback = c.type === 'sale' ? c.qty : -c.qty; // 销售完成时扣过库存，删除时加回；采购反之
          let res = { applied: 0, skipped: 0, missing: false };
          try {
            if (done) res = await adjustSafe(c.positionId, rollback, `合同 ${c.no} 删除回滚`);
          } catch (e) {
            // 库存联动失败也不阻断删除：单据本身必须能删掉
            toast('库存联动失败（不影响删除）：' + e.message, 'warn');
          }
          const i = list.findIndex((x) => x.id === c.id);
          if (i >= 0) list.splice(i, 1);
          confirming = null; await saveState(); draw();
          toast(res.skipped > 0 ? `合同已删除（另有 ${fmt.num(res.skipped, 1)} 吨已出库，未回滚）` : '合同已删除', 'ok');
        } else if (a === 'x') {
          confirming = null; draw();
        } else if (a === 'delwipe' || a === 'delkeep') {
          // 建仓入账的合同：删除时把库存恢复到建仓前状态
          // ① 冲销建仓入账 −qty；② 销售合同完成时扣过库存，删除要加回（采购建仓已入账，完成时未再调整）
          let reverse = -c.qty;
          if (c.status === '已完成' && c.type === 'sale') reverse += c.qty;
          let res = { applied: 0, skipped: 0, missing: false };
          try {
            if (a === 'delwipe') res = await adjustSafe(c.positionId, reverse, `合同 ${c.no} 删除：冲销实际仓储 ${fmt.num(c.qty, 1)} 吨`);
          } catch (e) {
            toast('库存冲销失败（不影响删除）：' + e.message, 'warn');
          }
          const i = list.findIndex((x) => x.id === c.id);
          if (i >= 0) list.splice(i, 1);
          confirming = null; await saveState(); draw();
          toast(a === 'delwipe'
            ? wipeTip(res, '合同已删除')
            : '合同已删除（实际仓储保留；如需清零请到「出库库点」盘点）', 'ok');
        } else if (a === 'pay') {
          // 行内登记收/付款：不弹窗，直接在本行下方展开录入条
          paying = c.id; confirming = null; draw();
          const inp = body.querySelector('input[name="payAmt"]');
          if (inp) inp.focus();
        } else if (a === 'payx') {
          paying = null; draw();
        } else if (a === 'payok' || a === 'payall') {
          const unpaid = unpaidOf(c);
          if (unpaid <= 0) return toast('该合同款项已结清', 'warn');
          let amt = unpaid;
          if (a === 'payok') {
            const inp = body.querySelector('input[name="payAmt"]');
            amt = Math.round((+(inp && inp.value) || 0) * 100) / 100;
            if (amt <= 0) return toast('请填写付款金额', 'warn');
            if (amt > unpaid + 0.01) return toast(`金额不能超过欠款 ${fmt.money(unpaid)} 元`, 'warn');
            amt = Math.min(amt, unpaid);
          }
          c.payments = (c.payments || []).concat([{ amount: amt, time: nowStr(), note: (a === 'payall' ? '结清剩余' : '登记') + payLabel(c) }]);
          c.paid = Math.round((paidOf(c) + amt) * 100) / 100;
          paying = null; await saveState(); draw();
          toast(`${payLabel(c)} ${fmt.money(amt)} 元已登记，剩余欠款 ${fmt.money(unpaidOf(c))}`, 'ok');
        }
      });
    }
    draw();
  }

  /* ---- 9. 客户对账单 ---- */
  async function panelRecon(el) {
    const cards = await api.cards();
    const settlements = await api.settlements();
    const inbound = await api.inboundList({});
    const outbound = await api.outboundList({});
    const holderOf = {};
    inbound.concat(outbound).forEach((r) => { holderOf[r.id] = r.seller || r.buyer || '未知客户'; });
    // 实收口径：兼容无 paid 字段的历史数据；欠款按剩余金额统计（支持部分收款）
    const sPaidOf = (s) => (s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0));
    const sLeftOf = (s) => Math.round((s.amount - sPaidOf(s)) * 100) / 100;
    const payCell = (s) => {
      const left = sLeftOf(s);
      return left <= 0.009 ? badge('已结清', 'b-green') : badge(`欠款 ${fmt.money(left)}`, 'b-red');
    };
    const payTxt = (s) => {
      const left = sLeftOf(s);
      return left <= 0.009 ? '已结清' : `欠款 ${fmt.money(left)}`;
    };
    // 发票三态：no 不开票 / pending 要发票·未开票 / done 要发票·已开票（兼容旧 'yes'）
    const invState = (s) => (s.invoice === 'pending' || s.invoice === 'done') ? s.invoice : (s.invoice === 'yes' ? 'pending' : 'no');
    const invBadge = (s) => {
      const iv = invState(s);
      return iv === 'pending' ? '<span class="badge b-amber">未开票</span>'
        : iv === 'done' ? '<span class="badge b-green">已开票</span>'
        : '<span class="badge b-gray">不要</span>';
    };
    const invTxt = (s) => {
      const iv = invState(s);
      return iv === 'pending' ? '未开票' : iv === 'done' ? '已开票' : '不要';
    };
    const byHolder = {};
    settlements.forEach((s) => {
      const holder = holderOf[s.refId] || '未知客户';
      if (!byHolder[holder]) byHolder[holder] = { holder, count: 0, amount: 0, unpaid: 0, needInv: 0 };
      byHolder[holder].count += 1;
      byHolder[holder].amount += s.amount;
      if (s.type === 'outbound' && (s.invoice === 'pending' || s.invoice === 'yes')) byHolder[holder].needInv += 1;
      const left = sLeftOf(s);
      if (left > 0.009) byHolder[holder].unpaid += left;
    });
    const rows = Object.values(byHolder).sort((a, b) => b.amount - a.amount);
    let cur = rows[0] ? rows[0].holder : '';
    function draw() {
      const mine = settlements.filter((s) => (holderOf[s.refId] || '未知客户') === cur);
      el.innerHTML = `
        <div class="fp-desc">按客户汇总结算笔数与金额，查看明细并导出对账单（CSV）；收购与销售单据的<b>发票状态</b>（未开票 / 已开票）都在明细中标注，「需开票」按销售侧<b>未开票</b>笔数统计。</div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>客户</th><th class="num">结算笔数</th><th class="num">总结算金额</th><th class="num">待支付</th><th class="num">需开票</th><th style="width:90px">操作</th></tr></thead>
          <tbody>${rows.length ? rows.map((r) => `
            <tr style="${r.holder === cur ? 'background:var(--primary-bg)' : ''}">
              <td><b>${r.holder}</b></td><td class="num">${r.count}</td>
              <td class="num">${fmt.money(r.amount)}</td>
              <td class="num" style="color:${r.unpaid ? 'var(--orange)' : 'var(--text-3)'}">${fmt.money(r.unpaid)}</td>
              <td class="num" style="color:${r.needInv ? 'var(--primary)' : 'var(--text-3)'}">${r.needInv ? `${r.needInv} 笔` : '-'}</td>
              <td><button class="btn-link" data-h="${r.holder}">查看明细</button></td>
            </tr>`).join('') : emptyRow('暂无结算数据', 6)}</tbody>
        </table></div>
        <div class="panel-head" style="margin-top:14px">
          <div class="panel-title">${icon('file', 15)}${cur || ''} · 结算明细</div>
          <button class="btn-link" id="rcExport">导出 CSV</button>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>单号</th><th>类型</th><th class="num">重量（吨）</th><th class="num">单价</th><th class="num">金额</th><th>支付状态</th><th>发票</th><th>时间</th></tr></thead>
          <tbody>${mine.length ? mine.map((s) => `
            <tr><td class="num">${s.ticketNo}</td><td>${s.type === 'inbound' ? '收购入库' : '销售出库'}</td>
            <td class="num">${fmt.num(s.weight, 3)}</td><td class="num">${fmt.num(s.price, 0)}</td>
            <td class="num">${fmt.money(s.amount)}</td>
            <td>${payCell(s)}</td>
            <td>${invBadge(s)}</td>
            <td class="num">${s.time}</td></tr>`).join('') : emptyRow('暂无明细', 8)}</tbody>
        </table></div>`;
      $$('[data-h]', el).forEach((b) => b.onclick = () => { cur = b.dataset.h; draw(); });
      $('#rcExport', el).onclick = () => {
        if (!mine.length) return toast('当前客户暂无明细可导出', 'warn');
        exportCSV(`对账单_${cur}_${window.store.today()}.csv`, [['单号', '类型', '重量(吨)', '单价(元/吨)', '金额(元)', '支付状态', '发票', '时间']].concat(
          mine.map((s) => [s.ticketNo, s.type === 'inbound' ? '收购入库' : '销售出库', s.weight, s.price, s.amount, payTxt(s), invTxt(s), s.time])
        ));
        toast('对账单已导出');
      };
    }
    draw();
  }

  /* ---- 每日收付款（内置业务页）：按日整理成单，逐笔标注数据来源 ----
   * 数据来源三处：
   *   ① 收购入库：结算单行内「付款」→ 我方付款（付给售粮人）
   *   ② 销售出库：结算单行内「收款」→ 我方收款（买家付货款/运费）
   *   ③ 合同管理：行内「登记收/付款」→ 采购合同=付款、销售合同=收款
   * 收付款一旦在各自单据行内登记，即自动汇入本表，无需重复录入。 */
  async function panelDailyFund(el) {
    const SRC = {
      inbound: { name: '收购入库', badge: 'b-blue', desc: '付给售粮人的购粮款（入库单行内「付款」）' },
      outbound: { name: '销售出库', badge: 'b-orange', desc: '买家支付的货款与运费（出库单行内「收款」）' },
      contract: { name: '合同管理', badge: 'b-teal', desc: '采购合同付款 / 销售合同收款（合同行内登记）' },
      prepay: { name: '客户往来·预付', badge: 'b-purple', desc: '打预付 / 预收 / 结账余款转预付（客户管理登记）' },
      posprepay: { name: '库点打款', badge: 'b-amber', desc: '打给库点的玉米款（出库库点页「打款预付」），按单号顺序冲抵该库点入库单' }
    };
    const round2 = (v) => Math.round((+v || 0) * 100) / 100;
    const paidOfS = (s) => (s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0));
    let srcErrors = [];   // 某个数据来源读取失败时记录，页面顶部如实提示（不再整页空白）

    async function collect() {
      // 数据来源互相独立：任一来源读取异常都不能让整页空白，失败的来源单独记为一条「读取异常」提示
      const safe = async (p, name) => { try { return await p; } catch (e) { srcErrors.push(name + '：' + (e && e.message ? e.message : e)); return null; } };
      srcErrors = [];
      const [settlements, inbound, outbound, prepays, posPrepays] = await Promise.all([
        safe(api.settlements(), '结算记录'), safe(api.inboundList({}), '入库单'), safe(api.outboundList({}), '出库单'),
        safe(api.prepayments(), '客户预付'), safe(api.positionPrepayList ? api.positionPrepayList() : Promise.resolve([]), '库点打款')
      ]);
      const partyOf = {};
      (inbound || []).forEach((r) => { partyOf[r.id] = r.seller || '未知售粮人'; });
      (outbound || []).forEach((r) => { partyOf[r.id] = r.buyer || '未知买家'; });
      const entries = [];
      (settlements || []).forEach((s) => {
        const isIn = s.type === 'inbound';
        const src = isIn ? 'inbound' : 'outbound';
        const dir = isIn ? 'pay' : 'recv';   // 入库=我方付款；出库=我方收款
        const left = round2(s.amount - paidOfS(s));
        const progress = left <= 0.009 ? '已结清' : `尚欠 ${fmt.money(left)}`;
        (s.payments || []).forEach((p) => {
          if (p.advance) return;   // 预付抵扣：现金已在打预付时计入，此处不重复计
          entries.push({
            time: p.time || s.time, dir, amount: round2(p.amount),
            party: partyOf[s.refId] || '未知客户', src, ticketNo: s.ticketNo,
            note: p.note || '', progress, orderAmt: s.amount
          });
        });
        // 兜底：历史数据已标记结清但无逐笔记录时，按结算时间补一笔，保证与「已收/已付」口径一致
        const paidSum = round2((s.payments || []).reduce((a, p) => a + (+p.amount || 0), 0));
        if (paidOfS(s) - paidSum > 0.009) entries.push({
          time: s.time, dir, amount: round2(paidOfS(s) - paidSum),
          party: partyOf[s.refId] || '未知客户', src, ticketNo: s.ticketNo,
          note: '结算确认', progress, orderAmt: s.amount
        });
      });
      // 合同收付款（已作废合同不计入）
      data('contracts', () => []).forEach((c) => {
        if (c.status === '已作废') return;
        const amt = round2((+c.qty || 0) * (+c.price || 0));
        const left = round2(amt - round2(+c.paid || 0));
        const progress = left <= 0.009 ? '已结清' : `尚欠 ${fmt.money(left)}`;
        (c.payments || []).forEach((p) => entries.push({
          time: p.time, dir: c.type === 'sale' ? 'recv' : 'pay', amount: round2(p.amount),
          party: c.customer || '-', src: 'contract', ticketNo: c.no,
          note: p.note || '', progress, orderAmt: amt
        }));
      });
      // 客户往来预付 / 预收 / 结账余款转预付
      (prepays || []).forEach((p) => {
        entries.push({
          time: p.time, dir: p.dir, amount: round2(p.amount),
          party: p.custName || '未知客户', src: 'prepay', ticketNo: '预付/预收',
          note: p.note || '', progress: `预付余额 ${fmt.money(round2(p.amount))}`, orderAmt: round2(p.amount)
        });
      });
      // 库点打款：整笔现金流出一次性计入（后续用该笔钱冲抵入库单时，单据付款标 advance:true 已跳过，不重复计现金）
      (posPrepays || []).forEach((p) => {
        const allocated = round2(+p.allocated || 0);
        const toAdv = round2(+p.advance || 0);
        entries.push({
          id: p.id,   // 打款记录号：用于「撤销」打错的打款
          time: p.time, dir: 'pay', amount: round2(p.amount),
          party: p.posName || '未知库点', src: 'posprepay', ticketNo: p.posName || '库点打款',
          note: p.note || '库点打款',
          progress: `冲抵单据 ${fmt.money(allocated)}${toAdv > 0.009 ? ` · 余 ${fmt.money(toAdv)} 转库点预付` : ''}`,
          orderAmt: round2(p.amount)
        });
      });
      return entries.sort((a, b) => (b.time || '').localeCompare(a.time || ''));
    }

    /* ---------- 视图状态：某一天 / 某个期间 ---------- */
    const dayStr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const shift = (d, n) => { const t = new Date(d + 'T00:00:00'); t.setDate(t.getDate() + n); return dayStr(t); };
    const today = () => window.store.today();
    let view = { type: 'day', day: today(), label: '今天' };   // day: {day,label} / range: {from,to,label}

    function inView(e) {
      const d = (e.time || '').slice(0, 10);
      if (view.type === 'day') return d === view.day;
      return (!view.from || d >= view.from) && (!view.to || d <= view.to);
    }

    const dirBadge = (dir) => dir === 'recv'
      ? `<span class="badge b-red">${icon('in', 12)} 收款</span>`
      : `<span class="badge b-green">${icon('out', 12)} 付款</span>`;
    const dirColor = (dir) => dir === 'recv' ? 'var(--red)' : 'var(--green)';

    function rowHtml(e) {
      const src = SRC[e.src] || { name: e.src || '其他', badge: 'b-gray' };
      // 库点打款可就地撤销：打错金额 / 打错库点时直接抹掉，不必去库点页找
      const act = (e.src === 'posprepay' && e.id && api.positionPrepayDel)
        ? `<button class="btn-link danger" data-funddel="${e.id}" title="撤销这笔库点打款，回退已冲抵的入库单与预付余额">撤销</button>`
        : '-';
      return `<tr>
        <td class="num">${e.time || '-'}</td>
        <td>${dirBadge(e.dir)}</td>
        <td>${e.party}</td>
        <td class="num" style="color:${dirColor(e.dir)};font-weight:700">${fmt.money(e.amount)}</td>
        <td>${badge(src.name, src.badge)}</td>
        <td class="num">${e.ticketNo}</td>
        <td style="color:var(--text-2)">${e.note || '-'}</td>
        <td>${e.progress}</td>
        <td>${act}</td>
      </tr>`;
    }

    async function draw() {
      const all = await collect();
      const shown = all.filter(inView);
      const days0 = Object.keys(all.reduce((m, e) => { m[(e.time || '').slice(0, 10) || '—'] = 1; return m; }, {})).sort();
      const recv = shown.filter((e) => e.dir === 'recv');
      const pay = shown.filter((e) => e.dir === 'pay');
      const recvAmt = round2(recv.reduce((a, e) => a + e.amount, 0));
      const payAmt = round2(pay.reduce((a, e) => a + e.amount, 0));
      const net = round2(recvAmt - payAmt);
      const scopeName = view.type === 'day' ? view.day : view.label;

      // 明细：单日视图平铺；跨日视图按日期分组（组头行给出当日小计）
      const byDay = {};
      shown.forEach((e) => { const d = (e.time || '').slice(0, 10); (byDay[d] = byDay[d] || []).push(e); });
      const days = Object.keys(byDay).sort((a, b) => b.localeCompare(a));
      let bodyHtml = '';
      if (!shown.length) {
        // 空态不能只给一句「暂无」：把「账上到底有多少笔、都在哪些日期」讲清楚，方便判断是没数据还是查错日期
        const other = all.length
          ? `<div style="margin-top:6px">账上共有 <b>${all.length}</b> 笔收付款，最近的在 <b>${(all[0].time || '').slice(0, 10) || '—'}</b>（共 ${days0.length} 个日期）。</div>
             <div style="margin-top:8px"><button class="btn btn-sm btn-primary" data-v="all">查看全部</button></div>`
          : '<div style="margin-top:6px">收付款在入库单行内「付款」/ 出库单行内「收款」/ 合同行内「登记收/付款」/ 库点页「打款预付」登记后自动汇入本表。</div>';
        bodyHtml = `<tr><td colspan="9"><div style="padding:6px 2px;color:var(--text-2);font-size:12.5px">
          该范围（${scopeName}）暂无收付款记录。${other}</div></td></tr>`;
      } else if (view.type === 'day' || days.length <= 1) {
        bodyHtml = shown.map(rowHtml).join('');
      } else {
        days.forEach((d) => {
          const de = byDay[d];
          const dr = round2(de.filter((e) => e.dir === 'recv').reduce((a, e) => a + e.amount, 0));
          const dp = round2(de.filter((e) => e.dir === 'pay').reduce((a, e) => a + e.amount, 0));
          bodyHtml += `<tr class="fund-day"><td colspan="9">${icon('clock', 12)} ${d} · 收款 ${fmt.money(dr)} · 付款 ${fmt.money(dp)} · ${de.length} 笔</td></tr>` + de.map(rowHtml).join('');
        });
      }
      const errTip = srcErrors.length
        ? `<div style="margin-bottom:10px;padding:8px 12px;border-radius:8px;background:var(--orange-light,rgba(234,88,12,.08));color:var(--orange);font-size:12.5px">
            ⚠ 以下数据来源读取失败（其余来源不受影响）：${srcErrors.join('；')}</div>`
        : '';

      // 来源汇总：三个数据来源各自的口径与金额
      const srcRows = Object.keys(SRC).map((k) => {
        const es = shown.filter((e) => e.src === k);
        return {
          k, name: SRC[k].name, badge: SRC[k].badge, desc: SRC[k].desc, cnt: es.length,
          recv: round2(es.filter((e) => e.dir === 'recv').reduce((a, e) => a + e.amount, 0)),
          pay: round2(es.filter((e) => e.dir === 'pay').reduce((a, e) => a + e.amount, 0))
        };
      });

      el.innerHTML = `
        ${errTip}
        <div class="fp-desc">每日收付款按日<b>整理成单</b>：入库、出库、合同、<b>库点打款</b>四处登记的收付款自动汇入本表，逐笔<b>标注数据来源</b>与来源单号，选中日期后一键导出即当日日记账。<b>红色为收款（资金流入）、绿色为付款（资金流出）</b>；「单据进度」显示该笔所属单据的结清 / 欠款情况。</div>
        <div class="fp-toolbar">
          <button class="chip" id="fdPrev" title="前一天">‹</button>
          <input class="fp-in" type="date" id="fdDay" value="${view.type === 'day' ? view.day : view.to || today()}">
          <button class="chip" id="fdNext" title="后一天">›</button>
          <button class="chip ${view.type === 'day' && view.day === today() ? 'on' : ''}" data-v="today">今天</button>
          <button class="chip ${view.type === 'day' && view.day === shift(today(), -1) ? 'on' : ''}" data-v="yesterday">昨天</button>
          <button class="chip ${view.label === '近7日' ? 'on' : ''}" data-v="7d">近7日</button>
          <button class="chip ${view.label === '本月' ? 'on' : ''}" data-v="month">本月</button>
          <button class="chip ${view.label === '全部' ? 'on' : ''}" data-v="all">全部</button>
          <span class="panel-sub" style="margin-left:auto">当前范围：<b>${scopeName}</b> · ${shown.length} 笔</span>
          <button class="btn btn-primary" id="fdExport">${icon('download', 13)} 导出清单</button>
        </div>
        <div class="kpi-grid" style="grid-template-columns:repeat(4,1fr);margin:0 0 14px">
          <div class="kpi k-rose"><div class="k-label">收款合计</div><div><span class="k-value">${fmt.money(recvAmt)}</span><span class="k-unit">元</span></div><div class="k-trend">${recv.length} 笔 · 资金流入</div></div>
          <div class="kpi k-green"><div class="k-label">付款合计</div><div><span class="k-value">${fmt.money(payAmt)}</span><span class="k-unit">元</span></div><div class="k-trend">${pay.length} 笔 · 资金流出</div></div>
          <div class="kpi ${net >= 0 ? 'k-blue' : 'k-amber'}"><div class="k-label">${scopeName}净额</div><div><span class="k-value">${net >= 0 ? '' : '-'}${fmt.money(Math.abs(net))}</span><span class="k-unit">元</span></div><div class="k-trend">${net >= 0 ? '净流入' : '净流出'} · 收款 − 付款</div></div>
          <div class="kpi k-indigo"><div class="k-label">收付款笔数</div><div><span class="k-value">${shown.length}</span><span class="k-unit">笔</span></div><div class="k-trend">覆盖 ${srcRows.filter((r) => r.cnt > 0).length} 个数据来源</div></div>
        </div>
        <div class="panel-head" style="padding:0 0 8px">
          <div class="panel-title">${icon('file', 15)}收付款清单</div>
          <span class="panel-sub">按发生时间倒序 · 金额含货款与运费</span>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>时间</th><th>方向</th><th>对方单位</th><th class="num">金额（元）</th><th>数据来源</th><th>来源单号</th><th>备注</th><th>单据进度</th><th>操作</th></tr></thead>
          <tbody id="fdBody">${bodyHtml}</tbody>
          ${shown.length ? `<tfoot><tr style="font-weight:700;background:var(--primary-light)">
            <td colspan="3">合计（${scopeName}）</td>
            <td class="num" style="color:var(--red)">收 ${fmt.money(recvAmt)}</td>
            <td colspan="5" style="color:var(--green)">付 ${fmt.money(payAmt)} · 净额 ${net >= 0 ? '' : '-'}${fmt.money(Math.abs(net))}</td>
          </tr></tfoot>` : ''}
        </table></div>
        <div class="panel-head" style="margin-top:16px;padding:0 0 8px">
          <div class="panel-title">${icon('db', 15)}按数据来源汇总</div>
          <span class="panel-sub">收付款在各来源模块的行内登记，本表只汇总、不重复录入</span>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>数据来源</th><th>口径说明</th><th class="num">笔数</th><th class="num">收款（元）</th><th class="num">付款（元）</th></tr></thead>
          <tbody>${srcRows.map((r) => `
            <tr><td>${badge(r.name, r.badge)}</td><td style="font-size:12px;color:var(--text-2)">${r.desc}</td>
            <td class="num">${r.cnt || '-'}</td>
            <td class="num" style="color:${r.recv ? 'var(--red)' : 'var(--text-3)'}">${r.recv ? fmt.money(r.recv) : '-'}</td>
            <td class="num" style="color:${r.pay ? 'var(--green)' : 'var(--text-3)'}">${r.pay ? fmt.money(r.pay) : '-'}</td></tr>`).join('')}
            <tr style="font-weight:700;background:var(--primary-light)"><td colspan="2">合计</td>
            <td class="num">${shown.length}</td><td class="num" style="color:var(--red)">${fmt.money(recvAmt)}</td><td class="num" style="color:var(--green)">${fmt.money(payAmt)}</td></tr>
          </tbody>
        </table></div>`;

      // 日期导航
      $('#fdPrev', el).onclick = () => { view = { type: 'day', day: shift(view.type === 'day' ? view.day : (view.to || today()), -1), label: '' }; safeDraw(); };
      $('#fdNext', el).onclick = () => { view = { type: 'day', day: shift(view.type === 'day' ? view.day : (view.to || today()), 1), label: '' }; safeDraw(); };
      $('#fdDay', el).onchange = (ev) => { const v = ev.target.value; if (v) { view = { type: 'day', day: v, label: '' }; safeDraw(); } };
      $$('[data-v]', el).forEach((b) => b.onclick = () => {
        const v = b.dataset.v, t = today();
        if (v === 'today') view = { type: 'day', day: t, label: '今天' };
        else if (v === 'yesterday') view = { type: 'day', day: shift(t, -1), label: '昨天' };
        else if (v === '7d') view = { type: 'range', from: shift(t, -6), to: t, label: '近7日' };
        else if (v === 'month') view = { type: 'range', from: t.slice(0, 7) + '-01', to: t, label: '本月' };
        else view = { type: 'range', from: '', to: '', label: '全部' };
        safeDraw();
      });
      // 撤销一笔库点打款：回退已冲抵的入库单付款 + 收回未使用的库点预付
      $$('[data-funddel]', el).forEach((b) => b.onclick = async () => {
        const id = b.dataset.funddel;
        const row = shown.find((e) => e.id === id);
        const doIt = async () => {
          b.disabled = true;
          try {
            const res = await api.positionPrepayDel(id);
            toast(`已撤销打款：回退 ${res.revertedCount} 单共 ${fmt.money(res.reverted)} 元${res.advanceShort > 0.009 ? `（${fmt.money(res.advanceShort)} 元已被后续入库单抵扣，未自动回退）` : ''}`, 'ok');
            safeDraw();
          } catch (e) {
            b.disabled = false;
            toast('撤销失败：' + e.message, 'err');
          }
        };
        confirmDialog('撤销这笔库点打款',
          `${row ? `${row.time} · ${row.party} · <b>${fmt.money(row.amount)}</b> 元` : id}<br><br>撤销后：被这笔钱冲抵的入库单恢复为未付状态，转进库点预付的余额一并收回。`,
          doIt, '确认撤销');
      });
      // 导出当前范围的收付款清单（CSV，Excel 可直接打开）
      el.__fundExport = () => {
        if (!shown.length) return toast('当前范围暂无收付款记录可导出', 'warn');
        const head = ['日期', '时间', '方向', '对方单位', '金额(元)', '数据来源', '来源单号', '备注', '单据进度'];
        const rows = shown.map((e) => [
          (e.time || '').slice(0, 10), e.time, e.dir === 'recv' ? '收款' : '付款',
          e.party, e.amount, (SRC[e.src] || { name: e.src }).name, e.ticketNo, e.note, e.progress
        ]);
        const fname = view.type === 'day' ? `每日收付款_${view.day}` : `每日收付款_${view.label}`;
        exportCSV(`${fname}.csv`, [head].concat(rows));
        toast(`已导出 ${scopeName} 收付款清单（${shown.length} 笔）`);
      };
      $('#fdExport', el).onclick = () => el.__fundExport();
    }

    /* 整页兜底：任何未预料的异常都显示成可读的错误卡，绝不留白（曾经「空白页」最难排查） */
    async function safeDraw() {
      try { await draw(); } catch (e) {
        console.error('每日收付款渲染失败', e);
        el.innerHTML = `<div class="card card-pad" style="text-align:center;padding:34px">
          <div style="font-size:30px;margin-bottom:8px">⚠️</div>
          <div style="font-weight:700;margin-bottom:6px">收付款页面渲染失败</div>
          <div style="font-size:12.5px;color:var(--text-2)">${(e && e.message) || e}</div>
          <div style="margin-top:12px"><button class="btn btn-primary" id="fdRetry">重试</button></div>
        </div>`;
        const rb = el.querySelector('#fdRetry');
        if (rb) rb.onclick = () => safeDraw();
      }
    }
    safeDraw();
  }

  /* ---- 16. 快捷换算箱 ---- */
  async function panelUnitTools(el) {
    el.innerHTML = `
      <div class="fp-desc">收粮现场高频换算：重量单位、折干速算、单价换算。</div>
      <div class="fp-grid3">
        <div class="card card-pad">
          <div class="panel-title" style="margin-bottom:10px">${icon('calc', 15)}重量换算</div>
          <div class="form-item"><label>吨</label><input id="uTon" type="number" step="0.001" value="1"></div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <div class="form-item" style="flex:1"><label>公斤</label><input id="uKg" type="number" readonly></div>
            <div class="form-item" style="flex:1"><label>市斤</label><input id="uJin" type="number" readonly></div>
          </div>
        </div>
        <div class="card card-pad">
          <div class="panel-title" style="margin-bottom:10px">${icon('calc', 15)}折干速算</div>
          <div class="form-item"><label>净重（吨）</label><input id="uNet" type="number" step="0.001" value="25"></div>
          <div style="display:flex;gap:8px;margin-top:8px">
            <div class="form-item" style="flex:1"><label>实际水分 %</label><input id="uM" type="number" step="0.1" value="18"></div>
            <div class="form-item" style="flex:1"><label>标准水分 %</label><input id="uStd" type="number" step="0.1" value="14"></div>
          </div>
          <div style="margin-top:10px;font-size:13px">折干后重量：<b id="uDry" style="color:var(--primary);font-size:16px">-</b></div>
        </div>
        <div class="card card-pad">
          <div class="panel-title" style="margin-bottom:10px">${icon('coin', 15)}单价换算</div>
          <div class="form-item"><label>元/吨</label><input id="uPT" type="number" step="1" value="2560"></div>
          <div class="form-item" style="margin-top:8px"><label>元/斤</label><input id="uPJ" type="number" step="0.001"></div>
          <div style="margin-top:10px;font-size:13px">每斤差价感：<b id="uTip" style="color:var(--primary)">-</b></div>
        </div>
      </div>`;
    const ton = $('#uTon', el), kg = $('#uKg', el), jin = $('#uJin', el);
    ton.oninput = () => { kg.value = ton.value === '' ? '' : Math.round(+ton.value * 1000 * 100) / 100; jin.value = ton.value === '' ? '' : Math.round(+ton.value * 2000 * 100) / 100; };
    ton.oninput();
    const net = $('#uNet', el), m = $('#uM', el), std = $('#uStd', el), dry = $('#uDry', el);
    const calcDry = () => { dry.textContent = net.value && m.value ? window.store.dryWeight(+net.value, +m.value, +std.value).toFixed(3) + ' 吨' : '-'; };
    [net, m, std].forEach((n) => n.oninput = calcDry); calcDry();
    const pt = $('#uPT', el), pj = $('#uPJ', el);
    pt.oninput = () => { pj.value = pt.value === '' ? '' : Math.round(+pt.value / 2000 * 1000) / 1000; $('#uTip', el).textContent = pt.value ? '每斤 ' + (Math.round(+pt.value / 2000 * 1000) / 1000) + ' 元' : '-'; };
    pt.oninput();
  }

  /* ---- 17. 消息通知中心 ---- */
  async function panelNotify(el) {
    const readCount = data('notifyRead', () => 0);
    const logs = await api.logs();
    const alarmsDone = data('alarmsDone', () => []);
    const list = logs.slice(0, 20);
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">系统作业动态与预警通知，未读消息高亮显示。</div>
        <div class="fp-toolbar">
          <span class="panel-sub" style="margin-right:auto">共 ${list.length} 条 · 未读 ${Math.max(0, list.length - readCount)} 条</span>
          <button class="btn-link" id="ntRead">全部标为已读</button>
        </div>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th>时间</th><th>模块</th><th>操作</th><th>详情</th><th>操作人</th></tr></thead>
          <tbody>${list.map((l, i) => `
            <tr style="${i < Math.max(0, list.length - readCount) ? 'background:var(--primary-bg)' : ''}">
              <td class="num">${l.time}</td><td>${l.module}</td><td>${l.action}</td>
              <td style="font-size:12.5px;color:var(--text-2)">${l.detail}</td><td>${l.user}</td></tr>`).join('')}</tbody>
        </table></div>`;
      $('#ntRead', el).onclick = async () => { data('notifyRead', () => 0); state.data.notifyRead = list.length; await saveState(); draw(); toast('已全部标为已读'); };
    }
    draw();
  }

  /* ---- 18. 数据导出助手 ---- */
  async function panelExport(el) {
    const datasets = [
      { key: 'inbound', name: '收购入库单', cols: ['单号', '车牌', '品种', '状态', '结算重量', '金额'] },
      { key: 'outbound', name: '销售出库单', cols: ['单号', '车号', '买家', '状态', '计划量', '单价', '净重', '应收金额'] },
      { key: 'settlements', name: '结算记录', cols: ['单号', '类型', '重量', '单价', '金额', '支付状态', '时间'] },
      { key: 'cards', name: '客户卡片', cols: ['卡号', '持卡人', '绑定车辆', '余额', '状态'] },
      { key: 'inventory', name: '库存现状', cols: ['货位', '库存(吨)', '仓容(吨)'] }
    ];
    let cur = 'inbound';
    function draw() {
      el.innerHTML = `
        <div class="fp-desc">选择数据集一键导出 CSV（Excel 可直接打开，UTF-8 带 BOM）。</div>
        <div class="fp-toolbar">
          <select class="fp-sel" id="exDs">${datasets.map((d) => `<option value="${d.key}">${d.name}</option>`).join('')}</select>
          <button class="btn btn-primary" id="exGo">${icon('download', 13)} 导出 CSV</button>
        </div>
        <div id="exPreview"></div>`;
      $('#exDs', el).onchange = () => { cur = $('#exDs', el).value; preview(); };
      $('#exGo', el).onclick = async () => { await doExport(); };
      async function rows() {
        if (cur === 'inbound') {
          const rs = await api.inboundList({});
          return [datasets[0].cols].concat(rs.map((r) => [r.ticketNo, r.plate, window.store.varietyOf(r.variety).name, window.store.STATUS.inbound[r.status].label, r.settle ? r.settle.settleWeight : '', r.settle ? r.settle.amount : '']));
        }
        if (cur === 'outbound') {
          const rs = await api.outboundList({});
          return [datasets[1].cols].concat(rs.map((r) => [r.ticketNo, r.truckNo || '-', r.buyer || '-', window.store.STATUS.outbound[r.status].label, r.planWeight, r.price || '', r.settle ? r.settle.netWeight : '', r.settle ? r.settle.amount : '']));
        }
        if (cur === 'settlements') {
          const rs = await api.settlements();
          return [datasets[2].cols].concat(rs.map((s) => {
            const paid = s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0);
            const left = Math.round((s.amount - paid) * 100) / 100;
            return [s.ticketNo, s.type === 'inbound' ? '收购入库' : '销售出库', s.weight, s.price, s.amount, left <= 0.009 ? '已结清' : `欠款 ${left}`, s.time];
          }));
        }
        if (cur === 'cards') {
          const rs = await api.cards();
          return [datasets[3].cols].concat(rs.map((c) => [c.cardNo, c.holder, c.plate, c.balance, c.status === 'active' ? '正常' : '冻结']));
        }
        const positions = await api.positions(); const inv = await api.inventory(); const fin = await api.positionFinance();
        return [datasets[4].cols].concat(positions.map((p) => [p.id, Math.round((inv[p.id] || 0) * 100) / 100, Math.round(((fin[p.id] || {}).tons || 0) * 100) / 100]));
      }
      async function preview() {
        const rs = await rows();
        $('#exPreview', el).innerHTML = `<div class="tbl-wrap" style="margin-top:12px"><table class="tbl">
          <thead><tr>${rs[0].map((c) => `<th>${c}</th>`).join('')}</tr></thead>
          <tbody>${rs.slice(1, 6).map((r) => `<tr>${r.map((c) => `<td class="num">${c == null ? '' : c}</td>`).join('')}</tr>`).join('') || emptyRow('无数据', rs[0].length)}</tbody>
        </table></div><div style="font-size:12px;color:var(--text-3);margin-top:6px">预览前 5 行，共 ${rs.length - 1} 条</div>`;
      }
      async function doExport() {
        const rs = await rows();
        if (rs.length <= 1) return toast('当前数据集无数据', 'warn');
        exportCSV(`${datasets.find((d) => d.key === cur).name}_${window.store.today()}.csv`, rs);
        toast('导出成功');
      }
      preview();
    }
    draw();
  }

  function widgetDryer(el) {
    const towers = data('dryers', () => [1, 2, 3, 4, 5].map((i) => ({ id: 'DR-0' + i, name: i + '号塔', status: i <= 3 ? 'running' : 'standby', temp: 118 + i * 7 })));
    el.innerHTML = towers.map((t) => `
      <div class="w-row">
        <span class="w-name">${t.name}</span>
        <span class="w-sub">${t.status === 'running' ? '运行中' : '待机'}</span>
        <span class="w-val" style="color:${t.status === 'running' ? '#f97316' : 'var(--text-3)'}">${t.temp.toFixed(0)}℃</span>
      </div>`).join('');
  }

  /* ============================================================
   * 功能注册表
   * ============================================================ */
  const LIST = [
    { id: 'dryer-monitor', name: '烘干在线监测', cat: '烘干', icon: 'flame', size: '标准', recommended: true, panel: panelDryer, widgetFn: widgetDryer,
      desc: '5 座烘干塔运行状态、热风温度曲线与水分反馈，支持远程启停。' },
    { id: 'dryer-booking', name: '烘干预约排班', cat: '烘干', icon: 'clock', size: '标准', recommended: true, panel: panelDryerBooking,
      desc: '按塔号 + 日期 + 时段预约烘干能力，自动检测排班冲突。' },
    { id: 'dryer-cost', name: '烘干成本核算', cat: '烘干', icon: 'coin', size: '轻量', recommended: false, panel: panelDryerCost,
      desc: '按批次核算电费、人工与总成本，自动得出单吨烘干成本。' },
    { id: 'stock-alert', name: '库存一览', cat: '仓储', icon: 'warehouse', size: '轻量', recommended: true, panel: panelStockAlert, widgetFn: widgetStockAlert,
      desc: '各货位实时库存与仓容（累计入库吨数）一览，附带工作台看板挂件。' },
    { id: 'grain-inspect', name: '粮情巡检记录', cat: '仓储', icon: 'eye', size: '轻量', recommended: false, panel: panelInspect,
      desc: '货位粮温、水分、虫害巡检台账，异常即时提示。' },
    { id: 'silo-sensor', name: '仓房温湿度监控', cat: '仓储', icon: 'db', size: '标准', recommended: true, panel: panelSiloSensor, widgetFn: widgetSiloSensor,
      desc: '各仓房温湿度传感器读数与趋势，支持重新采样。' },
    { id: 'market-board', name: '行情速览', cat: '贸易', icon: 'price', size: '轻量', recommended: true, panel: panelMarket,
      desc: '各品种最新挂牌价与日涨跌（红涨绿跌），辅助定价决策。' },
    { id: 'unit-tools', name: '快捷换算箱', cat: '效率工具', icon: 'calc', size: '轻量', recommended: false, panel: panelUnitTools,
      desc: '重量换算、折干速算、单价换算，收粮现场随查随用。' },
    { id: 'notify-center', name: '消息通知中心', cat: '效率工具', icon: 'bell', size: '轻量', recommended: false, panel: panelNotify,
      desc: '作业动态与预警通知聚合，未读高亮、一键已读。' },
    { id: 'export-helper', name: '数据导出助手', cat: '效率工具', icon: 'download', size: '轻量', recommended: true, panel: panelExport,
      desc: '入库 / 出库 / 结算 / 卡片 / 库存数据一键导出 CSV。' }
  ];
  const byId = (id) => LIST.find((f) => f.id === id);

  /* ============================================================
   * 内置功能（无需安装，侧边栏「业务管理」固定入口）
   * 合同管理与客户对账单已从安装列表下架，改为业务常驻功能
   * ============================================================ */
  const BUILTIN = [
    { id: 'contract-mgr', name: '合同管理', icon: 'file', panel: panelContract },
    { id: 'customer-recon', name: '客户对账单', icon: 'chart', panel: panelRecon },
    { id: 'daily-fund', name: '每日收付款', icon: 'coin', panel: panelDailyFund }
  ];
  const builtinById = (id) => BUILTIN.find((f) => f.id === id);

  /* ============================================================
   * 内置业务功能以「导航页」形式打开（与其他菜单一致，非弹窗）
   * features.js 将面板包装成 window.pages 路由页面，app.js 按 data-route 处理
   * ============================================================ */
  window.pages = window.pages || {};
  window.pages['contract-mgr'] = async (root) => {
    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <div class="page-title"><span class="ico">${icon('file', 18)}</span>合同管理</div>
          <div class="page-desc">登记采购 / 销售合同并关联货位，完成即自动增减货位库存</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="btnNewContract">${icon('plus', 14)} 新增合同</button>
        </div>
      </div>
      <div class="card card-pad" id="contractPanel"></div>
    </div>`;
    const panelEl = root.querySelector('#contractPanel');
    await panelContract(panelEl);
    // 与各业务页一致：页头右上角「新增合同」→ 弹出登记模态框（表单不再常驻页面）
    const nb = root.querySelector('#btnNewContract');
    if (nb) nb.onclick = () => {
      if (panelEl && panelEl.__ctModal) panelEl.__ctModal();
    };
  };
  window.pages['customer-recon'] = async (root) => {
    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <div class="page-title"><span class="ico">${icon('chart', 18)}</span>客户对账单</div>
          <div class="page-desc">按客户汇总结算笔数与金额，查看结算明细并导出 CSV</div>
        </div>
      </div>
      <div class="card card-pad" id="reconPanel"></div>
    </div>`;
    await panelRecon(root.querySelector('#reconPanel'));
  };
  window.pages['daily-fund'] = async (root) => {
    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div>
          <div class="page-title"><span class="ico">${icon('coin', 18)}</span>每日收付款</div>
          <div class="page-desc">每日收付款按日整理成单，逐笔标注数据来源（收购入库 / 销售出库 / 合同管理）</div>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="btnFundExport">${icon('download', 14)} 导出 CSV</button>
        </div>
      </div>
      <div class="card card-pad" id="fundPanel"></div>
    </div>`;
    const panelEl = root.querySelector('#fundPanel');
    await panelDailyFund(panelEl);
    // 页头右上角「导出 CSV」→ 导出当前日期范围的收付款清单
    const eb = root.querySelector('#btnFundExport');
    if (eb) eb.onclick = () => { if (panelEl.__fundExport) panelEl.__fundExport(); };
  };

  /* ============================================================
   * 安装 / 卸载 / 固定
   * ============================================================ */
  async function install(id) {
    if (isInstalled(id)) return;
    state.installed.push(id);
    if (state.pinned.length < 6) state.pinned.push(id); // 前 6 个自动固定到快捷栏
    await saveState();
    const f = byId(id);
    toast(`「${f.name}」安装成功，已加入侧边栏「我的功能」`);
  }
  async function uninstall(id) {
    const f = byId(id);
    confirmDialog('卸载功能', `确定卸载「${f.name}」吗？卸载后侧边栏入口与看板挂件将移除，该功能产生的数据会保留，重新安装后可继续使用。`, async () => {
      state.installed = state.installed.filter((x) => x !== id);
      state.pinned = state.pinned.filter((x) => x !== id);
      await saveState();
      toast(`「${f.name}」已卸载`, 'warn');
    }, '卸载');
  }
  async function togglePin(id) {
    if (state.pinned.indexOf(id) >= 0) state.pinned = state.pinned.filter((x) => x !== id);
    else {
      if (state.pinned.length >= 8) return toast('快捷栏最多固定 8 个功能', 'warn');
      state.pinned.push(id);
    }
    await saveState();
  }
  function installedList() {
    return state.installed.map(byId).filter(Boolean);
  }

  /* ---------- 打开功能面板（内置功能免安装直接打开） ---------- */
  function open(id) {
    const f = byId(id) || builtinById(id);
    if (!f) return;
    if (!isInstalled(id) && !builtinById(id)) { toast('该功能尚未安装', 'warn'); return; }
    const m = modal({ title: f.name, icon: f.icon, wide: true, body: '' });
    Promise.resolve(f.panel(m.body)).catch((e) => { console.error(e); toast('功能面板加载失败：' + e.message, 'err'); });
  }

  /* ============================================================
   * 功能中心页面
   * ============================================================ */
  async function pageFeatures(root) {
    let cat = '全部', kw = '', onlyInstalled = false;
    function draw() {
      const recCount = LIST.filter((f) => f.recommended).length;
      const cats = ['全部'].concat(Object.keys(CATS));
      const shown = LIST.filter((f) =>
        (cat === '全部' || f.cat === cat) &&
        (!onlyInstalled || isInstalled(f.id)) &&
        (!kw || (f.name + f.desc).indexOf(kw) >= 0)
      );
      root.innerHTML = `
        <div class="page">
          <div class="page-head">
            <div>
              <div class="page-title"><span class="ico">${icon('plus', 18)}</span>功能中心</div>
              <div class="page-desc">为烘干、仓储、贸易场景推荐的实用功能，点选安装后即时生效。</div>
            </div>
            <div class="page-actions">
              <span class="feat-stat">共 ${LIST.length} 项 · 已安装 ${state.installed.length} 项 · 推荐 ${recCount} 项</span>
            </div>
          </div>

          <div class="fc-toolbar card card-pad">
            <div class="fc-chips">
              ${cats.map((c) => `<button class="chip ${cat === c ? 'on' : ''}" data-cat="${c}">${c}</button>`).join('')}
            </div>
            <div class="fc-search">
              ${icon('search', 14)}
              <input id="fcKw" placeholder="搜索功能名称或描述…" value="${kw}">
            </div>
            <button class="chip ${onlyInstalled ? 'on' : ''}" id="fcOnly">只看已安装</button>
          </div>

          <div class="feat-grid">
            ${shown.length ? shown.map((f) => {
              const on = isInstalled(f.id);
              const pinned = state.pinned.indexOf(f.id) >= 0;
              const color = CATS[f.cat].color;
              return `
              <div class="feat-card ${on ? 'on' : ''}" data-id="${f.id}">
                <div class="feat-ico" style="background:${color}1a;color:${color}">${icon(f.icon, 22)}</div>
                <div class="feat-main">
                  <div class="feat-name">${f.name}${f.recommended ? '<span class="feat-rec">为你推荐</span>' : ''}${on ? '<span class="feat-on-tag">已安装</span>' : ''}</div>
                  <div class="feat-desc">${f.desc}</div>
                  <div class="feat-meta">
                    <span class="feat-cat" style="color:${color};background:${color}14">${f.cat}</span>
                    <span class="feat-size">${f.size}</span>
                    ${f.widgetFn ? '<span class="feat-size">看板挂件</span>' : ''}
                  </div>
                </div>
                <div class="feat-act">
                  ${on ? `
                    <button class="btn btn-sm btn-primary" data-a="open">打开</button>
                    <button class="btn btn-sm btn-ghost" data-a="pin" title="${pinned ? '取消固定' : '固定到工作台快捷栏'}">${pinned ? '★ 已固定' : '☆ 固定'}</button>
                    <button class="btn btn-sm btn-ghost danger" data-a="uninstall">卸载</button>`
                    : `<button class="btn btn-sm btn-primary" data-a="install">${icon('download', 13)} 安装</button>`}
                </div>
              </div>`;
            }).join('') : '<div style="grid-column:1/-1;text-align:center;padding:50px;color:var(--text-3)">没有匹配的功能</div>'}
          </div>
        </div>`;

      $$('[data-cat]', root).forEach((b) => b.onclick = () => { cat = b.dataset.cat; draw(); });
      $('#fcOnly', root).onclick = () => { onlyInstalled = !onlyInstalled; draw(); };
      $('#fcKw', root).oninput = (e) => { kw = e.target.value.trim(); draw(); $('#fcKw', root).focus(); };
      $$('.feat-card', root).forEach((card) => {
        const id = card.dataset.id;
        $$('[data-a]', card).forEach((b) => b.onclick = async (e) => {
          e.stopPropagation();
          const a = b.dataset.a;
          if (a === 'install') { await install(id); draw(); }
          if (a === 'uninstall') { await uninstall(id); draw(); }
          if (a === 'pin') { await togglePin(id); draw(); }
          if (a === 'open') { open(id); }
        });
        card.onclick = () => { if (isInstalled(id)) open(id); else { install(id).then(draw); } };
      });
    }
    await loadState();
    draw();
    // 状态变化（安装 / 卸载 / 固定，以及其他页面改功能数据如登记合同）时自动重绘功能中心。
    // 注意：root 是共享的 #view 容器、始终 connected，必须再判断当前路由——
    // 否则用户离开功能中心后，别的页面一旦触发状态变化就会把功能中心重绘到当前页上。
    centerRedraw = () => {
      if (root.isConnected && (location.hash.replace(/^#\/?/, '') || 'dashboard') === 'features') draw();
    };
  }

  /* ============================================================
   * 工作台：已安装功能的数据看板挂件
   * ============================================================ */
  async function renderWidgets(el) {
    if (!el) return;
    const withWidget = installedList().filter((f) => f.widgetFn);
    if (!withWidget.length) { el.innerHTML = ''; return; }
    el.innerHTML = withWidget.map((f) => `
      <div class="card chart-box widget-card">
        <div class="panel-head" style="padding:0 0 10px;border:none">
          <div class="panel-title">${icon(f.icon, 16)}${f.name}</div>
          <button class="btn-link" data-id="${f.id}">打开 →</button>
        </div>
        <div class="widget-body" data-w="${f.id}"></div>
      </div>`).join('');
    for (const f of withWidget) {
      const box = $(`[data-w="${f.id}"]`, el);
      try { await f.widgetFn(box); } catch (e) { console.error(e); }
    }
    $$('[data-id]', el).forEach((b) => b.onclick = () => open(b.dataset.id));
  }

  /* ---------- 对外暴露 ---------- */
  window.features = {
    LIST, BUILTIN, CATS,
    load: loadState,
    isInstalled, installedList,
    install, uninstall, togglePin, open,
    pageFeatures, renderWidgets,
    onChange: (cb) => listeners.push(cb),
    refresh: () => emit()
  };
  window.pages = window.pages || {};
  window.pages.features = pageFeatures;

  loadState();
})(window);
