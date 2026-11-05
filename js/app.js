/* ============================================================
 * app.js — 路由 / 菜单 / 顶栏 / 启动
 * ============================================================ */
(function (window) {
  'use strict';
  const { icon, toast, modal, confirmDialog, fmt, formData } = window.ui;
  const { api } = window.store;

  /* ---------- 菜单配置（对应原系统功能菜单） ---------- */
  /* 内置业务功能（合同管理 / 客户对账单）：免安装，由 features.js 注册为路由页面，固定在「业务管理」，点击像其他菜单一样切换主区（非弹窗） */
  const BUILTIN_ITEMS = ((window.features && window.features.BUILTIN) || []).map((f) => ({ id: f.id, name: f.name, icon: f.icon }));
  const MENU = [
    {
      group: '总览', items: [
        { id: 'dashboard', name: '工作台', icon: 'grid' }
      ]
    },
    {
      group: '业务管理', items: [
        { id: 'inbound', name: '收购入库', icon: 'in' },
        { id: 'outbound', name: '出库管理', icon: 'out' },
        { id: 'warehouse', name: '出库库点', icon: 'warehouse' },
        { id: 'customer', name: '客户管理', icon: 'users' }
      ].concat(BUILTIN_ITEMS)
    },
    {
      group: '数据与系统', items: [
        { id: 'data-filter', name: '数据筛选', icon: 'search' },
        { id: 'reports', name: '报表中心', icon: 'chart' },
        { id: 'market', name: '玉米行情', icon: 'trend' },
        { id: 'system', name: '系统管理', icon: 'gear' }
      ]
    },
    {
      group: '扩展功能', items: [
        { id: 'features', name: '功能中心', icon: 'plus' }
      ]
    }
  ];

  /* ---------- 菜单渲染 ---------- */
  function renderMenu() {
    const nav = document.getElementById('menu');
    let html = MENU.map((g) => `
      <div class="menu-group-label">${g.group}</div>
      ${g.items.map((it) => it.panel
        ? `<button class="menu-item" data-panel="${it.id}" title="${it.name}">${icon(it.icon, 16)}<span>${it.name}</span></button>`
        : `<button class="menu-item" data-route="${it.id}" title="${it.name}">${icon(it.icon, 16)}<span>${it.name}</span></button>`).join('')}
    `).join('');
    // 「我的功能」：功能中心已安装的功能，点击直接打开功能面板
    const mine = window.features.installedList();
    if (mine.length) {
      html += `<div class="menu-group-label">我的功能</div>` +
        mine.map((f) => `<button class="menu-item" data-feature="${f.id}" title="${f.desc}">${icon(f.icon, 16)}<span>${f.name}</span></button>`).join('');
    }
    nav.innerHTML = html;
    nav.querySelectorAll('[data-route]').forEach((b) => b.onclick = () => { location.hash = '#/' + b.dataset.route; });
    nav.querySelectorAll('[data-panel]').forEach((b) => b.onclick = () => window.features.open(b.dataset.panel));
    nav.querySelectorAll('[data-feature]').forEach((b) => b.onclick = () => window.features.open(b.dataset.feature));
  }

  /* ---------- 路由 ---------- */
  const ROUTE_NAMES = {};
  MENU.forEach((g) => g.items.forEach((i) => { if (!i.panel) ROUTE_NAMES[i.id] = i.name; }));

  function currentRoute() {
    const h = location.hash.replace(/^#\/?/, '');
    return window.pages[h] ? h : 'dashboard';
  }

  async function render() {
    const route = currentRoute();
    const view = document.getElementById('view');
    document.querySelectorAll('[data-route]').forEach((b) => b.classList.toggle('active', b.dataset.route === route));
    document.getElementById('crumb').innerHTML = `<span>永盛粮业系统</span><span class="sep">/</span><b>${ROUTE_NAMES[route]}</b>`;
    view.innerHTML = '<div style="padding:60px;text-align:center;color:var(--text-3)">加载中…</div>';
    try {
      await window.pages[route](view);
    } catch (e) {
      console.error(e);
      view.innerHTML = `<div class="card card-pad" style="text-align:center;padding:60px">
        <div style="font-size:34px;margin-bottom:10px">⚠️</div>
        <div style="font-weight:700;margin-bottom:6px">页面加载失败</div>
        <div style="font-size:12.5px;color:var(--text-2)">${e.message}</div></div>`;
    }
    view.scrollTop = 0;
  }
  window.addEventListener('hashchange', render);

  /* ---------- 顶栏动作 ---------- */
  function wireTopbar() {
    document.getElementById('menuToggle').onclick = () => document.querySelector('.sidebar').classList.toggle('collapsed');

    document.getElementById('btnManual').onclick = () => modal({
      title: '用户手册', icon: 'file', wide: true,
      body: `<div class="doc-body">
        <h4>1. 系统简介</h4>
        <p>永盛粮业系统覆盖粮食收购入库、销售出库的全业务流程，并提供货位库存、客户档案、合同管理等配套能力。<b>收购登记、出库登记、新增客户、新增合同</b>的入口统一放在各业务页<b>页头右上角</b>的同一位置（与「新增货位」按钮位置一致），点击即开。合同登记弹窗含<b>签订日期</b>（默认今天，补录往日合同可改），合同列表编号列下方以「签：日期」小字显示。同类的日期填写还覆盖「新增客户」的<b>建档日期</b>、「新增货位」的<b>建仓日期</b>与「库存盘点」的<b>盘点日期</b>——均默认今天，补录往日档案在表单中直接改日期；客户列表在名称下显示建档日期，货位卡片显示建仓日期，盘点日志时间跟随所选盘点日期。工作台新增「累计总利润」KPI 卡片（已售实现口径：销售金额 − 已售吨数 × 货位采购单价，未售库存不计亏损），并提供「每日利润」曲线：<b>每日利润按吨实现</b>——当日出库结算的应收 − 实际出库吨数 × 货位采购单价，采购成本随销售结转，不会因为成本记在入库日、收入记在出库日而把利润集中堆到出库当天；需要查看<b>每天或多日的利润明细</b>时，进入「报表中心 - 利润分析」标签，可按日期范围（全部 / 本月 / 本年 / 自选区间）查看每日利润、累计利润折线图，以及区间总利润、日均利润、盈利天数 / 亏损天数 KPI 与逐日明细表，并支持 CSV 导出。<b>报表中心的「入库明细 / 出库明细」已与出入库登记表单完全联动</b>：逐笔展示登记时填写的全部资料——单号、登记日期、车牌 / 车号、司机、电话、买家、货位、品种、<b>吨数</b>、单价、金额（入库为收购金额；出库为货款、运费与应收）、<b>已付 / 已收</b>、<b>欠款</b>、发票、状态与备注，表底给出<b>吨数、金额、已付 / 已收、欠款合计</b>；每行右侧「编辑」按钮可直接调起对应的<b>收购 / 出库登记表单</b>修改，保存后报表自动刷新；原来的「毛重 / 皮重」列与「结算汇总」报表已移除。</p>
        <h4>2. 收购入库流程</h4>
        <ol>
          <li>「收购入库」点击 <b>收购登记</b>，录入车牌并选择<b>收购货位</b>（下拉带各货位实时库存，默认选中第一个货位）；<b>登记日期</b>默认今天，补录往日单据在表单中直接改日期，单号日期与列表「登记时间」同步跟随；</li>
          <li>单据状态依次流转：<b>已登记 → 已毛检 → 已皮检 → 已结算</b>；</li>
          <li>毛检、皮检录入称重数值，系统自动计算净重；</li>
          <li>结算环节确认单价后<b>按净重结算</b>，库存自动入账到所选货位并生成结算记录；入库列表新增<b>「收购货位」列</b>，每笔收购入了哪个仓一目了然，CSV 导出同步包含货位；</li>
          <li>收购单据与销售单据口径一致：列表显示<b>金额</b>、<b>应付进度</b>（<b>应付 ¥X</b> / <b>已付清</b>，附已付小字）与<b>发票状态</b>（不要 / 未开票 / 已开票）；点击「付款」在本行下方登记付给售粮人的款项，支持<b>部分付款</b>与<b>结清剩余</b>（行内操作、不弹窗），已付金额同步到客户待支付与货位台账的「已打款 / 未打款」；未开票单据点「开票」→「确认已开票」完成开票跟踪；编辑单据时已付金额封顶到新金额，不会超额。<b>多选平账</b>：列表每行最左侧有复选框，表头复选框可全选；勾选后表格上方出现平账操作条，显示<b>已选单数</b>与<b>待平账应付合计</b>，点「多选平账」并确认即可一次性结清所选单据的全部应付欠款（已付清单据自动跳过），每笔都会生成付款记录并汇入「每日收付款」，进度同步到客户待支付与货位台账。<b>一键开票</b>：点列表右上角「选待开票」可自动勾选全部「要发票·未开票」单据，也可自行勾选多行，操作条实时显示所选中的<b>待开票单数</b>，点「一键开票」并确认即批量标记为已开票（已开票 / 不要发票的单据自动跳过），仅写一条汇总日志。</li>
        </ol>
        <h4>3. 出库管理流程</h4>
        <p>出库登记填写买家、车号、<b>实际出库重量</b>、销售单价与<b>运费（按吨输入，元/吨）</b>——总运费 = 实际出库重量 × 每吨运费，可选择运费<b>我付</b>或<b>对方付</b>（我付时<b>计入应收</b>——买家连粮款带运费一起付，应收 = 货款 + 运费）；<b>出库日期</b>默认今天，补录往日单据在表单中直接改日期，出库列表设有<b>「出库时间」列</b>同步显示；发票支持三态：<b>不要发票 / 要发票·未开票 / 要发票·已开票</b>；金额按 重量 × 单价 实时计算，<b>提交即结算</b>并直接扣减货位库存，无需计划量、无需过磅。出库后可在「客户对账单」看到该笔的发票状态与需开票统计。出库列表新增<b>「利润」列</b>：按 实际出库吨数 ×（销售单价 − 货位采购单价）自动计算，货位采购单价来自关联采购合同（无合同时取入库结算均价），登记表单中也会实时显示<b>预计利润</b>。已结算单据的<b>状态列实时显示收款进度</b>——<b>已清账</b>或<b>欠款金额</b>（附已收小字）；点击「收款」在本行下方登记买家付款，支持<b>部分收款</b>与<b>结清剩余</b>（行内操作、不弹窗），已收金额自动同步到客户对待支付、工作台「待收货款」与对账单；编辑单据时已收金额封顶到新应收，不会超额。标记<b>未开票</b>的单据，行内点「开票」→「确认已开票」即可完成开票跟踪。出库同样支持<b>多选平账</b>：每行最左侧复选框可勾选多张单据（表头复选框全选），选中后表格上方平账操作条显示<b>已选单数</b>与<b>待平账应收合计</b>，点「多选平账」并确认即一次性结清所选单据的全部应收欠款（已收清单据自动跳过），每笔生成收款记录并汇入「每日收付款」，同步刷新客户对待支付与工作台「待收货款」。同样支持<b>一键开票</b>：「选待开票」一键勾选全部未开票单据后点「一键开票」，批量标记为已开票。</p>
        <h4>4. 每日收付款（侧边栏固定入口）</h4>
        <p>「业务管理」组的<b>「每日收付款」</b>把每天的收付款<b>整理成单</b>：入账、出库、合同三处登记的收付款自动汇入本表，<b>无需重复录入</b>。每笔都<b>标注数据来源</b>——<b>收购入库</b>（入库单行内「付款」，我方付给售粮人）、<b>销售出库</b>（出库单行内「收款」，买家付货款/运费）、<b>合同管理</b>（合同行内「登记收/付款」，采购=付款、销售=收款），并附来源单号、备注与所属单据的结清 / 欠款进度。<b>红色为收款（流入）、绿色为付款（流出）</b>。顶部可切换日期（‹ › 翻页、日期选择、今天 / 昨天 / 近7日 / 本月 / 全部），KPI 给出收款合计、付款合计、净额与笔数；跨日视图按日期分组并给出当日小计；「按数据来源汇总」给出三个来源各自的口径与金额；页头右上角<b>「导出 CSV」</b>一键导出当前范围的收付款清单，即当日日记账。</p>
        <h4>5. 数据筛选（侧边栏固定入口）</h4>
        <p>侧边栏「数据与系统」的<b>「数据筛选」</b>提供跨模块检索：先在顶部切换<b>业务范围</b>（收购入库 / 销售出库 / 结算记录 / 库存现状），再组合<b>日期区间、关键词（单号 / 车牌 / 客户）、往来客户、货位、单据状态、结算进度（未结清 / 已结清）、发票状态（不要 / 未开票 / 已开票）、金额区间</b>等条件，结果实时刷新并给出<b>吨数、金额、已结、未结</b>合计；顶部还有「今日 / 近 7 日 / 本月 / 未结清 / 未开票」快捷条件，一键「重置条件」恢复全量，「导出结果」把当前筛选结果导出为 CSV。各业务页不再重复放置查询条。</p>
        <h4>6. 功能中心（扩展功能）</h4>
        <p>「功能中心」按烘干、仓储、贸易等场景推荐实用功能：点击 <b>安装</b> 后立即加入侧边栏「我的功能」；可随时卸载，功能数据保留。工作台首页的功能快捷入口已按需关闭。<b>「合同管理」「客户对账单」与「每日收付款」作为内置业务页固定在侧边栏「业务管理」，与其他菜单一样点击即切换页面、无需安装。</b></p>
        <h4>7. 数据维护</h4>
        <ol>
          <li>出入库单据：<b>已登记</b>状态可点「编辑」修改车牌、货位等；任意状态可「删除」，已结算单据删除时自动回滚库存并同步删除结算记录；</li>
          <li>「出库库点」支持库点 <b>新增 / 编辑 / 删除 / 打款预付</b>，不再使用的库点可<b>「结束」</b>（结束后不再出现在收购 / 出库登记的货位选择中，可随时「重新启用」）；删除时若仍有库存或被单据 / 合同引用，会列出影响并支持<b>「清空并删除」</b>（库存清零、引用解除），干净的空货位则直接删除；<b>打款预付</b>按入库单号顺序冲抵该库点未结清的收购单，钱不够时未覆盖的单据继续挂欠款（顺延下次打款平账），多付部分转成该库点预付余额供后续同库点入库单抵扣；每笔打款都会记入<b>「每日收付款」</b>与<b>操作日志</b>，<b>打错了可在「每日收付款」里点「撤销」</b>——被冲抵的入库单恢复为未付、转进预付的余额一并收回；货位卡片只展示<b>库存与仓容</b>（含建仓日期），采购 / 销售 / 利润金额统一在下方<b>库存台账</b>按货位列示：<b>采购单价 / 采购总额 / 已打款 / 未打款</b>与关联采购合同实时联动（合同 数量 × 单价、已付、欠款自动同步；无关联合同时按累计入库结算聚合），<b>销售金额 / 利润</b>按吨实现（利润 = 销售货款（不含代垫运费）− 已售吨数 × 采购单价，未售库存不计亏损；取不到采购价时不计利润），并提供合计行便于核对；利润统一按<b>车号配对 + 日期校验</b>计算：每张出库单按自己的<b>车号</b>去找同一辆车的入库单，<b>利润 = 出库货款（不含代垫运费）− 出库吨数 × 该车号入库的采购单价</b>；同一车号会重复出现（这辆车天天来），所以配对时还要校验<b>日期</b>：默认<b>仅当天</b>（只有同一天有这辆车入库才配对，不跨天沿用旧价），可在报表中心<b>「利润分析」</b>顶部把日期校验放宽为<b>3 / 7 / 30 天内</b>或<b>不限</b>（放宽后取不晚于出库日、日期最接近的那笔入库价）；同一天这辆车有多笔入库时按吨数加权。<b>车号或日期校验不通过时不计利润</b>，明细里会注明该车号最近一次入库是哪天、早于 / 晚于本单多少天，便于判断是车号填错还是入库还没补录；补录 / 修正后自动计入。报表中心<b>「利润分析」</b>每行可点<b>「明细」</b>逐车核对该车用了哪个采购价、对应哪张入库单、成本与利润各是多少；</li>
          <li>「系统管理」提供三级数据清理：<b>清空业务数据</b>（清空单据/结算/库存/日志，保留货位、品种、客户等基础数据）、<b>清空全部数据</b>（账套一键归零：单据/客户/货位/合同/库存/日志全部删除，仅保留品种与系统设置，适合清除测试数据后重新开始）与 <b>重置演示数据</b>（全量恢复初始演示状态）。清理不可撤销，操作前建议先「备份数据」。</li>
        </ol>
        <h4>8. 客户管理</h4>
        <p>「客户管理」维护售粮人与购粮单位档案，档案含<b>建档日期</b>（默认今天，补录老客户档案可改，列表在名称下显示）；系统按客户自动汇总<b>采购 / 销售的吨数与金额</b>以及待支付金额，售粮人待支付即为应付购粮款，购粮单位待支付即为应收款。客户更名会自动同步历史单据，已被单据引用的客户不可删除。<b>出库（卖粮）登记</b>时填写的买家会<b>自动建档</b>为客户管理中的「购粮单位」，无需手动录入——若该买家名称已存在则跳过、不会重复建档；建档后自动按该客户汇总销售吨数、金额与应收。</p>
        <h4>9. 库存是怎么算出来的</h4>
        <p>库存完全由流水驱动：<b>入库结算入账 + 出库结算扣减 ± 合同调整 ± 盘点修正</b>，没有隐藏的“期初库存”。因此删光所有采购（入库）单据后，库存会随之归零；若删除时被提示“库存将为负”，说明该货位还有出库单未处理，按提示先删出库单即可。合同管理中，采购合同完成加库存、销售合同完成扣库存，删除已完成合同会自动反向回滚。</p>
        <h4>10. 数据说明与云端同步</h4>
        <p>系统已接入 <b>Supabase 云端数据库</b>：每次数据变更后自动防抖上传（约 1 秒）到你自己的 Supabase 项目，单据、库存、货位、客户、合同全部在内，<b>换设备、换浏览器、清缓存都不会丢</b>；侧边栏底部实时显示「云端已同步 · 时间」。首次打开会比较云端与本机数据的保存时间，<b>以较新的一份为准</b>（本机新则覆盖云端，云端新则拉取到本地）。当前为 <b>免登录单人版</b>：无需注册，数据直接写入你自己的 Supabase 实例，数据库完全归你所有、不会被平台回收或清空。<b>网络不通或未配置时会自动退回本地模式</b>，功能照常使用、数据存在本机，配置好并恢复网络后自动上传。仍可在「系统管理」里备份 / 恢复 JSON 做本地兜底。</p>
        <h4>10.1 数据安全：演示 / 空白数据永远不会覆盖真实数据</h4>
        <p>本机首次打开（或换了新浏览器）时，系统给的是<b>空白账套</b>，不会自动灌入演示数据，真实数据一律从云端拉取。另有五道保护：① <b>演示数据</b>永不参与云端上传（「系统管理 → 重置演示数据」只在本机演示，刷新即恢复云端数据）；② <b>空白账套</b>在云端有数据时拒绝覆盖；③ <b>首次云端拉取完成前</b>禁止任何上传；④ 云端<b>读取失败</b>时不上传（宁可暂时不同步，也不覆盖）；⑤ 只有「清空全部数据」这类<b>你主动点</b>的操作，才允许把空账套写回云端。因此不会再出现“演示数据把真实业务数据冲掉”的情况。</p>
      </div>`,
      foot: (() => { const f = document.createElement('div'); f.innerHTML = '<button class="btn btn-primary">知道了</button>'; f.querySelector('button').onclick = () => document.querySelector('.modal-close').click(); return f; })()
    });

    document.getElementById('btnAbout').onclick = () => modal({
      title: '关于系统', icon: 'grid',
      body: `<div style="text-align:center;padding:10px 0 4px">
        <img src="assets/logo.svg?v=20261027c" alt="永盛粮业" style="width:56px;height:56px;border-radius:14px;margin:0 auto 12px;display:block">
        <div style="font-size:17px;font-weight:800">永盛粮业系统</div>
        <div style="font-size:12.5px;color:var(--text-2);margin-top:4px">版本 v1.6 · 构建 ${window.__BUILD__ || '—'} · 永盛粮业 · 粮食贸易管理系统</div>
      </div>
      <div style="margin-top:16px;font-size:13px;color:var(--text-2);line-height:1.9">
        <div style="display:flex;justify-content:space-between"><span>技术架构</span><b style="color:var(--text)">纯静态 SPA · 零外部依赖</b></div>
        <div style="display:flex;justify-content:space-between"><span>数据存储</span><b style="color:var(--text)">localStorage（可平滑迁移云端数据库）</b></div>
        <div style="display:flex;justify-content:space-between"><span>部署环境</span><b style="color:var(--text)">CloudStudio / 任意静态托管</b></div>
      </div>`,
      foot: (() => { const f = document.createElement('div'); f.innerHTML = '<button class="btn btn-primary">关闭</button>'; f.querySelector('button').onclick = () => document.querySelector('.modal-close').click(); return f; })()
    });

    document.getElementById('btnSync').onclick = () => {
      const cs = window.cloudSync;
      if (!cs) { toast('云服务不可用', 'info'); return; }
      if (cs.getState().mode === 'cloud') {
        cs.pushNow().then((ok) => toast(ok ? '已手动同步到云端' : ('同步失败：' + cs.getState().error), ok ? 'ok' : 'err'));
      } else {
        toast('云端未连接：请在 js/config.js 填写 Supabase 配置并执行建表 SQL', 'warn');
      }
    };

    // 免登录模式：已移除「修改密码」按钮（见 js/config.js / cloud-sync.js）

    document.getElementById('btnExit').onclick = () => confirmDialog('退出系统', '确定要退出永盛粮业系统吗？若已连接云端，会先保存一次数据到云端。', async () => {
      if (window.cloudSync && window.cloudSync.getState().mode === 'cloud') {
        await window.cloudSync.pushNow();
      }
      toast('已退出（演示模式，刷新页面可重新进入）', 'info');
    }, '退出');
  }

  /* ---------- 时钟 ---------- */
  function tick() {
    const d = new Date();
    const W = ['日', '一', '二', '三', '四', '五', '六'][d.getDay()];
    document.getElementById('clock').textContent =
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} 周${W} ` +
      `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }

  /* ---------- 云端同步状态（侧边栏底部 + 顶栏用户名） ---------- */
  let wasSigned = false;
  function paintSyncState() {
    const cs = window.cloudSync;
    if (!cs) return;
    const s = cs.getState();
    const box = document.getElementById('netState');
    const txt = document.getElementById('netStateText');
    const userEl = document.getElementById('currentUser');
    if (s.signedIn) {
      if (box) box.classList.add('is-cloud');
      if (txt) txt.textContent = s.syncing ? '云端同步中…'
        : (s.mode === 'offline' ? '云端未连通 · 数据已存本机' : `云端已同步 · ${cs.lastSyncText() || '刚刚'}`);
      if (userEl) userEl.textContent = cs.maskPhone() || s.name || '已登录';
    } else {
      if (box) box.classList.remove('is-cloud');
      if (txt) txt.textContent = s.sdkLoaded ? '未登录 · 数据仅存本机' : '本地存储模式 · 数据已就绪';
    }
    // 登录状态变化（首次登录 / 退出）后重渲染，使用云端数据
    if (s.signedIn !== wasSigned) {
      wasSigned = s.signedIn;
      if (s.ready) render();
    }
  }

  /* ---------- 启动 ---------- */
  async function boot() {
    renderMenu(); wireTopbar(); tick(); setInterval(tick, 1000);
    // 构建版本标识（排查"改了看不到"的缓存问题）
    const bTag = document.getElementById('buildTag');
    if (bTag) bTag.textContent = '版本 ' + (window.__BUILD__ || '—');
    const vChip = document.getElementById('verChip');
    if (vChip) vChip.textContent = 'v' + (window.__BUILD__ || '—');
    // 版本变化时弹一次提示，避免"改了没变化"的困惑
    try {
      const seen = localStorage.getItem('__wb_seen_build');
      if (window.__BUILD__ && seen !== window.__BUILD__) {
        localStorage.setItem('__wb_seen_build', window.__BUILD__);
        if (seen) setTimeout(() => toast(`系统已更新至 v${window.__BUILD__}`), 600);
      }
    } catch (e) {}
    // 功能安装/卸载后自动刷新侧边栏「我的功能」
    window.features.onChange(() => renderMenu());
    const me = await api.me();
    document.getElementById('currentUser').textContent = me.name;
    document.getElementById('netStateText').textContent = '本地存储模式 · 数据已就绪';
    // 云端同步：恢复会话 / 登录 → 拉取或上传快照 → 渲染
    try {
      await window.cloudSync.start({
        snapshot: () => window.store.snapshot(),
        applySnapshot: (data) => { window.store.replaceDB(data); },
        onState: paintSyncState
      });
    } catch (e) { console.warn('云端同步启动失败', e); }
    paintSyncState();
    await render();
  }
  boot();
})(window);
