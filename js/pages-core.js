/* ============================================================
 * pages-core.js — 工作台 / 报表中心 / 系统管理
 * ============================================================ */
(function (window) {
  'use strict';
  const { api, summary, STATUS } = window.store;
  const { icon, toast, modal, confirmDialog, fmt, formData, exportCSV } = window.ui;
  const S = window.store.STATUS;

  /* ============================================================
   * 利润逐单明细（核对用：每张出库单用哪个采购价、成本多少、利润多少）
   * ============================================================ */
  async function profitDetailModal(date) {
    const SRC_TEXT = { truck: '同车号入库', none: '无匹配入库车号' };
    const list = await api.profitDetail(date);
    const matchDays = await api.truckMatchDays();
    const ruleText = matchDays === 0
      ? '<b>严格同日校验</b>：只有<b>同一天</b>有该车号入库才配对，不跨天沿用旧价（每天进出吨数一致时最准）'
      : matchDays < 0
        ? '<b>不限日期</b>：当天没送粮就向前沿用最近一次该车号的入库价（不论隔多少天）'
        : `<b>允许向前沿用 ${matchDays} 天内</b>：当天没送粮时，取不晚于本单、且相距不超过 ${matchDays} 天的那笔入库价`;
    const sum = (f) => Math.round(list.reduce((a, x) => a + (+x[f] || 0), 0) * 100) / 100;
    const tons = Math.round(list.reduce((a, x) => a + (+x.tons || 0), 0) * 1000) / 1000;
    const profit = sum('profit');
    const unmatched = list.filter((x) => !x.counted).length;
    const m = modal({
      title: `${date} 利润明细（${list.length} 张出库单）`, icon: 'chart', wide: true,
      body: `
        <div style="font-size:12px;color:var(--text-2);margin-bottom:10px">
          口径：<b>按车号配对 + 日期校验</b> —— 每张出库单按自己的<b>车号</b>去找同一辆车的入库单，
          <b>单张利润 = 出库货款（不含我方代垫运费） − 出库吨数 × 该车号的入库采购单价</b>。
          同一车号会重复出现（这辆车天天来），所以配对时必须再校验<b>日期</b>：当前规则 —— ${ruleText}。
          <b>车号或日期校验不通过时不计利润</b>（标「未计」，底色高亮），并在「单价来源」里注明该车号最近一次入库是哪天、早于/晚于本单多少天，
          便于判断是<b>车号填错</b>还是<b>入库还没补录</b>。已作废单据不参与计算。
        </div>
        <div style="overflow:auto;max-height:52vh">
          <table class="table">
            <thead><tr>
              <th>出库单号</th><th>车号</th><th>买家</th><th class="num">出库吨数</th>
              <th class="num">销售单价</th><th class="num">货款(元)</th>
              <th class="num">入库吨数</th><th>入库单号</th><th>入库日期</th><th class="num">间隔</th>
              <th class="num">采购单价</th><th>单价来源</th><th class="num">采购成本(元)</th><th class="num">利润(元)</th>
            </tr></thead>
            <tbody>
              ${list.length ? list.map((x) => `<tr${x.counted ? '' : ' style="background:var(--orange-bg)"'}>
                <td>${x.ticketNo}${x.status === 'rejected' ? ' <span class="badge b-red">作废</span>' : ''}</td>
                <td><b>${x.truckNo || '-'}</b></td>
                <td>${x.buyer || '-'}</td>
                <td class="num">${fmt.num(x.tons, 3)}</td>
                <td class="num">${fmt.int(x.salePrice)}</td>
                <td class="num">${fmt.money(x.goods)}</td>
                <td class="num">${x.counted ? fmt.num(x.buyTons, 3) + (x.overTons ? ' <span class="badge b-amber" title="出库吨数大于该车号当天入库吨数，请核对车号或补录入库">超</span>' : '') : '-'}</td>
                <td>${x.counted ? ((x.buyTickets || []).join('、') || '-') : '-'}</td>
                <td>${x.counted ? (x.costPriceDate || '-') : (x.nearestDate ? `<span style="color:var(--orange)">${x.nearestDate}</span>` : '-')}</td>
                <td class="num">${x.counted ? (x.gapDays === 0 ? '当天' : `${x.gapDays} 天前`) : (x.nearestDays != null ? `<span style="color:var(--orange)">${x.nearestAfter ? '晚' : '早'}${Math.abs(x.nearestDays)} 天</span>` : '-')}</td>
                <td class="num">${x.costPrice ? fmt.int(x.costPrice) : '-'}</td>
                <td>${x.costPriceLabel || SRC_TEXT[x.costPriceSrc] || x.costPriceSrc}</td>
                <td class="num">${x.counted ? fmt.money(x.cost) : '-'}</td>
                <td class="num" style="color:${x.profit >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600">${x.counted ? (x.profit >= 0 ? '' : '-') + fmt.money(Math.abs(x.profit)) : '未计'}</td>
              </tr>`).join('') + `<tr style="font-weight:700;border-top:2px solid var(--border)">
                <td colspan="3">合计${unmatched ? `（${unmatched} 张车号/日期校验未通过，未计利润）` : ''}</td>
                <td class="num">${fmt.num(tons, 3)}</td><td class="num">—</td>
                <td class="num">${fmt.money(sum('goods'))}</td><td class="num">—</td><td>—</td><td>—</td><td>—</td><td class="num">—</td><td>—</td>
                <td class="num">${fmt.money(sum('cost'))}</td>
                <td class="num" style="color:${profit >= 0 ? 'var(--green)' : 'var(--red)'}">${profit >= 0 ? '' : '-'}${fmt.money(Math.abs(profit))}</td>
              </tr>` : '<tr><td colspan="14" class="empty">该日没有已结算的出库单</td></tr>'}
            </tbody>
          </table>
        </div>`,
      foot: (() => {
        const f = document.createElement('div');
        f.innerHTML = '<div style="flex:1"></div><button class="btn btn-primary" data-a="c">关闭</button>';
        f.style.cssText = 'display:flex;gap:10px;width:100%';
        f.querySelector('[data-a="c"]').onclick = () => m.close();
        return f;
      })()
    });
  }

  /* ============================================================
   * 工作台 Dashboard
   * ============================================================ */
  async function pageDashboard(root) {
    let scope = 'today';

    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('grid', 18)}</span>工作台</div>
            <div class="page-desc" id="dashGreet"></div>
          </div>
          <div class="page-actions">
            <div class="seg" id="scopeSeg">
              <button class="btn btn-sm ${scope === 'today' ? 'btn-primary' : 'btn-ghost'}" data-scope="today">今日</button>
              <button class="btn btn-sm ${scope === 'month' ? 'btn-primary' : 'btn-ghost'}" data-scope="month">本月</button>
            </div>
            <button class="btn btn-ghost" id="btnRefresh">${icon('refresh', 14)} 刷新</button>
          </div>
        </div>

        <div class="kpi-grid k6" id="kpiGrid"></div>

        <div id="widgetRow" class="widget-row"></div>

        <div class="chart-row">
          <div class="card chart-box">
            <div class="panel-head" style="padding:0 0 10px;border:none">
              <div class="panel-title">${icon('warehouse', 16)}粮食货位统计</div>
              <span class="panel-sub">仓容(吨) = 累计入库吨数</span>
            </div>
            <div id="chartPos"></div>
          </div>
          <div class="card chart-box">
            <div class="panel-head" style="padding:0 0 10px;border:none">
              <div class="panel-title">${icon('coin', 16)}每日利润</div>
              <span class="panel-sub">出库应收 − 吨数×货位采购价 · 近30日（多日利润见「报表中心-利润分析」）· 元</span>
            </div>
            <div id="chartPrice"></div>
            <div class="chart-legend" id="legendProfit"></div>
          </div>
        </div>

        <div class="card">
          <div class="panel-head">
            <div class="panel-title">${icon('clock', 16)}最近作业动态</div>
            <button class="btn-link" id="moreLogs">查看全部日志 →</button>
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>时间</th><th>模块</th><th>操作</th><th>详情</th><th>操作人</th></tr></thead>
            <tbody id="recentLogs"></tbody>
          </table></div>
        </div>
      </div>`;

    const greet = document.getElementById('dashGreet');
    const h = new Date().getHours();
    greet.textContent = `${h < 11 ? '早上好' : h < 14 ? '中午好' : h < 18 ? '下午好' : '晚上好'}，${(await api.me()).name}！今天是 ${window.store.today()}，业务数据实时汇总如下。`;

    document.getElementById('btnRefresh').onclick = () => { render(); toast('数据已刷新', 'info'); };
    document.getElementById('moreLogs').onclick = () => location.hash = '#/system';

    async function render() {
      let fin = {};
      try { fin = await api.positionFinance(); } catch (e) { fin = {}; }
      const positions = window.store.positions();
      const totalProfit = Math.round(positions.reduce((sum, p) => sum + ((fin[p.id] || {}).profit || 0), 0) * 100) / 100;
      const s = summary(scope);
      // 卡片一律显示真实精确值，不做四舍五入：
      // 吨数按数据本身的 3 位小数（kg 精度）展示；金额按「元·到分」展示（不再折算万元、不再四舍五入到百位）
      const kpis = [
        { cls: 'k-blue', label: '入库结算数据', value: fmt.num(s.inWeight, 3), unit: '吨', trend: `${s.inCount} 车 · 在办 ${s.pendingInTotal} 单` },
        { cls: 'k-amber', label: '入库结算金额', value: fmt.num(s.inAmount, 2), unit: '元', trend: `均价 ${s.inWeight ? fmt.num(s.inAmount / s.inWeight, 2) : 0} 元/吨` },
        { cls: 'k-indigo', label: '出库结算数量', value: fmt.num(s.outWeight, 3), unit: '吨', trend: `${s.outCount} 车 · 在办 ${s.pendingOutTotal} 单` },
        { cls: 'k-teal', label: '待收货款', value: fmt.num(s.unpaidOut, 2), unit: '元', trend: `${s.unpaidOutCount} 笔未收款` },
        { cls: 'k-rose', label: '出库结算金额', value: fmt.num(s.outAmount, 2), unit: '元', trend: `均价 ${s.outWeight ? fmt.num(s.outAmount / s.outWeight, 2) : 0} 元/吨` },
        { cls: 'k-purple', label: '累计总利润', value: fmt.num(totalProfit, 2), unit: '元', trend: `${totalProfit >= 0 ? '已售实现 · 盈利' : '已售实现 · 亏损'} ${fmt.money(Math.abs(totalProfit))}` }
      ];
      document.getElementById('kpiGrid').innerHTML = kpis.map((k) => `
        <div class="kpi ${k.cls}">
          <div class="k-label">${k.label}</div>
          <div><span class="k-value">${k.value}</span><span class="k-unit">${k.unit}</span></div>
          <div class="k-trend">${k.trend}</div>
        </div>`).join('');
      document.querySelectorAll('[data-scope]').forEach((b) => b.onclick = () => { scope = b.dataset.scope; render(); });

      // 图表：货位（展示「仓容(吨)」= 各货位累计入库吨数，而非当前库存）
      window.charts.barChart(document.getElementById('chartPos'), {
        items: positions.map((p) => {
          // 仓容(吨) = 各货位累计入库吨数，展示真实精确值（不四舍五入）
          const cap = (fin[p.id] || {}).tons || 0;
          return {
            label: p.name,
            value: cap,
            color: (p.capacity ? cap / p.capacity : 0) > 0.85 ? '#ea580c' : '#2563eb'
          };
        }),
        unit: '吨'
      });

      // 图表：每日利润（口径统一走 api.profitDaily：逐张出库单 货款 − 吨数 × 采购单价；
      // ① 成本随销售结转，不按「当日收入 − 当日采购支出」轧差（否则成本记在入库日、收入记在出库日，利润全堆到出库当天）
      // ② 收入取货款，剔除我方代垫运费（运费一进一出，不构成利润）
      // ③ 库点无采购记录时取同品种加权采购价；仍无采购价则不记利润，避免把销售额全额算成利润）
      api.profitDaily().then(async (res) => {
        const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const DAYS = 30;
        const map = {};
        (res.rows || []).forEach((d) => { map[d.date] = d; });
        const labels = [], profit = [], cum = [];
        let acc = 0;
        for (let i = DAYS - 1; i >= 0; i--) {
          const d = new Date(); d.setDate(d.getDate() - i);
          const key = ymd(d);
          labels.push(key.slice(5));
          const dayProfit = (map[key] || {}).profit || 0;
          acc = Math.round((acc + dayProfit) * 100) / 100;
          profit.push(dayProfit);
          cum.push(acc);
        }
        window.charts.lineChart(document.getElementById('chartPrice'), {
          labels,
          series: [{ name: '每日利润', color: '#16a34a', data: profit }],
          unit: ' 元', height: 230
        });
        const total = cum[cum.length - 1] || 0;
        const totalTxt = fmt.num(total, 2) + ' 元';
        const noCost = (res.noCostTons || 0) > 0.009
          ? ` · <span style="color:var(--orange)" title="这些出库单的车号或日期校验未通过（配不到入库单），系统不计利润">${fmt.num(res.noCostTons, 1)} 吨未匹配入库车号未计利润</span>` : '';
        const md = res.matchDays;
        const mdText = md === 0 ? '仅当天' : md < 0 ? '不限' : `${md} 天内`;
        // 本图只画近 30 个自然日；工作台 KPI 是全期累计。两者不等时明确说明是「范围差异」而非数据不一致。
        const allDaysProfit = Math.round((res.rows || []).reduce((a, d) => a + (+d.profit || 0), 0) * 100) / 100;
        const scopeNote = Math.abs(allDaysProfit - total) > 0.009
          ? ` · <span style="color:var(--text-3)">全期累计总利润 ${fmt.num(allDaysProfit, 2)} 元（工作台 KPI 口径；本图仅近 30 日，相差 ${fmt.num(allDaysProfit - total, 2)} 元属日期范围差异）</span>`
          : ` · <span style="color:var(--text-3)">与工作台「累计总利润」一致（全部出库均在近 30 日内）</span>`;
        document.getElementById('legendProfit').innerHTML =
          `<span style="color:${total >= 0 ? 'var(--green)' : 'var(--red)'}">近30日累计利润 ${totalTxt}</span>`
          + `<span style="color:var(--text-3)"> · 计价：按车号配对（出库车号 vs 入库车号） · 日期校验：${mdText}</span>${noCost}${scopeNote}`;
      });

      // 最近日志
      api.logs().then((logs) => {
        document.getElementById('recentLogs').innerHTML = logs.slice(0, 8).map((l) => `
          <tr><td class="num">${l.time}</td><td><span class="badge b-gray">${l.module}</span></td>
          <td>${l.action}</td><td style="max-width:340px;overflow:hidden;text-overflow:ellipsis">${l.detail}</td>
          <td>${l.user}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">暂无记录</td></tr>';
      });

      // 功能中心：已安装功能的数据看板挂件（快捷栏入口已按需求关闭）
      window.features.renderWidgets(document.getElementById('widgetRow'));
    }
    render();
  }

  /* ============================================================
   * 报表中心
   * ============================================================ */
  async function pageReports(root) {
    let tab = 'inbound';
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('chart', 18)}</span>报表中心</div>
            <div class="page-desc">出入库明细、库存台账与利润分析，字段与出入库登记表单一致，支持按日期筛选、行内编辑与 CSV 导出</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-ghost" id="btnExport">${icon('download', 14)} 导出 CSV</button>
          </div>
        </div>
        <div class="card" style="margin-bottom:14px">
          <div class="panel-head" style="gap:6px">
            <div style="display:flex;gap:6px;flex-wrap:wrap">
              ${[['inbound', '入库明细'], ['outbound', '出库明细'], ['stock', '库存台账'], ['profit', '利润分析']]
                .map(([k, n]) => `<button class="btn btn-sm ${tab === k ? 'btn-primary' : 'btn-ghost'}" data-tab="${k}">${n}</button>`).join('')}
            </div>
            <div style="display:flex;gap:8px;align-items:flex-end;flex-wrap:wrap">
              <div class="form-item"><label>开始日期</label><input type="date" id="fFrom" value=""></div>
              <div class="form-item"><label>结束日期</label><input type="date" id="fTo" value=""></div>
              <div class="form-item" style="align-self:flex-end">
                <label>快捷范围</label>
                <div style="display:flex;gap:6px">
                  <button class="btn btn-xs btn-ghost" data-range="all">全部</button>
                  <button class="btn btn-xs btn-ghost" data-range="month">本月</button>
                  <button class="btn btn-xs btn-ghost" data-range="year">本年</button>
                </div>
              </div>
            </div>
          </div>
        </div>
        <div class="card" id="genericCard" style="margin-bottom:14px">
          <div class="tbl-wrap"><table class="tbl">
            <thead id="tblHead"></thead><tbody id="tblBody"></tbody><tfoot id="tblFoot"></tfoot>
          </table></div>
        </div>
        <div class="card" id="profitCard" style="margin-bottom:14px;display:none">
          <div class="panel-head">
            <div class="panel-title">${icon('coin', 16)}利润分析</div>
            <span class="panel-sub" id="profitRange"></span>
          </div>
          <div id="profitMethodBar" style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px"></div>
          <div class="kpi-grid" id="profitKpi" style="grid-template-columns:repeat(4,1fr);margin-bottom:12px"></div>
          <div id="profitCheck" style="margin:-4px 0 12px"></div>
          <div id="chartProfit" style="margin-bottom:8px"></div>
          <div class="tbl-wrap"><table class="tbl">
            <thead id="profitHead"></thead><tbody id="profitBody"></tbody>
          </table></div>
        </div>
      </div>`;

    root.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { tab = b.dataset.tab; render(); });
    root.querySelector('#btnExport').onclick = exportCurrent;
    const fFrom = root.querySelector('#fFrom'), fTo = root.querySelector('#fTo');
    const rangeBtns = root.querySelectorAll('[data-range]');
    // 默认「全部」：开始/结束留空即不过滤，避免历史收购/销售数据被默认本月范围隐藏
    function setRangeActive(r) { rangeBtns.forEach((b) => b.classList.toggle('btn-primary', b.dataset.range === r)); }
    function applyRange(r) {
      const now = new Date();
      const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      if (r === 'month') { fFrom.value = `${ym}-01`; fTo.value = window.store.today(); }
      else if (r === 'year') { fFrom.value = `${now.getFullYear()}-01-01`; fTo.value = window.store.today(); }
      else { fFrom.value = ''; fTo.value = ''; }
      setRangeActive(r); render();
    }
    rangeBtns.forEach((b) => b.onclick = () => applyRange(b.dataset.range));
    // 手动改日期时清除快捷范围高亮
    const clearRange = () => setRangeActive('');
    fFrom.onchange = () => { clearRange(); render(); };
    fTo.onchange = () => { clearRange(); render(); };
    applyRange('all');

    let currentRows = [];
    function exportCurrent() {
      if (!currentRows.length) return toast('暂无数据可导出', 'warn');
      exportCSV(`报表_${tab}_${window.store.today()}.csv`, currentRows);
      toast('CSV 已导出', 'ok');
    }

    // 支付进度：兼容部分收款（无 paid 字段的历史数据按 payStatus 全收 / 未收处理）
    const paidOf = (s) => (s ? (s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0)) : 0);
    const leftOf = (s) => (s ? Math.round(((s.amount || 0) - paidOf(s)) * 100) / 100 : 0);
    const invText = (v) => (v === 'pending' ? '未开票' : v === 'done' ? '已开票' : '不要');

    async function render() {
      const from = root.querySelector('#fFrom').value, to = root.querySelector('#fTo').value;
      const head = root.querySelector('#tblHead'), body = root.querySelector('#tblBody');
      const foot = root.querySelector('#tblFoot');
      if (foot) foot.innerHTML = '';
      const V = window.store.varietyOf;
      const isProfit = (tab === 'profit');
      const genericCard = root.querySelector('#genericCard');
      const profitCard = root.querySelector('#profitCard');
      if (genericCard) genericCard.style.display = isProfit ? 'none' : '';
      if (profitCard) profitCard.style.display = isProfit ? '' : 'none';

      // 报表与出入库登记表单联动：字段一一对应，行内可直接调起登记表单修改
      if (tab === 'inbound') {
        const [list, poss, stl] = await Promise.all([
          api.inboundList({ dateFrom: from, dateTo: to }), api.positions(), api.settlements()
        ]);
        const posName = {}; poss.forEach((p) => { posName[p.id] = p.name; });
        const stOf = {}; stl.forEach((s) => { if (s.type === 'inbound' && s.refId) stOf[s.refId] = s; });
        const rows = list.map((r) => {
          const s = r.settle || stOf[r.id] || null;
          const tons = s ? (s.netWeight || s.weight) : (r.gross && r.tare ? Math.round((r.gross.weight - r.tare.weight) * 1000) / 1000 : null);
          return { r, s, tons, paid: paidOf(s), left: leftOf(s) };
        });
        head.innerHTML = '<tr><th>单号</th><th>登记日期</th><th>车牌</th><th>司机</th><th>电话</th><th>供货方</th><th>收购货位</th><th>品种</th>'
          + '<th class="num">吨数(吨)</th><th class="num">单价(元)</th><th class="num">金额(元)</th><th class="num">已付(元)</th><th class="num">欠款(元)</th>'
          + '<th>发票</th><th>状态</th><th>备注</th><th>操作</th></tr>';
        body.innerHTML = rows.map(({ r, s, tons, paid, left }) => {
          return `<tr data-id="${r.id}">
          <td><b>${r.ticketNo}</b></td>
          <td class="num">${(r.createTime || '').slice(0, 10)}</td>
          <td>${r.plate || '-'}</td><td>${r.driver || '-'}</td><td>${r.phone || '-'}</td><td>${r.seller || '-'}</td>
          <td>${posName[r.positionId] || '-'}</td><td>${V(r.variety).name}</td>
          <td class="num">${tons == null ? '-' : fmt.num(tons)}</td>
          <td class="num">${s ? fmt.int(s.price) : '-'}</td>
          <td class="num" style="font-weight:700">${s ? fmt.money(s.amount) : '-'}</td>
          <td class="num" style="color:var(--green)">${s ? fmt.money(paid) : '-'}</td>
          <td class="num" style="color:${left > 0.009 ? 'var(--red)' : 'var(--text-3)'}">${s ? fmt.money(left) : '-'}</td>
          <td>${s ? invText(s.invoice) : '-'}</td>
          <td><span class="badge ${S.inbound[r.status].badge}">${S.inbound[r.status].label}</span></td>
          <td title="${(r.remark || '').replace(/"/g, '&quot;')}">${r.remark || '-'}</td>
          <td><button class="btn btn-xs btn-ghost" data-edit-in="${r.id}">编辑</button></td></tr>`;
        }).join('') || '<tr><td colspan="16" class="empty">暂无数据</td></tr>';
        body.querySelectorAll('[data-edit-in]').forEach((b) => b.onclick = () => {
          const rec = list.find((r) => r.id === b.dataset.editIn);
          if (rec && window.inboundCreateModal) window.inboundCreateModal(render, null, rec);
        });
        const sumTons = rows.reduce((a, x) => a + (x.tons || 0), 0);
        const sumAmt = rows.reduce((a, x) => a + ((x.s && x.s.amount) || 0), 0);
        const sumPaid = rows.reduce((a, x) => a + x.paid, 0);
        const sumLeft = rows.reduce((a, x) => a + x.left, 0);
        if (foot) foot.innerHTML = rows.length ? `<tr style="font-weight:700">
          <td colspan="7">合计（${rows.length} 笔）</td>
          <td class="num">${fmt.num(Math.round(sumTons * 1000) / 1000)}</td><td class="num">—</td>
          <td class="num">${fmt.money(Math.round(sumAmt * 100) / 100)}</td>
          <td class="num" style="color:var(--green)">${fmt.money(Math.round(sumPaid * 100) / 100)}</td>
          <td class="num" style="color:var(--red)">${fmt.money(Math.round(sumLeft * 100) / 100)}</td>
          <td colspan="4"></td></tr>` : '';
        currentRows = [['单号', '登记日期', '车牌', '司机', '电话', '供货方', '收购货位', '品种', '吨数', '单价', '金额', '已付', '欠款', '发票', '状态', '备注', '登记时间'],
          ...rows.map(({ r, s, tons, paid, left }) => [r.ticketNo, (r.createTime || '').slice(0, 10), r.plate, r.driver, r.phone, r.seller || '',
            posName[r.positionId] || '', V(r.variety).name, tons == null ? '' : tons, s ? s.price : '', s ? s.amount : '', paid, left,
            s ? invText(s.invoice) : '', S.inbound[r.status].label, r.remark || '', r.createTime])];
      } else if (tab === 'outbound') {
        const [list, poss, stl] = await Promise.all([
          api.outboundList({ dateFrom: from, dateTo: to }), api.positions(), api.settlements()
        ]);
        const posName = {}; poss.forEach((p) => { posName[p.id] = p.name; });
        const stOf = {}; stl.forEach((s) => { if (s.type === 'outbound' && s.refId) stOf[s.refId] = s; });
        const rows = list.map((r) => {
          const s = r.settle || stOf[r.id] || null;
          const tons = s ? (s.netWeight || s.weight) : (r.gross && r.tare ? Math.round((r.gross.weight - r.tare.weight) * 1000) / 1000 : (r.planWeight || null));
          return { r, s, tons, paid: paidOf(s), left: leftOf(s) };
        });
        head.innerHTML = '<tr><th>单号</th><th>登记日期</th><th>车号</th><th>买家</th><th>发货货位</th><th>品种</th>'
          + '<th class="num">吨数(吨)</th><th class="num">单价(元)</th><th class="num">货款(元)</th><th class="num">运费(元)</th><th class="num">应收(元)</th>'
          + '<th class="num">已收(元)</th><th class="num">欠款(元)</th><th>发票</th><th>状态</th><th>备注</th><th>操作</th></tr>';
        body.innerHTML = rows.map(({ r, s, tons, paid, left }) => {
          const fr = s ? (s.freight || 0) : 0;
          const frTxt = fr ? `${fmt.money(fr)}${s.freightPayer === 'self' ? '(我付)' : '(对方付)'}` : '-';
          return `<tr data-id="${r.id}">
          <td><b>${r.ticketNo}</b></td>
          <td class="num">${(r.createTime || '').slice(0, 10)}</td>
          <td>${r.truckNo || '-'}</td><td>${r.buyer || '-'}</td>
          <td>${posName[r.positionId] || '-'}</td><td>${V(r.variety).name}</td>
          <td class="num">${tons == null ? '-' : fmt.num(tons)}</td>
          <td class="num">${s ? fmt.int(s.price) : (r.price ? fmt.int(r.price) : '-')}</td>
          <td class="num">${s ? fmt.money(s.goodsAmount != null ? s.goodsAmount : s.amount) : '-'}</td>
          <td class="num">${frTxt}</td>
          <td class="num" style="font-weight:700">${s ? fmt.money(s.amount) : '-'}</td>
          <td class="num" style="color:var(--green)">${s ? fmt.money(paid) : '-'}</td>
          <td class="num" style="color:${left > 0.009 ? 'var(--red)' : 'var(--text-3)'}">${s ? fmt.money(left) : '-'}</td>
          <td>${s ? invText(s.invoice) : '-'}</td>
          <td><span class="badge ${S.outbound[r.status].badge}">${S.outbound[r.status].label}</span></td>
          <td title="${(r.remark || '').replace(/"/g, '&quot;')}">${r.remark || '-'}</td>
          <td><button class="btn btn-xs btn-ghost" data-edit-out="${r.id}">编辑</button></td></tr>`;
        }).join('') || '<tr><td colspan="16" class="empty">暂无数据</td></tr>';
        body.querySelectorAll('[data-edit-out]').forEach((b) => b.onclick = () => {
          const rec = list.find((r) => r.id === b.dataset.editOut);
          if (rec && window.outboundCreateModal) window.outboundCreateModal(render, rec);
        });
        const sumTons = rows.reduce((a, x) => a + (x.tons || 0), 0);
        const sumAmt = rows.reduce((a, x) => a + ((x.s && x.s.amount) || 0), 0);
        const sumPaid = rows.reduce((a, x) => a + x.paid, 0);
        const sumLeft = rows.reduce((a, x) => a + x.left, 0);
        if (foot) foot.innerHTML = rows.length ? `<tr style="font-weight:700">
          <td colspan="6">合计（${rows.length} 笔）</td>
          <td class="num">${fmt.num(Math.round(sumTons * 1000) / 1000)}</td><td class="num">—</td><td class="num">—</td><td class="num">—</td>
          <td class="num">${fmt.money(Math.round(sumAmt * 100) / 100)}</td>
          <td class="num" style="color:var(--green)">${fmt.money(Math.round(sumPaid * 100) / 100)}</td>
          <td class="num" style="color:var(--red)">${fmt.money(Math.round(sumLeft * 100) / 100)}</td>
          <td colspan="4"></td></tr>` : '';
        currentRows = [['单号', '登记日期', '车号', '买家', '发货货位', '品种', '吨数', '单价', '货款', '运费', '应收', '已收', '欠款', '发票', '状态', '备注', '登记时间'],
          ...rows.map(({ r, s, tons, paid, left }) => [r.ticketNo, (r.createTime || '').slice(0, 10), r.truckNo, r.buyer,
            posName[r.positionId] || '', V(r.variety).name, tons == null ? '' : tons, s ? s.price : (r.price || ''),
            s ? (s.goodsAmount != null ? s.goodsAmount : s.amount) : '', s ? (s.freight || 0) : '', s ? s.amount : '', paid, left,
            s ? invText(s.invoice) : '', S.outbound[r.status].label, r.remark || '', r.createTime])];
      } else if (tab === 'profit') {
        // 唯一口径：按车号配对 + 日期校验（同一车号会重复出现，必须再校验日期才不会串价）
        const bar = root.querySelector('#profitMethodBar');
        const matchDays = await api.truckMatchDays();
        if (bar) {
          const opts = [
            [0, '仅当天', '严格同日校验：只有同一天有该车号入库才配对，不跨天沿用旧价'],
            [3, '3 天内', '当天没送粮时，可向前沿用 3 天内该车号的入库价'],
            [7, '7 天内', '当天没送粮时，可向前沿用 7 天内该车号的入库价'],
            [30, '30 天内', '当天没送粮时，可向前沿用 30 天内该车号的入库价'],
            [-1, '不限', '当天没送粮时，向前沿用最近一次该车号的入库价（不论隔多少天）']
          ];
          bar.innerHTML = `<span class="badge b-blue">计价方式：按车号配对</span>
            <span style="font-size:12px;color:var(--text-2)">日期校验</span>
            ${opts.map(([v, n, tip]) => `<button class="btn btn-xs ${matchDays === v ? 'btn-primary' : 'btn-ghost'}" data-md="${v}" title="${tip}">${n}</button>`).join('')}
            <span style="font-size:12px;color:var(--text-3)">${matchDays === 0 ? '只有同一天有这辆车入库才配对' : matchDays < 0 ? '可跨天沿用最近一次该车号的入库价' : `可向前沿用 ${matchDays} 天内该车号的入库价`}；校验不通过不计利润</span>`;
          bar.querySelectorAll('[data-md]').forEach((b) => b.onclick = async () => {
            await api.settingsSave({ truckMatchDays: +b.dataset.md });
            toast(+b.dataset.md === 0 ? '日期校验已设为「仅当天」：只配对同车号当日入库' : `日期校验已设为「${b.textContent}」`);
            render();
          });
        }
        const pres = await api.profitDaily();
        const byDay = {};
        (pres.rows || []).forEach((d) => { byDay[d.date] = d; });
        const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        const dayKeys = Object.keys(byDay).sort();
        const fromD = from || (dayKeys[0] || window.store.today());
        const toD = to || (dayKeys[dayKeys.length - 1] || window.store.today());
        const start = new Date(fromD + 'T00:00:00');
        const end = new Date(toD + 'T00:00:00');
        const labels = [], daily = [], cum = [], rows = [];
        let acc = 0, profitDays = 0, lossDays = 0;
        let sumRev = 0, sumCost = 0, sumTons = 0, sumNoCost = 0;
        for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
          const key = ymd(d);
          const o = byDay[key] || { profit: 0, revenue: 0, cost: 0, tons: 0, noCostTons: 0, freight: 0 };
          const dp = o.profit || 0;
          labels.push(key.slice(5));
          daily.push(dp);
          acc = Math.round((acc + dp) * 100) / 100;
          cum.push(acc);
          if (dp > 0.009) profitDays++; else if (dp < -0.009) lossDays++;
          sumRev = Math.round((sumRev + (o.revenue || 0)) * 100) / 100;
          sumCost = Math.round((sumCost + (o.cost || 0)) * 100) / 100;
          sumTons = Math.round((sumTons + (o.tons || 0)) * 1000) / 1000;
          sumNoCost = Math.round((sumNoCost + (o.noCostTons || 0)) * 1000) / 1000;
          rows.push({ key, dp, acc, revenue: o.revenue || 0, cost: o.cost || 0, tons: o.tons || 0, noCostTons: o.noCostTons || 0, priceMin: o.priceMin || 0, priceMax: o.priceMax || 0, priceSrcText: o.priceSrcText || '' });
        }
        const total = acc;
        const noCostTip = sumNoCost > 0.009
          ? `<div style="margin-top:8px;font-size:12px;color:var(--orange)">⚠ 有 ${fmt.num(sumNoCost, 1)} 吨出库单<b>车号 / 日期校验未通过</b>（出库车号在入库记录里找不到、出库单没填车号，或${matchDays === 0 ? '该入库不是同一天' : '车号相同但日期超出校验范围'}），系统未把这些销售额计成利润。点「明细」可看到该车号最近一次入库是哪天；补录 / 修正车号后会自动计入；若确有隔日卖出，可把上方「日期校验」放宽。</div>`
          : '';
        const ruleTip = matchDays === 0
          ? '采购单价取<b>当天该车号</b>的入库加权价（<b>严格同日校验</b>，不跨天沿用旧价）'
          : matchDays < 0
            ? '当天这辆车没送粮时，向前沿用<b>最近一次该车号的入库价</b>（不限天数）'
            : `当天这辆车没送粮时，向前沿用<b>不晚于本单且相距不超过 ${matchDays} 天</b>的那笔入库价`;
        root.querySelector('#profitRange').innerHTML = `范围 ${fromD} ~ ${toD} · 口径：<b>按车号配对 + 日期校验</b>：<b>利润 = 出库货款 − 出库吨数 × 该车号入库的采购单价</b>（货款不含我方代垫运费；${ruleTip}；<b>已作废单据不计入</b>；车号重复时按日期取对应的那一笔，<b>车号或日期校验不通过时不计利润</b>）· 点每行「明细」可逐车核对${noCostTip}`;
        // 口径自检：工作台「累计总利润」是全期口径；本页随日期筛选可能只覆盖区间。
        // 明确给出全期值与差额原因，避免把「区间利润」与「累计总利润」误判为不匹配。
        const finAll = await api.positionFinance();
        const allProfit = Math.round(Object.values(finAll).reduce((s, f) => s + (+f.profit || 0), 0) * 100) / 100;
        const detailAll = await api.profitDetail(null);
        const detailTotal = Math.round(detailAll.reduce((s, x) => s + (x.counted ? (+x.profit || 0) : 0), 0) * 100) / 100;
        const crossOk = Math.abs(allProfit - detailTotal) < 0.009;
        const fullRange = !from && !to;
        const gapAll = Math.round((allProfit - total) * 100) / 100;
        const pc = root.querySelector('#profitCheck');
        if (pc) pc.innerHTML = `<div style="font-size:12.5px;line-height:1.7;padding:8px 12px;border-radius:8px;background:rgba(127,127,127,.06);border:1px solid var(--border-2);color:var(--text-2)">
          ${crossOk ? '<b style="color:var(--green)">✓ 口径自检通过</b>' : '<b style="color:var(--red)">⚠ 口径自检异常</b>'}：
          工作台「累计总利润」＝库存台账各库点合计＝逐单利润合计＝<b style="color:var(--text)">${fmt.num(allProfit, 2)} 元</b>（全期，不受日期筛选影响）。
          ${fullRange
            ? (Math.abs(gapAll) < 0.009 ? '当前为「全部」范围，与上方区间总利润完全一致。' : `当前全期 ${fmt.num(total, 2)} 元，与台账相差 ${fmt.num(gapAll, 2)} 元，请核查。`)
            : `当前筛选 ${fromD} ~ ${toD}，上方「区间总利润」<b>${fmt.num(total, 2)} 元</b>，比全期少 <b>${fmt.num(gapAll, 2)} 元</b> —— 这是日期范围差异，不是数据不一致；点「全部」即与工作台对齐。`}
        </div>`;
        root.querySelector('#profitKpi').innerHTML = `
          <div class="kpi k-purple"><div class="k-label">${fullRange ? '区间总利润（全期）' : '区间总利润（所选区间）'}</div><div><span class="k-value">${fmt.num(total, 2)}</span><span class="k-unit">元</span></div><div class="k-trend">${fmt.num(total / 10000, 2)} 万元 · ${total >= 0 ? '盈利' : '亏损'}</div></div>
          <div class="kpi k-blue"><div class="k-label">销售收入（货款）</div><div><span class="k-value">${fmt.num(sumRev / 10000, 2)}</span><span class="k-unit">万元</span></div><div class="k-trend">${fmt.num(sumTons, 1)} 吨 · 不含代垫运费（仅已匹配车号）</div></div>
          <div class="kpi k-amber"><div class="k-label">销售成本</div><div><span class="k-value">${fmt.num(sumCost / 10000, 2)}</span><span class="k-unit">万元</span></div><div class="k-trend">均价 ${sumTons ? fmt.int(sumCost / sumTons) : 0} 元/吨</div></div>
          <div class="kpi k-rose"><div class="k-label">盈利/亏损天数</div><div><span class="k-value">${profitDays} / ${lossDays}</span><span class="k-unit">天</span></div><div class="k-trend">跨 ${rows.length} 天 · 日均 ${fmt.num(rows.length ? total / rows.length : 0, 0)} 元</div></div>`;
        window.charts.lineChart(root.querySelector('#chartProfit'), {
          labels,
          series: [
            { name: '每日利润', color: '#16a34a', data: daily },
            { name: '累计利润', color: '#a855f7', data: cum }
          ],
          unit: ' 元', height: 260
        });
        const pHead = root.querySelector('#profitHead'), pBody = root.querySelector('#profitBody');
        pHead.innerHTML = '<tr><th>日期</th><th class="num">出库吨数</th><th class="num">采购单价(元/吨)</th><th class="num">销售收入(元)</th><th class="num">采购成本(元)</th><th class="num">当日利润(元)</th><th class="num">累计利润(元)</th><th>核对</th></tr>';
        const rowsHtml = rows.map((r) => `<tr>
          <td>${r.key}${r.noCostTons > 0.009 ? ` <span class="badge b-amber" title="该日有 ${fmt.num(r.noCostTons, 1)} 吨出库单的车号没匹配到入库单，未计利润">未匹配 ${fmt.num(r.noCostTons, 1)} 吨</span>` : ''}</td>
          <td class="num">${r.tons ? fmt.num(r.tons, 2) : '-'}</td>
          <td class="num" title="${r.priceSrcText || ''}">${r.priceMin ? (r.priceMax > r.priceMin ? `${fmt.int(r.priceMin)}~${fmt.int(r.priceMax)}` : fmt.int(r.priceMin)) : '-'}</td>
          <td class="num">${r.revenue ? fmt.money(r.revenue) : '-'}</td>
          <td class="num">${r.cost ? fmt.money(r.cost) : '-'}</td>
          <td class="num" style="color:${r.dp >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:600">${r.dp >= 0 ? '' : '-'}${fmt.money(Math.abs(r.dp))}</td>
          <td class="num" style="color:${r.acc >= 0 ? 'var(--green)' : 'var(--red)'}">${r.acc >= 0 ? '' : '-'}${fmt.money(Math.abs(r.acc))}</td>
          <td><button class="btn btn-xs btn-ghost" data-pd="${r.key}">明细</button></td>
        </tr>`).join('');
        pBody.innerHTML = rowsHtml
          ? rowsHtml + `<tr style="font-weight:700;border-top:2px solid var(--border)"><td>合计</td><td class="num">${fmt.num(sumTons, 2)}</td><td class="num">—</td><td class="num">${fmt.money(sumRev)}</td><td class="num">${fmt.money(sumCost)}</td><td class="num" style="color:${total >= 0 ? 'var(--green)' : 'var(--red)'}">${total >= 0 ? '' : '-'}${fmt.money(Math.abs(total))}</td><td class="num">—</td><td></td></tr>`
          : '<tr><td colspan="8" class="empty">所选范围内暂无出库结算数据</td></tr>';
        pBody.querySelectorAll('[data-pd]').forEach((b) => b.onclick = () => profitDetailModal(b.dataset.pd));
        currentRows = [['日期', '出库吨数', '采购单价(元/吨)', '销售收入(元)', '采购成本(元)', '当日利润(元)', '累计利润(元)'],
          ...rows.map((r) => [r.key, Math.round(r.tons * 1000) / 1000, r.priceMin ? Math.round((r.priceMin + r.priceMax) / 2) : '', Math.round(r.revenue * 100) / 100, Math.round(r.cost * 100) / 100, Math.round(r.dp * 100) / 100, Math.round(r.acc * 100) / 100])];
      } else {
        // 库存台账（重新设计）：删除容量 / 使用率 / 状态，统一以「仓容(吨) = 累计入库吨数」表达，并补齐每仓财务口径
        const [positions, inv, fin, inb] = await Promise.all([api.positions(), api.inventory(), api.positionFinance(), api.inboundList({})]);
        const dailyInbound = {};
        inb.forEach((r) => {
          if (!r.settle) return;
          const pid = r.positionId;
          const day = String(r.settle.time || r.createTime || '').slice(0, 10);
          if (!day) return;
          dailyInbound[pid] = dailyInbound[pid] || {};
          dailyInbound[pid][day] = Math.round(((dailyInbound[pid][day] || 0) + (r.settle.settleWeight || 0)) * 1000) / 1000;
        });
        head.innerHTML = '<tr><th>货位</th><th>品种</th><th class="num">库存(吨)</th><th class="num">仓容(吨)</th>'
          + '<th class="num">采购单价(元/吨)</th><th class="num">采购总额(元)</th><th class="num">已打款(元)</th><th class="num">未打款(元)</th>'
          + '<th class="num">库点预付(元)</th><th class="num">销售金额(元)</th><th class="num">利润(元)</th></tr>';
        body.innerHTML = positions.map((p) => {
          const tons = inv[p.id] || 0;
          const cap = (fin[p.id] || {}).tons || 0;   // 仓容 = 该库点累计入库吨数
          const f = fin[p.id] || { tons: 0, amount: 0, paid: 0, unpaid: 0, price: 0, outAmount: 0, profit: 0 };
          const adv = Math.round((+p.advance || 0) * 100) / 100;
          const dMap = dailyInbound[p.id] || {};
          const dDays = Object.keys(dMap).sort().reverse();
          const dTotal = Math.round(dDays.reduce((s, d) => s + dMap[d], 0) * 1000) / 1000;
          const dRows = dDays.length
            ? dDays.map((d) => `<tr><td>${d}</td><td class="num">${fmt.num(dMap[d], 3)}</td></tr>`).join('')
            : '<tr><td colspan="2" class="empty">该库点暂无入库明细</td></tr>';
          return `<tr><td><b>${p.name}</b></td><td>${V(p.variety).name}</td>
          <td class="num">${fmt.num(tons, 1)}</td><td class="num"><button type="button" class="cap-toggle" data-cap="${p.id}" aria-expanded="false" title="展开 / 收起每日入库吨数">${fmt.num(cap, 1)}<span class="cap-arrow">▸</span></button></td>
          <td class="num" title="${f.source === 'contract' ? '采购数据取自关联采购合同（数量 × 单价、已付、欠款）' : '采购数据取自累计入库结算'}">${f.tons > 0 ? fmt.int(f.price) : '-'}</td>
          <td class="num">${f.tons > 0 ? fmt.money(f.amount) : '-'}</td>
          <td class="num" style="color:${f.paid > 0 ? 'var(--green)' : 'var(--text-3)'}">${f.paid ? fmt.money(f.paid) : '-'}</td>
          <td class="num" style="color:${f.unpaid > 0 ? 'var(--red)' : 'var(--text-3)'};font-weight:${f.unpaid > 0 ? 700 : 400}">${f.unpaid ? fmt.money(f.unpaid) : '-'}</td>
          <td class="num" style="color:${adv > 0.009 ? 'var(--purple)' : 'var(--text-3)'};font-weight:${adv > 0.009 ? 700 : 400}">${adv > 0.009 ? fmt.money(adv) : '-'}</td>
          <td class="num" style="color:var(--blue)">${f.outAmount ? fmt.money(f.outAmount) : '-'}</td>
          <td class="num" style="color:${f.profit >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">${f.profit ? (f.profit >= 0 ? '' : '-') + fmt.money(Math.abs(f.profit)) : '-'}</td></tr>
          <tr class="cap-detail" data-caprow="${p.id}" hidden><td colspan="11">
            <div class="cap-detail-box">
              <div class="cap-detail-head">${p.name} · 每日入库吨数</div>
              <div class="tbl-wrap"><table class="tbl tbl-sm">
                <thead><tr><th>结算日期</th><th class="num">入库吨数(吨)</th></tr></thead>
                <tbody>${dRows}</tbody>
                <tfoot><tr style="font-weight:700;background:var(--bg-2)"><td>合计（${dDays.length} 天）</td><td class="num">${fmt.num(dTotal, 1)} 吨</td></tr></tfoot>
              </table></div>
              <div class="cap-detail-tip">仓容(吨) = 累计入库吨数；按结算日期归集每日入库量，合计应与仓容一致。</div>
            </div>
          </td></tr>`;
        }).join('') || '<tr><td colspan="11" class="empty">暂无库点</td></tr>';
        // 合计行：便于逐列核对
        const tStock = Math.round(positions.reduce((s, p) => s + (inv[p.id] || 0), 0) * 1000) / 1000;
        const tCap = positions.reduce((s, p) => s + ((fin[p.id] || {}).tons || 0), 0);
        const tAmt = positions.reduce((s, p) => s + ((fin[p.id] || {}).amount || 0), 0);
        const tPaid = positions.reduce((s, p) => s + ((fin[p.id] || {}).paid || 0), 0);
        const tUnpaid = positions.reduce((s, p) => s + ((fin[p.id] || {}).unpaid || 0), 0);
        const tAdv = positions.reduce((s, p) => s + Math.round((+p.advance || 0) * 100) / 100, 0);
        const tOut = positions.reduce((s, p) => s + ((fin[p.id] || {}).outAmount || 0), 0);
        const tProfit = positions.reduce((s, p) => s + ((fin[p.id] || {}).profit || 0), 0);
        if (foot) foot.innerHTML = positions.length ? `<tr style="background:var(--bg-2);font-weight:700">
          <td>合计（${positions.length} 个库点）</td><td>-</td>
          <td class="num">${fmt.num(tStock, 1)}</td><td class="num">${fmt.num(tCap, 1)}</td>
          <td>-</td>
          <td class="num">${fmt.money(tAmt)}</td>
          <td class="num" style="color:var(--green)">${fmt.money(tPaid)}</td>
          <td class="num" style="color:${tUnpaid > 0 ? 'var(--red)' : 'var(--text-3)'}">${fmt.money(tUnpaid)}</td>
          <td class="num" style="color:${tAdv > 0.009 ? 'var(--purple)' : 'var(--text-3)'}">${tAdv > 0.009 ? fmt.money(tAdv) : '-'}</td>
          <td class="num" style="color:var(--blue)">${fmt.money(tOut)}</td>
          <td class="num" style="color:${tProfit >= 0 ? 'var(--green)' : 'var(--red)'}">${tProfit >= 0 ? '' : '-'}${fmt.money(Math.abs(tProfit))}</td></tr>` : '';
        currentRows = [['货位', '品种', '库存(吨)', '仓容(吨)', '采购单价(元/吨)', '采购总额(元)', '已打款(元)', '未打款(元)', '库点预付(元)', '销售金额(元)', '利润(元)'],
          ...positions.map((p) => { const f = fin[p.id] || {}; return [p.name, V(p.variety).name, inv[p.id] || 0, (f.tons || 0), f.tons > 0 ? f.price : '', f.amount || 0, f.paid || 0, f.unpaid || 0, Math.round((+p.advance || 0) * 100) / 100, f.outAmount || 0, f.profit || 0]; })];
        body.querySelectorAll('[data-cap]').forEach((b) => b.onclick = () => {
          const pid = b.dataset.cap;
          const tb = b.closest('tbody');
          const row = tb && tb.querySelector('[data-caprow="' + pid + '"]');
          if (!row) return;
          const open = row.hasAttribute('hidden');
          if (open) { row.removeAttribute('hidden'); b.classList.add('open'); b.setAttribute('aria-expanded', 'true'); }
          else { row.setAttribute('hidden', ''); b.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); }
        });
      }
    }
    render();
  }

  /* ============================================================
   * 系统管理
   * ============================================================ */
  async function pageSystem(root) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('gear', 18)}</span>系统管理</div>
            <div class="page-desc">用户权限、品种质量标准、操作日志与数据备份</div>
          </div>
        </div>
        <div class="chart-row" style="grid-template-columns:1.3fr 1fr">
          <div class="card">
            <div class="panel-head"><div class="panel-title">${icon('gear', 16)}用户与角色</div><span class="panel-sub">演示数据</span></div>
            <div class="tbl-wrap"><table class="tbl">
              <thead><tr><th>账号</th><th>角色</th><th>部门</th><th>状态</th><th>最近登录</th></tr></thead>
              <tbody id="userBody"></tbody>
            </table></div>
          </div>
          <div class="card">
            <div class="panel-head"><div class="panel-title">${icon('db', 16)}品种质量标准（期初维护）</div></div>
            <div class="tbl-wrap"><table class="tbl">
              <thead><tr><th>品种</th><th class="num">标准水分%</th><th class="num">标准杂质%</th><th class="num">参考价(元/吨)</th><th></th></tr></thead>
              <tbody id="varietyBody"></tbody>
            </table></div>
          </div>
        </div>
        <div class="card">
          <div class="panel-head">
            <div class="panel-title">${icon('file', 16)}操作日志</div>
            <div style="display:flex;gap:8px">
              <button class="btn btn-sm btn-ghost" id="btnBackup">${icon('download', 13)} 备份数据</button>
              <button class="btn btn-sm btn-ghost" id="btnRestore">${icon('refresh', 13)} 恢复备份</button>
              <button class="btn btn-sm btn-ghost" id="btnClear" style="color:var(--orange);border-color:#fed7aa">${icon('trash', 13)} 清空业务数据</button>
              <button class="btn btn-sm btn-danger" id="btnWipe">${icon('trash', 13)} 清空全部数据</button>
              <button class="btn btn-sm btn-ghost" id="btnReset">${icon('refresh', 13)} 重置演示数据</button>
            </div>
          </div>
          <div class="tbl-wrap" style="max-height:380px;overflow-y:auto"><table class="tbl">
            <thead><tr><th>时间</th><th>模块</th><th>操作</th><th>详情</th><th>操作人</th></tr></thead>
            <tbody id="logBody"></tbody>
          </table></div>
        </div>
      </div>`;

    const users = await api.users();
    document.getElementById('userBody').innerHTML = users.map((u) => `
      <tr><td><b>${u.name}</b></td><td>${u.role}</td><td>${u.dept}</td>
      <td><span class="badge ${u.status === 'active' ? 'b-green' : 'b-red'}">${u.status === 'active' ? '正常' : '冻结'}</span></td>
      <td class="num">${u.last}</td></tr>`).join('');

    const varieties = window.store.varieties();
    function renderVarieties() {
      document.getElementById('varietyBody').innerHTML = varieties.map((v) => `
        <tr><td><b>${v.name}</b></td>
        <td class="num">${v.standardMoisture}</td><td class="num">${v.standardImpurity}</td>
        <td class="num">${fmt.int(v.price)}</td>
        <td><button class="btn-link" data-v="${v.code}">维护</button></td></tr>`).join('');
      document.querySelectorAll('[data-v]').forEach((b) => b.onclick = () => {
        const v = varieties.find((x) => x.code === b.dataset.v);
        const m = modal({
          title: `维护品种标准 — ${v.name}`, icon: 'gear',
          body: `<div class="form-grid">
            <div class="form-item"><label>品种名称</label><input name="name" value="${v.name}"></div>
            <div class="form-item"><label>标准水分(%)</label><input name="standardMoisture" type="number" step="0.1" value="${v.standardMoisture}"></div>
            <div class="form-item"><label>标准杂质(%)</label><input name="standardImpurity" type="number" step="0.1" value="${v.standardImpurity}"></div>
            <div class="form-item"><label>参考收购价(元/吨)</label><input name="price" type="number" value="${v.price}"></div>
          </div>`,
          foot: (() => {
            const f = document.createElement('div');
            f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">保存</button>`;
            f.querySelector('[data-a="c"]').onclick = () => m.close();
            f.querySelector('[data-a="s"]').onclick = async () => {
              const d = formData(m.body);
              await api.varietySave({ code: v.code, ...d });
              m.close(); toast('品种标准已更新'); renderVarieties();
            };
            return f;
          })()
        });
      });
    }
    renderVarieties();

    async function renderLogs() {
      const logs = await api.logs();
      document.getElementById('logBody').innerHTML = logs.map((l) => `
        <tr><td class="num">${l.time}</td><td><span class="badge b-gray">${l.module}</span></td><td>${l.action}</td>
        <td style="white-space:normal">${l.detail}</td><td>${l.user}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">暂无日志</td></tr>';
    }
    renderLogs();

    document.getElementById('btnBackup').onclick = async () => {
      const json = await api.backup();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      a.download = `grain_workbench_backup_${window.store.today()}.json`;
      a.click(); URL.revokeObjectURL(a.href);
      toast('备份文件已下载', 'ok');
    };
    document.getElementById('btnRestore').onclick = () => {
      const inp = document.createElement('input');
      inp.type = 'file'; inp.accept = '.json';
      inp.onchange = () => {
        const f = inp.files[0]; if (!f) return;
        const rd = new FileReader();
        rd.onload = async () => {
          try { await api.restore(rd.result); toast('数据恢复成功，页面即将刷新'); setTimeout(() => location.reload(), 900); }
          catch (e) { toast('恢复失败：' + e.message, 'err'); }
        };
        rd.readAsText(f);
      };
      inp.click();
    };
    document.getElementById('btnReset').onclick = () => confirmDialog('重置演示数据', '将把当前页面切换为演示数据（仅本机演示，不会上传云端，刷新后会自动恢复云端真实数据）。是否继续？', async () => {
      await api.reset(); toast('已载入演示数据（仅本机，刷新即恢复云端数据）'); setTimeout(() => location.reload(), 900);
    }, '确认重置');
    document.getElementById('btnClear').onclick = () => confirmDialog('清空业务数据',
      '将清空全部出入库单据与结算流水、库存归零、日志清空；<b>货位 / 品种 / 价格 / 用户 / 一卡通 / 功能数据全部保留</b>。此操作不可撤销，建议先「备份数据」。是否继续？',
      async () => {
        await api.clearBiz(); toast('业务数据已清空，基础数据已保留'); setTimeout(() => location.reload(), 700);
      }, '确认清空');
    document.getElementById('btnWipe').onclick = () => confirmDialog('⚠️ 清空全部数据（账套归零）',
      '将<b>一次性删除全部业务数据</b>：出入库单据、结算流水、<b>客户档案、仓储货位、合同</b>、库存、价格、日志，账套回到空白初始状态。<br><br>' +
      '<b style="color:var(--red)">货位和客户也将被删除，此操作不可撤销！</b>建议先点「备份数据」导出 JSON 留底。是否继续？',
      async () => {
        await api.clearAll(); toast('全部业务数据已清空，账套已归零'); setTimeout(() => location.reload(), 700);
      }, '确认全部清空');
  }

  /* ---------- 入库登记模态框（供工作台快捷入口复用；rec 存在时为编辑模式） ---------- */
  async function inboundCreateModal(onDone, prefill, rec) {
    const positions = window.store.positions();
    const inv = await api.inventory();
    const stl = await api.settlements();
    const editing = !!rec;
    const isDirectEdit = editing && rec.settle && !rec.gross;   // 直结单据编辑
    const isFlowEdit = editing && !isDirectEdit;                // 称重流程类单据（仅改基础信息）
    // 登记日期：新建默认今天，编辑回显原登记日期（补录往日单据在此修正）
    const dstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const dateVal = editing ? (rec.createTime || '').slice(0, 10) : dstr(new Date());
    // 编辑已结算单据时展示付款进度（应付 / 已付清）
    const myS = editing ? stl.find((s) => s.refId === rec.id && s.type === 'inbound') : null;
    const mySPaid = myS ? (myS.paid != null ? (+myS.paid || 0) : (myS.payStatus === 'paid' ? myS.amount : 0)) : 0;
    const mySLeft = myS ? Math.round((myS.amount - mySPaid) * 100) / 100 : 0;
    const invState = (v) => (v === 'pending' || v === 'done') ? v : (v === 'yes' ? 'pending' : 'no');
    const invVal = isDirectEdit ? invState(rec.settle.invoice) : 'no';
    const m = modal({
      title: editing ? `编辑单据 · ${rec.ticketNo}` : '收购登记', icon: 'in',
      body: `<div class="form-grid">
        <div class="form-item"><label>车牌号<span class="req">*</span></label><input name="plate" placeholder="如 京A12345" value="${editing ? rec.plate : (prefill && prefill.plate || '')}"></div>
        <div class="form-item"><label>司机姓名</label><input name="driver" placeholder="选填" value="${editing ? (rec.driver || '') : ''}"></div>
        <div class="form-item"><label>联系电话</label><input name="phone" placeholder="选填" value="${editing ? (rec.phone || '') : ''}"></div>
        <div class="form-item"><label>供货方/售粮人</label><input name="seller" placeholder="选填，如 大连元彦" value="${editing ? (rec.seller || '') : ''}"></div>
        <div class="form-item"><label>登记日期</label><input name="date" type="date" value="${dateVal}"></div>
        <div class="form-item full"><label>收购货位<span class="req">*</span></label>
          <select name="positionId">${positions.filter((p) => !p.closed || (editing && rec && p.id === rec.positionId)).map((p, i) => `<option value="${p.id}" ${(editing ? rec.positionId === p.id : i === 0) ? 'selected' : ''}>${p.name}（${window.store.varietyOf(p.variety).name}，库存 ${fmt.num(inv[p.id] || 0, 1)} 吨）</option>`).join('')}</select></div>
        ${isFlowEdit ? '' : `
        <div class="form-item"><label>录入单位</label><select name="unitMode"><option value="kg" selected>公斤 / 元每公斤（与 Excel 一致）</option><option value="ton">吨 / 元每吨</option></select></div>
        <div class="form-item"><label class="lb-tons">净重(公斤)<span class="req">*</span></label><input name="tons" type="number" step="1" min="0" placeholder="如 25780" value="${isDirectEdit ? Math.round(rec.settle.netWeight * 1000) : ''}"></div>
        <div class="form-item"><label class="lb-price">买粮单价(元/公斤)<span class="req">*</span></label><input name="price" type="number" step="0.001" min="0" placeholder="如 1.95" value="${isDirectEdit ? Math.round(rec.settle.price / 1000 * 1000) / 1000 : ''}"></div>
        <div class="form-item"><label>买粮金额(元)</label><input name="amountShow" readonly value="${isDirectEdit ? fmt.num(rec.settle.amount) : ''}"></div>
        <div class="form-item"><label>发票</label>
          <select name="invoice">
            <option value="no" ${invVal === 'no' ? 'selected' : ''}>不要发票</option>
            <option value="pending" ${invVal === 'pending' ? 'selected' : ''}>要发票 · 未开票</option>
            <option value="done" ${invVal === 'done' ? 'selected' : ''}>要发票 · 已开票</option>
          </select></div>`}
        ${isFlowEdit || editing ? '' : `<div class="form-item"><label>预付金额(元)</label><input name="prepay" type="number" step="1" min="0" placeholder="购买本库玉米款已付预付，留空按欠款"></div>`}
        <div class="form-item full"><label>备注</label><textarea name="remark" rows="2" placeholder="选填">${editing ? (rec.remark || '') : ''}</textarea></div>
      </div>
      <div style="margin-top:10px;font-size:12px;color:var(--text-3)">${isFlowEdit ? '称重结算类单据仅可修改基础信息，结算需按流程在列表中操作。' : '填写吨数与单价，金额自动计算；提交后直接按净重结算入账，库存实时入账到所选「收购货位」，并生成未支付结算记录；「预付金额」填写已付预付，余款自动记为欠款（购买本库玉米款）。'}「登记日期」默认今天，补录往日单据在此修改。${isDirectEdit && myS ? `本单已付 <b style="color:var(--green)">${fmt.money(mySPaid)}</b> 元${mySLeft > 0.009 ? `，尚欠 <b style="color:var(--red)">${fmt.money(mySLeft)}</b> 元（保存后按新金额重算）` : '，货款已付清'}` : ''}</div>`,
      foot: (() => {
        const f = document.createElement('div');
        f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">${editing ? '保存修改' : '提交登记'}（直接结算）</button>`;
        f.querySelector('[data-a="c"]').onclick = () => m.close();
        f.querySelector('[data-a="s"]').onclick = async () => {
          const d = formData(m.body);
          const uModeEl = m.body.querySelector('[name="unitMode"]');
          const uMode = uModeEl ? uModeEl.value : 'kg';
          delete d.unitMode;
          // 表单按「公斤 / 元每公斤」录入，折算为系统内部「吨 / 元每吨」后入库
          if (uMode === 'kg' && d.tons && d.price) {
            d.tons = Math.round((+d.tons / 1000) * 1000) / 1000;
            d.price = Math.round((+d.price * 1000) * 100) / 100;
          }
          if (!d.plate) return toast('请输入车牌号', 'warn');
          if (!d.positionId) return toast('请选择目标货位', 'warn');
          try {
            if (isFlowEdit) {
              await api.inboundUpdate(rec.id, { ...d, source: rec.source, contractNo: rec.contractNo, cardId: rec.cardId });
              m.close(); toast('单据已更新'); onDone && onDone();
            } else {
              if (!d.tons || +d.tons <= 0) return toast('请输入有效的吨数', 'warn');
              if (!d.price || +d.price <= 0) return toast('请输入有效的单价', 'warn');
              if (isDirectEdit) {
                await api.inboundDirectUpdate(rec.id, d);
              } else {
                const rec2 = await api.inboundDirect(d);
                // 购买本库玉米款：登记时一并记录预付（预付金额>0），余款自动记为欠款
                const prepay = Math.round((+d.prepay || 0) * 100) / 100;
                if (prepay > 0) {
                  try {
                    const pr = await api.inboundPay(rec2.id, prepay);
                    toast(`登记并结算成功，库存已入账；已付预付 ${fmt.money(pr.amount)} 元${pr.unpaid > 0.009 ? `，尚欠 ${fmt.money(pr.unpaid)}` : '，货款已付清'}`, 'ok');
                  } catch (e2) {
                    toast('登记成功，但预付记账失败：' + e2.message, 'warn');
                  }
                } else {
                  toast('登记并结算成功，库存已入账（货款记为欠款）', 'ok');
                }
              }
              m.close();
              onDone && onDone();
            }
          } catch (e) { toast((isDirectEdit ? '保存失败：' : '登记失败：') + e.message, 'err'); }
        };
        return f;
      })()
    });
    // 录入单位切换 + 金额实时计算（公斤×元/公斤 与 吨×元/吨 结果相同）
    if (!isFlowEdit) {
      const tonsInput = m.body.querySelector('[name="tons"]');
      const priceInput = m.body.querySelector('[name="price"]');
      const amountInput = m.body.querySelector('[name="amountShow"]');
      const unitSel = m.body.querySelector('[name="unitMode"]');
      const lbTons = m.body.querySelector('.lb-tons');
      const lbPrice = m.body.querySelector('.lb-price');
      const refresh = () => {
        const tons = +tonsInput.value || 0;
        const price = +priceInput.value || 0;
        if (amountInput) amountInput.value = fmt.num(tons * price);
      };
      const syncUnit = () => {
        const kg = unitSel && unitSel.value === 'kg';
        if (lbTons) lbTons.innerHTML = `${kg ? '净重(公斤)' : '吨数(吨)'}<span class="req">*</span>`;
        if (lbPrice) lbPrice.innerHTML = `${kg ? '买粮单价(元/公斤)' : '单价(元/吨)'}<span class="req">*</span>`;
        tonsInput.step = kg ? '1' : '0.01';
        priceInput.step = kg ? '0.001' : '1';
        tonsInput.placeholder = kg ? '如 25780' : '如 30.5';
        priceInput.placeholder = kg ? '如 1.95' : '如 2560';
      };
      if (unitSel) unitSel.addEventListener('change', () => {
        const kg = unitSel.value === 'kg';
        const w = +tonsInput.value, p = +priceInput.value;
        if (kg) {
          if (w > 0) tonsInput.value = Math.round(w * 1000);
          if (p > 0) priceInput.value = Math.round(p / 1000 * 1000) / 1000;
        } else {
          if (w > 0) tonsInput.value = Math.round(w / 1000 * 1000) / 1000;
          if (p > 0) priceInput.value = Math.round(p * 1000);
        }
        syncUnit(); refresh();
      });
      syncUnit();
      tonsInput.addEventListener('input', refresh);
      priceInput.addEventListener('input', refresh);
    }
    // 预填参数（如车辆识别带入）
    if (prefill && !editing) {
      if (prefill.plate) m.body.querySelector('[name="plate"]').value = prefill.plate;
    }
    // 一句话智能识别录入：粘贴一整句自动填好车号/司机/电话/吨数/单价/货位等
    // 多行表格数据（过磅单）可「批量保存」成多条入库单据
    if (!isFlowEdit && window.smartInput) {
      window.smartInput.attach(m.body, 'inbound', {
        positions,
        unitMode: () => { const el = m.body.querySelector('[name="unitMode"]'); return el ? el.value : 'kg'; },
        onBatchSave: async (recs) => {
          const bad = recs.filter((r) => !r.plate || !(+r.tons > 0) || !(+r.price > 0));
          if (bad.length) return toast(`有 ${bad.length} 条缺少车牌/吨数/单价，请先补全`, 'warn');
          if (!recs[0].positionId) return toast('请先在下方选择收购货位', 'warn');
          let n = 0;
          try {
            for (const r of recs) { await api.inboundDirect(r); n++; }
          } catch (e) {
            toast(`已保存 ${n} 条后失败：${e.message}`, 'err');
            return;
          }
          m.close();
          const tons = recs.reduce((s, r) => s + (+r.tons || 0), 0);
          const amt = recs.reduce((s, r) => s + (+r.tons || 0) * (+r.price || 0), 0);
          toast(`批量登记成功：${n} 车 / ${(Math.round(tons * 1000) / 1000).toLocaleString('zh-CN')} 吨 / ¥${Math.round(amt).toLocaleString('zh-CN')}`, 'ok');
          onDone && onDone();
        }
      });
    }
    return m;
  }
  /* ============================================================
   * 数据筛选（导航栏固定入口，替代原先散落在各页面的查询条）
   * 支持业务范围 / 日期区间 / 关键词 / 往来客户 / 货位 / 状态 /
   * 结算进度 / 发票状态 / 金额区间 多条件组合，结果可导出 CSV
   * ============================================================ */
  async function pageDataFilter(root) {
    const SCOPES = [
      { key: 'inbound', name: '收购入库' },
      { key: 'outbound', name: '销售出库' },
      { key: 'inventory', name: '库存现状' }
    ];
    const COLS = {
      inbound: ['单号', '车牌', '收购货位', '吨数(吨)', '金额(元)', '已付(元)', '应付(元)', '发票', '状态', '登记时间'],
      outbound: ['单号', '车号', '买家', '货位', '吨数(吨)', '应收(元)', '已收(元)', '欠款(元)', '发票', '状态', '登记时间'],
      inventory: ['货位', '品种', '库存(吨)', '仓容(吨)', '采购单价', '采购总额', '已付(元)', '未付(元)', '销售(元)', '利润(元)']
    };
    const normInv = (v) => (v === 'pending' || v === 'done') ? v : (v === 'yes' ? 'pending' : 'no');
    const invText = (v) => normInv(v) === 'pending' ? '未开票' : normInv(v) === 'done' ? '已开票' : '不要';
    const paidOf = (s) => (s && s.paid != null ? (+s.paid || 0) : (s && s.payStatus === 'paid' ? s.amount : 0));
    const money = (v) => (v == null ? '-' : fmt.money(v));

    let scope = 'inbound';
    const cond = { from: '', to: '', kw: '', party: '', posId: '', status: '', pay: '', inv: '', minAmt: '', maxAmt: '' };
    let cache = null;

    async function data() {
      if (cache) return cache;
      const [inb, outb, poss, invMap, fin] = await Promise.all([
        api.inboundList({}), api.outboundList({}),
        api.positions(), api.inventory(), api.positionFinance()
      ]);
      const posName = {}; poss.forEach((p) => { posName[p.id] = p.name; });
      const partyOf = {}; const refPos = {};
      inb.forEach((r) => { partyOf[r.id] = r.seller || ''; refPos[r.id] = r.positionId; });
      outb.forEach((r) => { partyOf[r.id] = r.buyer || ''; refPos[r.id] = r.positionId; });
      cache = { inb, outb, poss, invMap, fin, posName, partyOf, refPos };
      return cache;
    }

    function parties(d) {
      const set = {};
      if (scope === 'inbound') d.inb.forEach((r) => { if (r.seller) set[r.seller] = 1; });
      else if (scope === 'outbound') d.outb.forEach((r) => { if (r.buyer) set[r.buyer] = 1; });
      return Object.keys(set).sort();
    }

    async function buildRows() {
      const d = await data();
      const c = cond;
      const kw = c.kw.trim().toLowerCase();
      const min = c.minAmt === '' ? null : +c.minAmt;
      const max = c.maxAmt === '' ? null : +c.maxAmt;
      let rows;

      if (scope === 'inbound') {
        rows = d.inb.map((r) => {
          const s = r.settle;
          const tons = s ? s.netWeight : (r.gross && r.tare ? Math.round((r.gross.weight - r.tare.weight) * 1000) / 1000 : null);
          const amount = s ? s.amount : null;
          const paid = s ? paidOf(s) : 0;
          const left = amount != null ? Math.round((amount - paid) * 100) / 100 : null;
          return {
            time: r.createTime, ticketNo: r.ticketNo, plate: r.plate, party: r.seller || '', posId: r.positionId,
            tons, amount, paid, left, inv: s ? normInv(s.invoice) : 'no',
            statusKey: r.status, statusTxt: S.inbound[r.status].label,
            cells: [r.ticketNo, r.plate, d.posName[r.positionId] || '-',
              tons == null ? '-' : fmt.num(tons, 3), money(amount), paid ? fmt.money(paid) : '-', money(left),
              s ? invText(s.invoice) : '-', S.inbound[r.status].label, r.createTime],
            raw: [r.ticketNo, r.plate, d.posName[r.positionId] || '', tons == null ? '' : tons,
              amount == null ? '' : amount, paid, left == null ? '' : left, s ? invText(s.invoice) : '', S.inbound[r.status].label, r.createTime]
          };
        });
      } else if (scope === 'outbound') {
        rows = d.outb.map((r) => {
          const s = r.settle;
          const tons = s ? s.netWeight : (r.gross && r.tare ? Math.round((r.gross.weight - r.tare.weight) * 1000) / 1000 : null);
          const amount = s ? s.amount : null;
          const paid = s ? paidOf(s) : 0;
          const left = amount != null ? Math.round((amount - paid) * 100) / 100 : null;
          return {
            time: r.createTime, ticketNo: r.ticketNo, plate: r.truckNo || '', party: r.buyer || '', posId: r.positionId,
            tons, amount, paid, left, inv: s ? normInv(s.invoice) : 'no',
            statusKey: r.status, statusTxt: S.outbound[r.status].label,
            cells: [r.ticketNo, r.truckNo || '-', r.buyer || '-', d.posName[r.positionId] || '-',
              tons == null ? '-' : fmt.num(tons, 3), money(amount), paid ? fmt.money(paid) : '-', money(left),
              s ? invText(s.invoice) : '-', S.outbound[r.status].label, r.createTime],
            raw: [r.ticketNo, r.truckNo || '', r.buyer || '', d.posName[r.positionId] || '', tons == null ? '' : tons,
              amount == null ? '' : amount, paid, left == null ? '' : left, s ? invText(s.invoice) : '', S.outbound[r.status].label, r.createTime]
          };
        });
      } else {
        rows = d.poss.map((p) => {
          const f = d.fin[p.id] || {};
          const tons = Math.round((d.invMap[p.id] || 0) * 1000) / 1000;
          return {
            time: '', ticketNo: p.name, plate: '', party: '', posId: p.id,
            tons, amount: f.amount || 0, paid: f.paid || 0, left: f.unpaid || 0, inv: 'no',
            statusKey: '', statusTxt: '',
            cells: [p.name, window.store.varietyOf(p.variety).name, fmt.num(tons, 3), fmt.num(f.tons || 0, 1),
              f.tons > 0 ? fmt.int(f.price) : '-', fmt.money(f.amount || 0), fmt.money(f.paid || 0), fmt.money(f.unpaid || 0),
              fmt.money(f.outAmount || 0),
              `<span style="color:${(f.profit || 0) >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">${(f.profit || 0) >= 0 ? '' : '-'}${fmt.money(Math.abs(f.profit || 0))}</span>`],
            raw: [p.name, window.store.varietyOf(p.variety).name, tons, f.tons || 0, f.tons > 0 ? f.price : '',
              f.amount || 0, f.paid || 0, f.unpaid || 0, f.outAmount || 0, Math.round((f.profit || 0) * 100) / 100]
          };
        });
      }

      const inRange = (t) => (!c.from || t.slice(0, 10) >= c.from) && (!c.to || t.slice(0, 10) <= c.to);
      return rows.filter((o) => {
        if (o.time && !inRange(o.time)) return false;
        if (kw && !(`${o.ticketNo} ${o.plate || ''} ${o.party}`.toLowerCase().indexOf(kw) >= 0)) return false;
        if (c.party && o.party !== c.party) return false;
        if (c.posId && o.posId !== c.posId) return false;
        if (c.status && o.statusKey !== c.status) return false;
        if (c.pay === 'owe' && !(o.left != null && o.left > 0.009)) return false;
        if (c.pay === 'done' && !(o.left != null && o.left <= 0.009)) return false;
        if (c.inv && o.inv !== c.inv) return false;
        if (min != null && !(o.amount != null && o.amount >= min)) return false;
        if (max != null && !(o.amount != null && o.amount <= max)) return false;
        return true;
      });
    }

    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('search', 18)}</span>数据筛选</div>
            <div class="page-desc">按业务范围与多条件组合检索收购 / 销售 / 库存数据，结果实时汇总并支持导出 CSV</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-ghost" id="dfReset">${icon('refresh', 14)} 重置条件</button>
            <button class="btn btn-primary" id="dfExport">${icon('download', 14)} 导出结果</button>
          </div>
        </div>
        <div class="card card-pad">
          <div class="fp-toolbar" id="dfChips" style="flex-wrap:wrap;gap:8px"></div>
          <div class="panel-head" style="gap:10px;flex-wrap:wrap;margin-top:8px">
            <div class="form-item" style="min-width:140px"><label>开始日期</label><input id="dfFrom" type="date"></div>
            <div class="form-item" style="min-width:140px"><label>结束日期</label><input id="dfTo" type="date"></div>
            <div class="form-item" style="min-width:160px"><label>关键词</label><input id="dfKw" placeholder="单号 / 车牌 / 客户"></div>
            <div class="form-item" style="min-width:140px"><label>往来客户</label><select id="dfParty"></select></div>
            <div class="form-item" style="min-width:140px"><label>货位</label><select id="dfPos"></select></div>
            <div class="form-item" style="min-width:130px"><label>状态</label><select id="dfStatus"></select></div>
            <div class="form-item" style="min-width:130px"><label>结算进度</label>
              <select id="dfPay"><option value="">全部</option><option value="owe">未结清</option><option value="done">已结清</option></select></div>
            <div class="form-item" style="min-width:130px"><label>发票</label>
              <select id="dfInv"><option value="">全部</option><option value="no">不要发票</option><option value="pending">未开票</option><option value="done">已开票</option></select></div>
            <div class="form-item" style="min-width:110px"><label>金额 ≥</label><input id="dfMin" type="number" step="1" min="0" placeholder="最小"></div>
            <div class="form-item" style="min-width:110px"><label>金额 ≤</label><input id="dfMax" type="number" step="1" min="0" placeholder="最大"></div>
          </div>
        </div>
        <div class="card">
          <div class="panel-head"><div class="panel-title">筛选结果 <span class="tag" id="dfCount"></span></div>
            <span class="panel-sub" id="dfSum"></span></div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr id="dfHead"></tr></thead>
            <tbody id="dfBody"></tbody>
          </table></div>
        </div>
      </div>`;

    const $ = (id) => root.querySelector('#' + id);

    async function drawOptions() {
      const d = await data();
      const ps = parties(d);
      $('dfParty').innerHTML = '<option value="">全部客户</option>' + ps.map((n) => `<option value="${n}">${n}</option>`).join('');
      $('dfPos').innerHTML = '<option value="">全部货位</option>' + d.poss.map((p) => `<option value="${p.id}">${p.name}</option>`).join('');
      const stMap = scope === 'inbound' ? S.inbound : scope === 'outbound' ? S.outbound : null;
      $('dfStatus').innerHTML = stMap
        ? '<option value="">全部状态</option>' + Object.entries(stMap).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('')
        : '<option value="">不适用</option>';
      $('dfStatus').disabled = !stMap;
      $('dfFrom').disabled = $('dfTo').disabled = scope === 'inventory';
      $('dfParty').value = cond.party; $('dfPos').value = cond.posId; $('dfStatus').value = cond.status;
    }

    function drawChips() {
      const quick = [
        { k: 'today', t: '今日' }, { k: '7d', t: '近 7 日' }, { k: 'month', t: '本月' },
        { k: 'owe', t: '未结清' }, { k: 'inv', t: '未开票' }
      ];
      $('dfChips').innerHTML = SCOPES.map((s) => `<button class="chip ${scope === s.key ? 'on' : ''}" data-scope="${s.key}">${s.name}</button>`).join('')
        + '<span style="width:1px;height:18px;background:var(--border);margin:0 2px"></span>'
        + quick.map((q) => `<button class="chip" data-q="${q.k}">${q.t}</button>`).join('');
      $('dfChips').querySelectorAll('[data-scope]').forEach((b) => b.onclick = () => {
        scope = b.dataset.scope; cond.party = ''; cond.status = ''; draw();
      });
      $('dfChips').querySelectorAll('[data-q]').forEach((b) => b.onclick = () => {
        const pad = (n) => String(n).padStart(2, '0');
        const now = new Date();
        const ymd = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
        const k = b.dataset.q;
        if (k === 'today') { cond.from = cond.to = ymd(now); }
        if (k === '7d') { const s = new Date(now); s.setDate(s.getDate() - 6); cond.from = ymd(s); cond.to = ymd(now); }
        if (k === 'month') { cond.from = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-01`; cond.to = ymd(now); }
        if (k === 'owe') { cond.pay = 'owe'; }
        if (k === 'inv') { cond.inv = 'pending'; }
        syncInputs(); draw();
      });
    }

    function syncInputs() {
      $('dfFrom').value = cond.from; $('dfTo').value = cond.to; $('dfKw').value = cond.kw;
      $('dfPay').value = cond.pay; $('dfInv').value = cond.inv;
      $('dfMin').value = cond.minAmt; $('dfMax').value = cond.maxAmt;
    }

    let lastRows = [];
    async function draw() {
      await drawOptions();
      drawChips();
      syncInputs();
      const rows = await buildRows();
      lastRows = rows;
      $('dfHead').innerHTML = COLS[scope].map((c) => `<th>${c}</th>`).join('');
      const numFrom = scope === 'inbound' ? 3 : 4;
      $('dfBody').innerHTML = rows.map((o) => `<tr>${o.cells.map((x, i) => {
        const isNum = scope === 'inventory' ? i >= 2 : i >= numFrom;
        return `<td class="${isNum ? 'num' : ''}">${x}</td>`;
      }).join('')}</tr>`).join('')
        || `<tr><td class="empty" colspan="${COLS[scope].length}">没有符合条件的数据，试试放宽条件</td></tr>`;
      $('dfCount').textContent = `共 ${rows.length} 条`;
      const sumT = rows.reduce((s, o) => s + (o.tons || 0), 0);
      const sumA = rows.reduce((s, o) => s + (o.amount || 0), 0);
      const sumP = rows.reduce((s, o) => s + (o.paid || 0), 0);
      const sumL = rows.reduce((s, o) => s + (o.left || 0), 0);
      $('dfSum').innerHTML = scope === 'inventory'
        ? `库存合计 <b>${fmt.num(sumT, 1)}</b> 吨 · 采购总额 <b>${fmt.money(sumA)}</b> · 已付 <b>${fmt.money(sumP)}</b> · 未付 <b style="color:var(--red)">${fmt.money(sumL)}</b>`
        : `吨数合计 <b>${fmt.num(sumT, 3)}</b> 吨 · 金额合计 <b>${fmt.money(sumA)}</b> · 已结 <b>${fmt.money(sumP)}</b> · 未结 <b style="color:var(--red)">${fmt.money(sumL)}</b>`;
    }

    ['dfFrom', 'dfTo', 'dfKw', 'dfParty', 'dfPos', 'dfStatus', 'dfPay', 'dfInv', 'dfMin', 'dfMax'].forEach((id) => {
      const keyMap = { dfFrom: 'from', dfTo: 'to', dfKw: 'kw', dfParty: 'party', dfPos: 'posId', dfStatus: 'status', dfPay: 'pay', dfInv: 'inv', dfMin: 'minAmt', dfMax: 'maxAmt' };
      const el = $(id);
      el.onchange = () => { cond[keyMap[id]] = el.value; draw(); };
      el.oninput = () => { if (id === 'dfKw') { cond.kw = el.value; draw(); } };
    });
    $('dfKw').onkeydown = (e) => { if (e.key === 'Enter') { cond.kw = e.target.value; draw(); } };
    $('dfReset').onclick = () => {
      Object.keys(cond).forEach((k) => { cond[k] = ''; });
      cache = null; draw(); toast('筛选条件已重置');
    };
    $('dfExport').onclick = () => {
      if (!lastRows.length) return toast('当前结果为空，无可导出数据', 'warn');
      exportCSV(`数据筛选_${SCOPES.find((s) => s.key === scope).name}_${window.store.today()}.csv`,
        [COLS[scope]].concat(lastRows.map((o) => o.raw)));
      toast('导出成功', 'ok');
    };
    await draw();
  }

  window.pages = window.pages || {};
  window.pages.dashboard = pageDashboard;
  window.pages.reports = pageReports;
  window.pages.system = pageSystem;
  window.pages['data-filter'] = pageDataFilter;
  window.inboundCreateModal = inboundCreateModal;
})(window);
