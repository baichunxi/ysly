/* ============================================================
 * store.js — 数据层
 * ------------------------------------------------------------
 * - 所有页面统一通过 store.api.* 访问数据（异步接口风格）
 * - 当前实现：localStorage 持久化（离线可用、刷新不丢）
 * - 迁移云端：只需把各方法内的实现替换为
 *   fetch(`${SUPABASE_URL}/rest/v1/...`) 即可，页面代码零改动
 * ============================================================ */
(function (window) {
  'use strict';

  const DB_KEY = 'grain_workbench_db_v2';
  const delay = (ms) => new Promise((r) => setTimeout(r, ms));

  /* ---------- 品种与质量标准（期初维护可编辑；本工作台只经营玉米） ---------- */
  const DEFAULT_VARIETIES = [
    { code: 'YM', name: '玉米', standardMoisture: 14.0, standardImpurity: 1.0, price: 2560, color: '#f59e0b' }
  ];

  const STATUS = {
    inbound: {
      registered: { label: '已登记', badge: 'b-blue' },
      grossed:    { label: '已毛检', badge: 'b-orange' },
      tared:      { label: '已皮检', badge: 'b-teal' },
      settled:    { label: '已结算', badge: 'b-green' },
      rejected:   { label: '已作废', badge: 'b-red' }
    },
    outbound: {
      registered: { label: '已登记', badge: 'b-blue' },
      grossed:    { label: '已过磅', badge: 'b-orange' },
      tared:      { label: '已皮重', badge: 'b-teal' },
      settled:    { label: '已结算', badge: 'b-green' },
      rejected:   { label: '已作废', badge: 'b-red' }
    }
  };
  const NEXT_STEP = {
    inbound: [
      { from: 'registered', to: 'grossed', action: '毛重称重' },
      { from: 'grossed',   to: 'tared',   action: '皮重称重' },
      { from: 'tared',     to: 'settled', action: '确认结算' }
    ],
    outbound: [
      { from: 'registered', to: 'grossed', action: '过磅称重' },
      { from: 'grossed',   to: 'tared',   action: '皮重称重' },
      { from: 'tared',     to: 'settled', action: '确认结算' }
    ]
  };

  /* ---------- 工具 ---------- */
  const pad = (n) => String(n).padStart(2, '0');
  const fmtDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const fmtTime = (d) => `${fmtDate(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  const today = () => fmtDate(new Date());
  // N 天前的日期对象（种子数据的建仓 / 建档日期用）
  const daysAgo = (n) => { const d = new Date(); d.setDate(d.getDate() - n); return d; };
  const uid = (p) => p + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  // 登记日期（日期选择器传入 "YYYY-MM-DD"）：未传或格式不符时取今天
  const dayOf = (dateStr) => (/^\d{4}-\d{2}-\d{2}$/.test((dateStr || '').slice(0, 10)) ? dateStr.slice(0, 10) : today());
  // 登记日期 + 当前时刻 → 完整时间戳（补录往日单据时时间部分仍为当下）
  const stampOf = (dateStr) => {
    const now = new Date();
    return `${dayOf(dateStr)} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  };
  // 单号：日期部分跟随登记日期，序号按该日期已有单据数递增（补录往日单据不撞号）
  const nextTicketNo = (prefix, arr, dateStr) => {
    const day = dayOf(dateStr);
    // 只按「当天单据数 + 1」编号会与补录往日的既有单号撞车（单号重复会让按单号查找命中另一张单），
    // 故生成后校验全局唯一，冲突则顺延
    let n = arr.filter((r) => String(r.createTime || '').slice(0, 10) === day).length + 1;
    const mk = (i) => `${prefix}-${day.replace(/-/g, '')}-${pad(i)}`;
    let no = mk(n);
    while (arr.some((r) => r.ticketNo === no)) { n += 1; no = mk(n); }
    return no;
  };
  const rnd = (min, max, dec = 2) => {
    const v = min + Math.random() * (max - min);
    return dec === 0 ? Math.round(v) : Math.round(v * 100) / 100;
  };
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

  /* ============================================================
   * 空白账套（首次打开、本地无数据时的初始状态）
   * ------------------------------------------------------------
   * 关键：绝不自动灌演示数据。真实数据只从云端拉取，
   * 否则演示/空白账套一旦上传就会覆盖云端真实业务数据。
   * 需要演示数据时，到「系统管理 → 恢复演示数据」显式载入（仅本机）。
   * ============================================================ */
  function blank() {
    return {
      // savedAt 设为远古：云端只要有数据就一定优先，空白账套永不上传覆盖
      meta: { version: 4, createdAt: new Date().toISOString(), savedAt: '2000-01-01T00:00:00.000Z', orgName: '永盛粮业', blank: true },
      user: { name: '管理员', role: '系统管理员', loginAt: new Date().toISOString() },
      varieties: JSON.parse(JSON.stringify(DEFAULT_VARIETIES)),
      cards: [],
      customers: [],
      inbound: [],
      outbound: [],
      settlements: [],
      prepayments: [],
      positionPrepay: [],   // 库点预付 / 打款台账（按库点维度）
      positions: [],
      inventory: {},
      prices: [],
      monitors: [],
      bridges: [],
      features: { installed: [], pinned: [], data: {} },
      marketManual: [],
      logs: []
    };
  }

  /* ============================================================
   * 种子数据（演示数据）
   * ============================================================ */
  function seed() {
    const db = {
      // savedAt 故意设为远古时间：演示数据永远不应抢占云端真实/空账套
      meta: { version: 4, createdAt: new Date().toISOString(), savedAt: '2000-01-01T00:00:00.000Z', orgName: '永盛粮业（演示数据）', demo: true },
      user: { name: '管理员', role: '系统管理员', loginAt: new Date().toISOString() },
      varieties: JSON.parse(JSON.stringify(DEFAULT_VARIETIES)),
      cards: [],        // 一卡通
      customers: [],    // 客户档案（售粮人 / 购粮单位）
      inbound: [],      // 入库单
      outbound: [],     // 出库单
      settlements: [],  // 结算记录（含卡支付状态）
      prepayments: [],  // 客户往来预付 / 预收台账
      positionPrepay: [], // 库点预付 / 打款台账
      positions: [      // 货位（全部为玉米仓）
        { id: 'HW-01', name: '1号货位', warehouse: '一号仓', capacity: 2000, variety: 'YM', createdDate: fmtDate(daysAgo(75)), advance: 0 },
        { id: 'HW-02', name: '2号货位', warehouse: '一号仓', capacity: 2000, variety: 'YM', createdDate: fmtDate(daysAgo(60)), advance: 0 },
        { id: 'HW-03', name: '3号货位', warehouse: '二号仓', capacity: 3000, variety: 'YM', createdDate: fmtDate(daysAgo(45)), advance: 0 },
        { id: 'HW-04', name: '4号货位', warehouse: '二号仓', capacity: 3000, variety: 'YM', createdDate: fmtDate(daysAgo(30)), advance: 0 },
        { id: 'HW-05', name: '5号货位', warehouse: '三号仓', capacity: 1500, variety: 'YM', createdDate: fmtDate(daysAgo(15)), advance: 0 }
      ],
      inventory: {},    // { positionId: tons }
      prices: [],       // 价格记录
      monitors: [       // 监控设备
        { id: 'CAM-01', name: '一号门岗摄像头', addr: '192.168.1.101:554', vendor: '海康威视', user: 'admin', pwd: '******', channel: 1, connected: false, previewing: false },
        { id: 'CAM-02', name: '地磅称重区', addr: '192.168.1.102:554', vendor: '大华', user: 'admin', pwd: '******', channel: 1, connected: false, previewing: false },
        { id: 'CAM-03', name: '仓内粮情监控', addr: '192.168.1.103:554', vendor: '宇视', user: 'admin', pwd: '******', channel: 1, connected: false, previewing: false }
      ],
      bridges: [        // 电子称
        { id: 'CB-01', name: '一号电子秤', port: 'COM1', baud: 9600, enabled: true },
        { id: 'CB-02', name: '二号电子秤', port: 'COM2', baud: 9600, enabled: false }
      ],
      features: { installed: [], pinned: [], data: {} }, // 功能中心：已安装/快捷栏固定/各功能运行时数据
      logs: []
    };

    // ---- 一卡通 ----
    const surnames = ['张', '王', '李', '赵', '刘', '陈', '杨', '黄', '周', '吴'];
    const givens = ['建军', '卫东', '志强', '国强', '桂英', '秀兰', '永强', '春花', '国庆', '德华'];
    const plates = ['京A', '冀B', '鲁C', '豫D', '皖E'];
    for (let i = 1; i <= 12; i++) {
      db.cards.push({
        id: 'C' + pad(i),
        cardNo: '6228 4801 ' + pad(i) + ' ' + (1000 + i),
        holder: pick(surnames) + pick(givens),
        idCard: '4113**********' + pad(i) + pad(i),
        phone: '138****' + (1000 + i),
        plate: pick(plates) + (10000 + Math.floor(Math.random() * 89999)),
        balance: rnd(5000, 90000, 0),
        status: i === 3 ? 'frozen' : 'active'
      });
    }

    // ---- 货位库存：完全由出入库结算流水驱动（期初为 0） ----
    // 删除已结算单据时库存自动回滚，删光单据库存即归零，账实始终可追溯
    db.positions.forEach((p) => { db.inventory[p.id] = 0; });

    // ---- 价格历史（近 30 天玉米挂牌价） ----
    let price = 2520;
    for (let i = 29; i >= 0; i--) {
      const d = new Date(); d.setDate(d.getDate() - i);
      price += rnd(-35, 38, 0);
      db.prices.push({ id: uid('P'), variety: 'YM', price, date: fmtDate(d), source: '挂牌价', note: i === 0 ? '当日挂牌' : '' });
    }
    db.prices[db.prices.length - 1].price = 2560;

    // ---- 客户档案（售粮人取一卡通持卡人，购粮单位取主要买家） ----
    const seenHolders = new Set();
    db.cards.forEach((c, i) => {
      if (seenHolders.has(c.holder)) return;
      seenHolders.add(c.holder);
      db.customers.push({ id: uid('CU'), name: c.holder, type: 'seller', phone: c.phone, cardId: c.id, remark: '', regDate: fmtDate(daysAgo(90 - i * 3)) });
    });
    ['XX饲料厂', 'XX面粉厂', 'XX养殖合作社', 'XX粮油贸易公司'].forEach((n, i) => {
      db.customers.push({ id: uid('CU'), name: n, type: 'buyer', phone: '', cardId: '', remark: '', regDate: fmtDate(daysAgo(80 - i * 15)) });
    });

    // ---- 入库单（近 30 天，覆盖各状态；流程：登记 → 毛检 → 皮检 → 结算） ----
    const statusesPool = ['settled', 'settled', 'settled', 'settled', 'tared', 'grossed', 'registered'];
    for (let i = 0; i < 26; i++) {
      const d = new Date(); d.setDate(d.getDate() - Math.floor(i / 1.6) - (Math.random() < 0.4 ? 1 : 0)); d.setHours(rnd(7, 17, 0), rnd(0, 59, 0), 0, 0);
      if (d.getTime() > Date.now()) d.setTime(Date.now() - (i + 1) * 60000);   // 种子时间不得晚于当前
      const st = i < 4 ? ['settled', 'settled', 'tared', 'grossed'][i] : pick(statusesPool);
      const rec = newInboundRecord(db, d, i + 1);
      rec.status = st;
      // 按状态补全前置数据
      if (['grossed', 'tared', 'settled'].includes(st)) applyGross(db, rec);
      if (['tared', 'settled'].includes(st)) applyTare(db, rec);
      if (st === 'settled') applySettle(db, rec);
      db.inbound.push(rec);
    }

    // ---- 出库单（从已入账货位出货，保证不穿仓） ----
    const inboundTons = {};
    db.inbound.forEach((r) => { if (r.settle) inboundTons[r.positionId] = Math.round(((inboundTons[r.positionId] || 0) + r.settle.settleWeight) * 1000) / 1000; });
    const remain = { ...inboundTons };
    for (let i = 0; i < 14; i++) {
      const d = new Date(); d.setDate(d.getDate() - Math.floor(i / 1.4) - (Math.random() < 0.35 ? 1 : 0)); d.setHours(rnd(8, 16, 0), rnd(0, 59, 0), 0, 0);
      if (d.getTime() > Date.now()) d.setTime(Date.now() - (i + 1) * 60000);   // 同上
      const st = i < 3 ? ['settled', 'settled', 'tared'][i] : pick(['registered', 'grossed', 'tared', 'settled']);
      const avail = Object.keys(remain).filter((id) => remain[id] > 40);
      const posId = avail.length ? pick(avail) : pick(Object.keys(inboundTons));
      if (st === 'settled') remain[posId] = Math.round((remain[posId] - 35) * 1000) / 1000; // 预留结算扣减
      const rec = newOutboundRecord(db, d, i + 1, posId);
      rec.status = st;
      if (['grossed', 'tared', 'settled'].includes(st)) rec.gross = { weight: rnd(30, 46), time: fmtTime(d), bridge: 'CB-01', operator: '过磅员' };
      if (['tared', 'settled'].includes(st)) rec.tare = { weight: rnd(14, 17), time: fmtTime(d), bridge: 'CB-01', operator: '过磅员' };
      if (st === 'settled') applySettleOut(db, rec);
      db.outbound.push(rec);
    }

    db.logs.push({ time: fmtTime(new Date()), user: '系统', module: '系统', action: '初始化', detail: '导入种子数据，含 26 笔入库、14 笔出库' });
    return db;
  }

  function newInboundRecord(db, date, idx) {
    const pos = pick(db.positions.filter((p) => p.variety === 'YM'));
    const card = db.cards[idx % db.cards.length];
    return {
      id: uid('IN'),
      ticketNo: `RK-${fmtDate(date).replace(/-/g, '')}-${pad(idx)}`,
      plate: card.plate,
      driver: card.holder,
      phone: card.phone,
      cardId: card.id,
      seller: card.holder,
      variety: 'YM',
      source: pick(['本地收购', '本地收购', '本地收购', '跨区调入']),
      contractNo: 'HT-' + (20260000 + idx),
      positionId: pos.id,
      status: 'registered',
      test: null, gross: null, tare: null, settle: null,
      remark: '',
      createTime: fmtTime(date),
      updateTime: fmtTime(date)
    };
  }

  function newOutboundRecord(db, date, idx, posId) {
    const pos = db.positions.find((p) => p.id === posId) || pick(db.positions.filter((p) => p.variety === 'YM'));
    return {
      id: uid('OUT'),
      ticketNo: `CK-${fmtDate(date).replace(/-/g, '')}-${pad(idx)}`,
      variety: pos.variety,
      buyer: pick(['XX饲料厂', 'XX面粉厂', 'XX养殖合作社', 'XX粮油贸易公司']),
      positionId: pos.id,
      planWeight: rnd(20, 45, 1),
      truckNo: pick(['京A', '冀B', '鲁C', '豫D', '皖E']) + (10000 + Math.floor(Math.random() * 89999)),
      price: 0,
      freight: rnd(800, 2500, 0),
      freightPayer: Math.random() < 0.5 ? 'self' : 'peer',
      status: 'registered',
      gross: null, tare: null, settle: null,
      remark: '',
      createTime: fmtTime(date),
      updateTime: fmtTime(date)
    };
  }

  function applyGross(db, rec) {
    rec.gross = { weight: rnd(36, 52, 1), time: rec.createTime, bridge: 'CB-01', operator: '过磅员' };
  }
  function applyTare(db, rec) {
    rec.tare = { weight: rnd(14.2, 16.8), time: rec.createTime, bridge: 'CB-01', operator: '过磅员' };
  }
  // 种子数据：入库结算（与 api.inboundAdvance 结算逻辑保持一致；无化验数据时按净重结算）
  function applySettle(db, rec, recordLog) {
    const v = varietyOf(db, rec.variety);
    const net = Math.round((rec.gross.weight - rec.tare.weight) * 1000) / 1000;
    const dry = rec.test ? dryWeight(net, rec.test.moisture, v.standardMoisture) : net;
    const deduct = rec.test ? impurityDeduction(net, rec.test.impurity, v.standardImpurity) : 0;
    const settleWeight = Math.round((dry - deduct) * 1000) / 1000;
    const price = v.price + rnd(-40, 60, 0);
    const amount = Math.round(settleWeight * price * 100) / 100;
    const ps = Math.random() < 0.7 ? 'paid' : 'unpaid';
    const paidAmt = ps === 'paid' ? amount : 0;
    const inv = Math.random() < 0.3 ? 'pending' : (Math.random() < 0.2 ? 'done' : 'no');
    rec.settle = {
      netWeight: net, dryWeight: dry, deduction: deduct,
      settleWeight, price, amount,
      positionId: rec.positionId, cardNo: '', payStatus: ps, paid: paidAmt,
      payments: paidAmt > 0 ? [{ amount: paidAmt, time: rec.createTime, note: '建单录入' }] : [],
      invoice: inv,
      time: rec.createTime, operator: '结算员'
    };
    db.inventory[rec.positionId] = Math.round(((db.inventory[rec.positionId] || 0) + settleWeight) * 1000) / 1000;
    if (recordLog !== false) {
      db.settlements.unshift({
        id: uid('S'), type: 'inbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: rec.variety, weight: settleWeight, price, amount,
        cardNo: '', payStatus: ps, paid: paidAmt, invoice: inv, time: rec.createTime
      });
    }
  }
  // 种子数据：出库结算
  function applySettleOut(db, rec, recordLog) {
    const net = Math.round((rec.gross.weight - rec.tare.weight) * 1000) / 1000;
    const v = varietyOf(db, rec.variety);
    const price = v.price + rnd(80, 160, 0);
    const freight = rnd(800, 2500, 0);
    const freightPayer = Math.random() < 0.5 ? 'self' : 'peer';
    const goods = Math.round(net * price * 100) / 100;
    const freightSelf = freightPayer === 'self' ? freight : 0;
    const amount = Math.round((goods + freightSelf) * 100) / 100;
    const ps = Math.random() < 0.75 ? 'paid' : 'unpaid';
    const paidAmt = ps === 'paid' ? amount : 0;
    rec.settle = {
      netWeight: net, price, goodsAmount: goods, freight, freightPayer, freightSelf,
      amount, cardNo: '', payStatus: ps, paid: paidAmt,
      payments: paidAmt > 0 ? [{ amount: paidAmt, time: rec.createTime, note: '建单录入' }] : [],
      time: rec.createTime, operator: '结算员'
    };
    db.inventory[rec.positionId] = Math.round(((db.inventory[rec.positionId] || 0) - net) * 1000) / 1000;
    if (recordLog !== false) {
      db.settlements.unshift({
        id: uid('S'), type: 'outbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: rec.variety, weight: net, price, amount,
        cardNo: '', payStatus: ps, paid: paidAmt, time: rec.createTime
      });
    }
  }

  /* ============================================================
   * 核心业务计算
   * ============================================================ */
  function varietyOf(db, code) { return db.varieties.find((v) => v.code === code) || db.varieties[0]; }
  // 结算记录实收口径：支持部分收款。兼容历史数据（无 paid 字段时按 payStatus 全收 / 未收处理）
  function settlePaidOf(s) { return s.paid != null ? Math.round((+s.paid || 0) * 100) / 100 : (s.payStatus === 'paid' ? s.amount : 0); }
  function settleLeftOf(s) { return Math.round((s.amount - settlePaidOf(s)) * 100) / 100; }
  // 发票状态归一化：no 不开票；pending 要发票·未开票；done 要发票·已开票（兼容旧数据 'yes' → 待开票）
  function invoiceNorm(v) {
    if (v === 'pending' || v === 'done') return v;
    if (v === 'yes') return 'pending';
    return 'no';
  }
  function invoiceLabel(v) { const iv = invoiceNorm(v); return iv === 'pending' ? '未开票' : iv === 'done' ? '已开票' : '不开票'; }

  /** 折干后净重 = 净重 × (1-实际水分)/(1-标准水分) */
  function dryWeight(netWeight, moisture, stdMoisture) {
    if (!(netWeight > 0)) return 0;
    const m = Math.max(0, Math.min(moisture, 30));
    return Math.round(netWeight * (1 - m / 100) / (1 - stdMoisture / 100) * 1000) / 1000;
  }
  /** 杂质超标扣量 = 净重 × max(0, 实际杂质-标准杂质) / 100 */
  function impurityDeduction(netWeight, impurity, stdImpurity) {
    if (!(netWeight > 0)) return 0;
    const over = Math.max(0, impurity - stdImpurity);
    return Math.round(netWeight * over / 100 * 1000) / 1000;
  }

  /** 入库结算试算 */
  function calcInbound(db, rec) {
    const v = varietyOf(db, rec.variety);
    const gross = rec.gross ? rec.gross.weight : 0;
    const tare = rec.tare ? rec.tare.weight : 0;
    const net = Math.round((gross - tare) * 1000) / 1000;
    const moisture = rec.test ? rec.test.moisture : v.standardMoisture;
    const impurity = rec.test ? rec.test.impurity : v.standardImpurity;
    const dry = dryWeight(net, moisture, v.standardMoisture);
    const deduct = impurityDeduction(net, impurity, v.standardImpurity);
    const settleWeight = Math.round((dry - deduct) * 1000) / 1000;
    const price = rec.settle && rec.settle.price ? rec.settle.price : v.price;
    const amount = Math.round(settleWeight * price * 100) / 100;
    return { net, moisture, impurity, dry, deduct, settleWeight, price, amount };
  }

  /** 出库结算试算：应收 = 货款 − 我付运费（对方付运费不影响应收） */
  function calcOutbound(db, rec) {
    const gross = rec.gross ? rec.gross.weight : 0;
    const tare = rec.tare ? rec.tare.weight : 0;
    const net = Math.round((gross - tare) * 1000) / 1000;
    const price = +rec.price || (rec.settle && rec.settle.price) || varietyOf(db, rec.variety).price;
    const goods = Math.round(net * price * 100) / 100;
    const freight = +rec.freight || 0;
    const freightSelf = rec.freightPayer === 'self' ? freight : 0;
    const amount = Math.round((goods + freightSelf) * 100) / 100;
    return { net, price, goods, freight, freightSelf, amount };
  }

  /* ============================================================
   * 数据库加载 / 保存
   * ============================================================ */
  let db = null;
  /* 结构兜底：本地数据、云端快照都可能缺字段（旧版本 / 手工改过 / 同步中断），
     统一在这里补齐，避免「打款已入账但随后 log 报错」这类「报错却成功」的假失败 */
  function ensureShape(d) {
    if (!d || typeof d !== 'object') return d;
    d.meta = d.meta || { version: 4, savedAt: '2000-01-01T00:00:00.000Z', orgName: '永盛粮业' };
    d.user = d.user || { name: '管理员', role: '系统管理员' };
    d.user.name = d.user.name || '管理员';
    d.varieties = Array.isArray(d.varieties) && d.varieties.length ? d.varieties : JSON.parse(JSON.stringify(DEFAULT_VARIETIES));
    d.cards = Array.isArray(d.cards) ? d.cards : [];
    d.customers = Array.isArray(d.customers) ? d.customers : [];
    d.inbound = Array.isArray(d.inbound) ? d.inbound : [];
    d.outbound = Array.isArray(d.outbound) ? d.outbound : [];
    d.settlements = Array.isArray(d.settlements) ? d.settlements : [];
    d.prepayments = Array.isArray(d.prepayments) ? d.prepayments : [];
    d.positionPrepay = Array.isArray(d.positionPrepay) ? d.positionPrepay : [];
    d.positions = Array.isArray(d.positions) ? d.positions : [];
    d.inventory = d.inventory && typeof d.inventory === 'object' ? d.inventory : {};
    d.prices = Array.isArray(d.prices) ? d.prices : [];
    d.monitors = Array.isArray(d.monitors) ? d.monitors : [];
    d.bridges = Array.isArray(d.bridges) ? d.bridges : [];
    d.features = d.features || { installed: [], pinned: [], data: {} };
    d.features.installed = Array.isArray(d.features.installed) ? d.features.installed : [];
    d.features.pinned = Array.isArray(d.features.pinned) ? d.features.pinned : [];
    d.features.data = d.features.data && typeof d.features.data === 'object' ? d.features.data : {};
    d.marketManual = Array.isArray(d.marketManual) ? d.marketManual : [];
    d.logs = Array.isArray(d.logs) ? d.logs : [];
    d.positions.forEach((p) => { if (p.advance == null) p.advance = 0; });
    return d;
  }
  function load() {
    try {
      const raw = localStorage.getItem(DB_KEY);
      if (raw) {
        db = JSON.parse(raw);
        // 数据结构升级（v4：入库流程去掉化验环节，登记→毛检→皮检→结算，按净重结算）：旧数据整体重置
        if (db.meta && db.meta.version !== 4) { db = blank(); persist(); return; }
        ensureShape(db);
        return;
      }
    } catch (e) { console.warn('本地数据解析失败，重新初始化', e); }
    // 默认给空白账套；只有测试脚本会打开 __SEED_ON_EMPTY__ 来使用演示种子
    db = (typeof window !== 'undefined' && window.__SEED_ON_EMPTY__) ? seed() : blank();
    persist();
  }
  function persist() {
    try { localStorage.setItem(DB_KEY, JSON.stringify(db)); } catch (e) { console.warn('保存失败', e); }
  }
  /** 删除某单据的全部结算记录（历史上只删过一条，重复结算会让台账销售额/吨数翻倍、利润虚高） */
  function dropSettlementsOf(refId) {
    if (!Array.isArray(db.settlements)) return;
    db.settlements = db.settlements.filter((s) => s.refId !== refId);
  }

  function save() {
    // 数据已改动后，落盘 / 云端标记都不允许把异常抛回业务操作
    // （否则会出现「提示失败，但钱其实已经打出去」的假失败）
    try {
      db.meta = db.meta || {};
      db.meta.savedAt = new Date().toISOString();
      persist();
    } catch (e) { console.warn('本地保存失败', e); }
    try {
      // 云端同步：数据变更后防抖上传（未登录 / 云服务不可用时自动跳过）
      if (window.cloudSync) window.cloudSync.markDirty();
    } catch (e) { console.warn('云端同步标记失败', e); }
  }
  /* 云端快照：读取 / 覆盖（登录后由 cloud-sync.js 调用） */
  function snapshot() { return JSON.parse(JSON.stringify(db)); }
  function replaceDB(next) {
    if (!next || !next.meta || !next.positions) return false;
    db = ensureShape(next);
    persist();   // 来自云端的数据不再回传，避免无谓往返
    return true;
  }
  // time 可传：补录往日单据时日志时间跟随所选日期（时间部分仍为当下）
  // 写日志永不阻断业务：日志只是留痕，绝不能让「已入账的操作」因为写日志失败而报「失败」
  function log(module, action, detail, time) {
    try {
      if (!Array.isArray(db.logs)) db.logs = [];
      const who = (db.user && db.user.name) || '管理员';
      db.logs.unshift({ time: time || fmtTime(new Date()), user: who, module, action, detail });
      if (db.logs.length > 300) db.logs.length = 300;
    } catch (e) { console.warn('写日志失败（不影响业务数据）', e); }
  }
  load();

  /* ============================================================
   * API 层（异步接口风格，未来可整体替换为 REST 调用）
   * ============================================================ */
  /* 出库（卖粮）登记时，自动把买家建档为客户管理中的「购粮单位」；同名已存在则跳过 */
  function autoAddBuyer(name) {
    const n = (name || '').trim();
    if (!n) return;
    if (db.customers.some((x) => x.name === n)) return;
    db.customers.push({ id: uid('CU'), name: n, type: 'buyer', phone: '', cardId: '', remark: '', regDate: dayOf() });
    log('客户管理', '自动建档', `${n}（购粮单位）`);
  }
  /* 收购（买粮）登记时，自动把供货方建档为客户管理中的「售粮人」；同名已存在则跳过 */
  function autoAddSeller(name) {
    const n = (name || '').trim();
    if (!n) return;
    if (db.customers.some((x) => x.name === n)) return;
    db.customers.push({ id: uid('CU'), name: n, type: 'seller', phone: '', cardId: '', remark: '', regDate: dayOf() });
    log('客户管理', '自动建档', `${n}（售粮人）`);
  }

  /* ============================================================
   * 财务汇总（同步内核，供 api 与页面共用，保证处处口径一致）
   * ============================================================ */
  const r2 = (v) => Math.round((+v || 0) * 100) / 100;

  /** 出库结算单的「货款」：应收里含我方代垫运费时，把运费剔除（运费代收代付，不产生利润） */
  function goodsOfOut(st) {
    if (!st) return 0;
    if (st.goodsAmount != null) return r2(st.goodsAmount);
    return r2((+st.amount || 0) - (+st.freightSelf || 0));
  }

  function positionFinanceSync() {
    // 利润一律由「唯一逐单数据源」按库点归集（见下方 outboundProfitRows 调用），
    // 此处只用结算记录汇总采购金额 / 吨数 / 已付款等台账字段。
    const result = {};
    db.positions.forEach((p) => {
      result[p.id] = { tons: 0, amount: 0, paid: 0, unpaid: 0, price: 0, outTons: 0, outAmount: 0, outGoods: 0, outFreight: 0, outCost: 0, profit: 0, noCostTons: 0, priceSource: 'none', source: 'none' };
    });
    const posOf = {}, inStatus = {};
    db.inbound.forEach((r) => { posOf[r.id] = r.positionId; inStatus[r.id] = r.status; });
    const outStatus = {};
    db.outbound.forEach((r) => { outStatus[r.id] = r.status; });
    // 已作废单据不得参与任何汇总：否则错误录入（例如单价填错）作废后仍会拉低加权采购价、虚增利润
    const voided = (s) => (s.type === 'inbound' ? inStatus[s.refId] : outStatus[s.refId]) === 'rejected';
    // 同一单据残留多条结算记录时只认一条，避免台账销售额 / 吨数翻倍导致利润虚增
    const seen = {};
    const live = (db.settlements || []).filter((s) => {
      if (!s || !s.refId || voided(s)) return false;
      const k = `${s.type}|${s.refId}`;
      if (seen[k]) return false;   // 同一单据残留多条结算记录时只认一条
      seen[k] = 1;
      return true;
    });
    // 同品种整体加权采购价：库点自身没有采购记录时兜底，避免把销售额全额算成利润
    const byVar = {};
    live.forEach((s) => {
      if (s.type !== 'inbound') return;
      const v = s.variety || '';
      byVar[v] = byVar[v] || { amount: 0, tons: 0 };
      byVar[v].amount += (+s.amount || 0);
      byVar[v].tons += (+s.weight || 0);
    });
    live.forEach((s) => {
      if (s.type === 'inbound') {
        const pid = posOf[s.refId];
        if (!pid || !result[pid]) return;
        result[pid].amount += s.amount;
        result[pid].tons += s.weight;
        result[pid].paid += settlePaidOf(s);   // 支持部分收款（欠款在末尾按 金额−已收 统一计算）
      }
    });
    // 出库侧：统一取自「唯一逐单利润明细」，按库点归集。
    // 结算记录被删 / 重建 / 时间刷新都不会再让台账与报表中心对不上。
    outboundProfitRows().forEach((x) => {
      const r = result[x.positionId];
      if (!r) return;
      r.outAmount = r2(r.outAmount + x.amount);
      r.outTons = Math.round((r.outTons + x.tons) * 1000) / 1000;
      r.outGoods = r2(r.outGoods + x.goods);
      r.outFreight = r2(r.outFreight + x.freightSelf);
      if (x.counted) {
        r.outCost = r2(r.outCost + x.cost);
        r.profit = r2(r.profit + x.profit);
      } else {
        r.noCostTons = Math.round((r.noCostTons + x.tons) * 1000) / 1000;
      }
    });
    // 合同联动：采购合同（未作废）的数量 / 单价 / 金额 / 已付 同步到关联货位
    const contracts = ((db.features || {}).data || {}).contracts || [];
    db.positions.forEach((p) => {
      const r = result[p.id];
      const linked = contracts.filter((c) => c.positionId === p.id && c.type === 'purchase' && c.status !== '已作废');
      if (linked.length) {
        const t = linked.reduce((a, c) => a + (+c.qty || 0), 0);
        const amt = linked.reduce((a, c) => a + r2((+c.qty || 0) * (+c.price || 0)), 0);
        const paid = linked.reduce((a, c) => a + (+c.paid || 0), 0);
        if (amt > 0) {
          r.tons = Math.round(t * 1000) / 1000;
          r.amount = r2(amt);
          r.paid = r2(paid);
          r.source = 'contract';
        }
      }
      if (r.source === 'none' && (r.tons > 0 || r.outTons > 0)) r.source = 'settlement';
      r.unpaid = r2(r.amount - r.paid);
      r.tons = Math.round(r.tons * 1000) / 1000;
      r.outTons = Math.round(r.outTons * 1000) / 1000;
      r.outAmount = r2(r.outAmount);
      r.outGoods = r2(r.outGoods);
      r.outFreight = r2(r.outFreight);
      if (r.tons > 0) { r.price = r2(r.amount / r.tons); r.priceSource = r.source === 'contract' ? 'contract' : 'position'; }
      else {
        const v = byVar[p.variety] || null;
        if (v && v.tons > 0) { r.price = r2(v.amount / v.tons); r.priceSource = 'variety'; }
      }
      // 利润已在出库汇总时按「车号配对」口径算好（利润 = 该车出库货款 − 吨数 × 该车号入库采购单价）；
      // 此处的 r.price 仅用于展示采购单价，不再参与利润计算
      r.outCost = r2(r.outCost);
      r.profit = r2(r.profit);
      r.noCostTons = Math.round((r.noCostTons || 0) * 1000) / 1000;
    });
    return result;
  }

  function settingsObj() {
    const f = db.features || {};
    const d = f.data || {};
    return d.settings && typeof d.settings === 'object' ? d.settings : {};
  }
  /** 计价方式已统一为「车号配对」，保留返回值仅为兼容旧调用方 */
  function profitMethod() { return 'truck'; }

  /** 车号归一化：去空格、去中间分隔符、统一大写，避免「吉A12345」与「吉A·12345」配不上 */
  function plateKey(v) {
    return String(v || '').replace(/[\s\-_.·•]/g, '').toUpperCase();
  }
  function outPlateOf(r) { return r.truckNo || r.plate || ''; }
  function inPlateOf(r) { return r.plate || r.truckNo || ''; }

  /* ---------- 车号配对计价（唯一口径） ----------
   * 利润 = 该车出库货款（不含我方代垫运费） − 该车出库吨数 × 该车入库的采购单价。
   * 采购单价取「同一车号」的入库加权价：优先当天入库，当天没收到就向前沿用最近一次该车号的入库价
   *（明细里注明是哪天、哪张入库单）。车号从未收购过 → 不计利润，避免把销售额全额算成利润。
   * 已作废的入库 / 出库单、重复结算记录一律剔除。 */
  function truckBuyIndex() {
    const byKey = {};      // `${date}|${plate}` -> 当天该车号的入库汇总
    const byPlate = {};    // plate -> [{ date, price, tons, ... }]（按日期升序，用于向前沿用）
    // 成本一律以「入库单据」为准（与出库利润同源于 db.inbound / db.outbound），
    // 不再读 db.settlements：结算记录被删 / 重建 / 时间刷新都不会改变配对结果。
    (db.inbound || []).forEach((rec) => {
      const st = rec.settle;
      if (!st || rec.status === 'rejected') return;   // 未结算 / 已作废不参与采购成本
      const plate = plateKey(inPlateOf(rec));
      if (!plate) return;
      // 日期基准固定取「单据登记日」：结算记录 time 会在编辑 / 补录时被刷新成当天，
      // 用它配对会把入库错归到别的日期 —— 这正是利润反复对不上的根源。
      const t = String(rec.createTime || st.time || '').slice(0, 10);
      if (!t) return;
      const tons = +st.settleWeight || +st.netWeight || 0;
      const amount = r2(+st.amount || 0);
      const item = {
        date: t, plate, amount, tons,
        price: tons > 0 ? r2(amount / tons) : (+st.price || 0),
        ticketNo: rec.ticketNo || '', seller: rec.seller || '', variety: rec.variety || ''
      };
      const k = `${t}|${plate}`;
      const agg = byKey[k] = byKey[k] || { date: t, plate, amount: 0, tons: 0, count: 0, tickets: [], sellers: [], varieties: [] };
      agg.amount = r2(agg.amount + item.amount);
      agg.tons = Math.round((agg.tons + item.tons) * 1000) / 1000;
      agg.count += 1;
      if (item.ticketNo) agg.tickets.push(item.ticketNo);
      if (item.seller) agg.sellers.push(item.seller);
      if (item.variety) agg.varieties.push(item.variety);
      (byPlate[plate] = byPlate[plate] || []).push(item);
    });
    Object.keys(byKey).forEach((k) => {
      const a = byKey[k];
      a.price = a.tons > 0 ? r2(a.amount / a.tons) : 0;
    });
    Object.keys(byPlate).forEach((p) => byPlate[p].sort((a, b) => (a.date < b.date ? -1 : 1)));
    return { byKey, byPlate };
  }

  /* ---------- 车号配对的「日期校验」 ----------
   * 同一车号会重复出现（这辆车每天都来送粮），所以光凭车号不够，必须再加日期校验：
   *   0（默认，严格同日）：只有「同一天」有该车号入库才配对，不跨天沿用 —— 每天进出吨数一致时最准；
   *   N（1~365）：允许向前沿用最近 N 天内该车号的入库价（同一车号重复时取日期最接近且不晚于出库日的一笔）；
   *  -1（不限）：沿用最近一次该车号的入库价，不论隔了多少天。
   * 校验不通过时不计利润，并明确提示该车号最近一次入库是哪天（早于 / 晚于出库日多少天），
   * 便于判断到底是「车号填错」还是「入库还没补录」。 */
  function truckMatchDays() {
    const v = +settingsObj().truckMatchDays;
    if (!isFinite(v) || Number.isNaN(v)) return 0;
    if (v < 0) return -1;
    return Math.min(365, Math.floor(v));
  }
  /** 日期差（天）：gap = to - from */
  function dayGap(from, to) {
    const a = Date.parse(String(from || '').slice(0, 10) + 'T00:00:00');
    const b = Date.parse(String(to || '').slice(0, 10) + 'T00:00:00');
    if (!isFinite(a) || !isFinite(b)) return null;
    return Math.round((b - a) / 86400000);
  }

  /** 给出某张出库单的采购单价：车号 + 日期双重校验，返回价格 + 来源 + 匹配的入库单信息 */
  function truckCostResolver() {
    const idx = truckBuyIndex();
    const maxDays = truckMatchDays();
    const base = { date: '', tons: 0, tickets: [], sellers: [], varieties: [], gapDays: null, sameDay: false };
    const miss = (label, extra) => ({ price: 0, src: 'none', label, ...base, ...(extra || {}) });
    return (r, date) => {
      const plate = plateKey(outPlateOf(r));
      if (!plate) return miss('出库单无车号');
      // ① 同车号 + 同一天：唯一严格匹配，同一天有多笔入库按吨数加权
      const hit = idx.byKey[`${date}|${plate}`];
      if (hit && hit.price > 0) {
        return {
          price: hit.price, src: 'truck', label: '同车号当日入库', date: hit.date,
          tons: hit.tons, tickets: hit.tickets, sellers: hit.sellers, varieties: hit.varieties,
          gapDays: 0, sameDay: true
        };
      }
      // ② 放宽时才向前沿用：取「不晚于出库日」中日期最接近的一笔，并校验间隔天数
      const hist = (idx.byPlate[plate] || []).filter((x) => x.date <= date && x.price > 0);
      if (maxDays !== 0 && hist.length) {
        const last = hist[hist.length - 1];
        const gap = dayGap(last.date, date);
        if (maxDays < 0 || (gap != null && gap <= maxDays)) {
          return {
            price: last.price, src: 'truck', label: `同车号 ${last.date.slice(5)} 入库（${gap} 天前）`,
            date: last.date, tons: last.tons, tickets: [last.ticketNo], sellers: [last.seller],
            varieties: [last.variety], gapDays: gap, sameDay: false
          };
        }
      }
      // ③ 兜底配对：该车号确有入库记录，但不在「当日 / 向前 N 天」窗口内（入库补录滞后，或超出配对窗口）。
      //    只要同车号真的收过粮，就按最近一次入库的采购价配对，避免把已实现的真实销售利润整笔漏计；
      //    优先取「出库日之前」的入库（买在卖前才合理），无前者时才退而取「出库日之后」的补录入库，
      //    并在标签里标注日期异常，便于事后核对到底是「日期填错」还是「入库晚录」。车号从未收购过仍不计利润。
      const all = (idx.byPlate[plate] || []).filter((x) => x.price > 0);
      const before = all.filter((x) => x.date <= date).sort((a, b) => (a.date < b.date ? 1 : -1));
      const after = all.filter((x) => x.date > date).sort((a, b) => (a.date < b.date ? -1 : 1));
      const pick = before[0] || after[0];
      if (!pick) return miss('无匹配入库车号');
      const gap = dayGap(date, pick.date);
      const isAfter = gap > 0;
      return {
        price: pick.price, src: 'truck',
        label: `同车号 ${pick.date.slice(5)} 入库（${isAfter ? '出库后' : '出库前'} ${Math.abs(gap)} 天${isAfter ? '补录' : '超出配对窗口'}）`,
        date: pick.date, tons: pick.tons, tickets: [pick.ticketNo], sellers: [pick.seller],
        varieties: [pick.variety], gapDays: gap, sameDay: false, dateAnomaly: true
      };
    };
  }

  /* ============================================================
   * 唯一权威：逐张出库结算单的利润明细。
   * 工作台「累计总利润」、库存台账各库点利润、报表中心「利润分析」、
   * 每日利润图、出库列表「利润」列 —— 全部只由本函数派生（仅分组维度不同），
   * 因此任何一处都不会与另一处对不上。
   * · 数据源固定 db.outbound 单据，绝不依赖 db.settlements（删 / 建 / 改结算记录不影响利润）
   * · 日期基准固定取单据登记日 createTime（编辑 / 补录不会让配对漂移）
   * ============================================================ */
  function outboundProfitRows() {
    const resolve = truckCostResolver();
    const posName = {}; db.positions.forEach((p) => { posName[p.id] = p.name; });
    const rows = [];
    (db.outbound || []).forEach((r) => {
      const st = r.settle;
      if (!st || r.status === 'rejected') return;   // 未结算 / 已作废：不产生收入也不产生成本
      const date = String(r.createTime || st.time || '').slice(0, 10);
      const c = resolve(r, date);
      const tons = +st.netWeight || +st.settleWeight || 0;
      const goods = goodsOfOut(st);
      const counted = c.price > 0 && tons > 0;
      const cost = counted ? r2(tons * c.price) : 0;
      rows.push({
        id: r.id, ticketNo: r.ticketNo, buyer: r.buyer || '', truckNo: outPlateOf(r),
        positionId: r.positionId, positionName: posName[r.positionId] || r.positionId || '',
        status: r.status, date, time: (r.createTime || st.time),
        tons: Math.round(tons * 1000) / 1000,
        salePrice: +st.price || 0, goods, amount: r2(+st.amount || 0),
        freightSelf: r2(+st.freightSelf || 0),
        costPrice: c.price, costPriceSrc: c.src, costPriceLabel: c.label, costPriceDate: c.date,
        cost, counted,
        buyTons: c.tons || 0, buyTickets: c.tickets || [], buySellers: c.sellers || [], buyVarieties: c.varieties || [],
        sameDay: !!c.sameDay, gapDays: c.gapDays == null ? null : c.gapDays, dateAnomaly: !!c.dateAnomaly,
        nearestDate: c.nearestDate || '', nearestDays: c.nearestDays == null ? null : c.nearestDays,
        nearestAfter: !!c.nearestAfter, nearestPrice: c.nearestPrice || 0,
        overTons: counted && c.tons > 0 && tons > c.tons + 0.009,
        profit: counted ? r2(goods - cost) : 0
      });
    });
    rows.sort((a, b) => (a.time < b.time ? 1 : -1));
    return rows;
  }

  /** 逐日销售利润（车号配对口径）：按出库「登记日期」归集（不以结算日期，避免有欠款时结算延迟导致跨日未匹配），利润 = 货款 − 吨数 × 该车号采购单价
   *  已作废出库单不计入；车号配不到入库（或吨数为 0）的单不计利润，只记入 noCostTons。 */
  function profitDailySync() {
    // 只做「按日分组」，逐单利润一律取自唯一数据源 outboundProfitRows()
    const byDay = {};
    outboundProfitRows().forEach((x) => {
      const key = x.date;
      const d = byDay[key] = byDay[key] || { date: key, revenue: 0, cost: 0, profit: 0, freight: 0, tons: 0, noCostTons: 0, count: 0, unmatched: 0, priceMin: 0, priceMax: 0, srcs: {} };
      d.freight = r2(d.freight + x.freightSelf);
      d.count += 1;
      if (x.counted) {
        d.revenue = r2(d.revenue + x.goods);
        d.cost = r2(d.cost + x.cost);
        d.tons = Math.round((d.tons + x.tons) * 1000) / 1000;
        d.profit = r2(d.profit + x.profit);
        d.priceMin = d.priceMin ? Math.min(d.priceMin, x.costPrice) : x.costPrice;
        d.priceMax = Math.max(d.priceMax, x.costPrice);
        d.srcs[x.costPriceLabel] = (d.srcs[x.costPriceLabel] || 0) + 1;
      } else {
        d.noCostTons = Math.round((d.noCostTons + x.tons) * 1000) / 1000;
        d.unmatched += 1;
        d.srcs[x.costPriceLabel] = (d.srcs[x.costPriceLabel] || 0) + 1;
      }
    });
    const rows = Object.keys(byDay).sort().map((k) => {
      const d = byDay[k];
      d.priceMin = r2(d.priceMin); d.priceMax = r2(d.priceMax);
      d.priceSrcText = Object.keys(d.srcs).map((s) => `${s}×${d.srcs[s]}`).join('、');
      return d;
    });
    let acc = 0;
    rows.forEach((d) => { acc = r2(acc + d.profit); d.cum = acc; });
    return {
      rows,
      total: acc,
      revenue: r2(rows.reduce((a, d) => a + d.revenue, 0)),
      cost: r2(rows.reduce((a, d) => a + d.cost, 0)),
      freight: r2(rows.reduce((a, d) => a + d.freight, 0)),
      noCostTons: Math.round(rows.reduce((a, d) => a + d.noCostTons, 0) * 1000) / 1000,
      unmatched: rows.reduce((a, d) => a + (d.unmatched || 0), 0)
    };
  }

  /** 某日利润逐单明细：直接返回唯一数据源（仅按日期过滤），不再二次计算 */
  function profitDetailSync(date) {
    const rows = outboundProfitRows();
    return date ? rows.filter((x) => x.date === date) : rows;
  }

  const api = {

    /* ---- 基础 ---- */
    async me() { return { ...db.user }; },
    async varieties() { return JSON.parse(JSON.stringify(db.varieties)); },
    async positions() { return JSON.parse(JSON.stringify(db.positions)); },
    async positionSave(p) {
      if (!p.name || !p.name.trim()) throw new Error('请填写出库名称');
      const capacity = +p.capacity > 0 ? +p.capacity : 0;  // 仓容由累计入库自动汇总，字段仅作兼容保留
      if (!p.variety) throw new Error('请选择存放品种');
      // 所属仓房不再手工录入：默认以库点名称作为所属仓房（合同自动建仓时仍可由调用方传入）
      const warehouse = (p.warehouse && p.warehouse.trim()) || p.name.trim();
      if (p.id) {
        const pos = db.positions.find((x) => x.id === p.id);
        if (!pos) throw new Error('库点不存在');
        Object.assign(pos, { name: p.name.trim(), warehouse, variety: p.variety, capacity, createdDate: dayOf(p.createdDate || pos.createdDate), advance: Math.round((+pos.advance || 0) * 100) / 100 });
        save(); log('出库库点', '编辑', `${pos.name} 信息已更新`);
        return { ...pos };
      }
      if (db.positions.some((x) => x.name === p.name.trim())) throw new Error('已存在同名库点');
      const pos = {
        id: uid('P'), name: p.name.trim(), warehouse,
        variety: p.variety, capacity, createdDate: dayOf(p.createdDate), advance: 0,
        closed: false   // 是否已结束：结束后不再出现在收购/出库登记的货位选择中
      };
      db.positions.push(pos); db.inventory[pos.id] = db.inventory[pos.id] || 0;
      save(); log('出库库点', '新增', `${pos.name}（${pos.warehouse}）`);
      return { ...pos };
    },
    /* 删除货位：默认要求库存为 0 且无单据引用；
       传 { force:true } 时允许「清空库存 + 解除单据/合同关联」后强制删除（前端需二次确认） */
    async positionDelete(id, opts) {
      const pos = db.positions.find((x) => x.id === id);
      if (!pos) throw new Error('货位不存在');
      const force = !!(opts && opts.force);
      const stock = Math.round((db.inventory[id] || 0) * 1000) / 1000;
      if (stock > 0 && !force) throw new Error(`货位 ${pos.name} 尚有库存 ${stock} 吨，清空后再删除`);
      const usedIn = db.inbound.filter((r) => r.positionId === id).length;
      const usedOut = db.outbound.filter((r) => r.positionId === id).length;
      if ((usedIn || usedOut) && !force) throw new Error(`货位 ${pos.name} 已被出入库单据引用，请先处理相关单据`);
      // 强制删除：先记账清零，再把引用置空，避免出现指向不存在货位的脏数据
      if (stock > 0) {
        db.inventory[id] = 0;
        log('出库库点', '删除清空', `${pos.name}：${stock} 吨库存随库点删除一并清零`);
      }
      if (usedIn || usedOut) {
        db.inbound.forEach((r) => { if (r.positionId === id) r.positionId = null; });
        db.outbound.forEach((r) => { if (r.positionId === id) r.positionId = null; });
        log('出库库点', '解除引用', `${pos.name}：${usedIn} 张收购单 / ${usedOut} 张出库单的库点已置空`);
      }
      const cts = ((db.features || {}).data || {}).contracts || [];
      const linked = cts.filter((c) => c.positionId === id);
      if (linked.length) {
        linked.forEach((c) => { c.positionId = null; });
        log('出库库点', '解除引用', `${pos.name}：${linked.length} 份合同的关联库点已置空`);
      }
      db.positions = db.positions.filter((x) => x.id !== id);
      delete db.inventory[id];
      save(); log('出库库点', '删除', `${pos.name}${force && (stock > 0 || usedIn || usedOut || linked.length) ? '（含强制清空/解绑）' : ''}`);
      return true;
    },
    /* 结束 / 重新启用货位：仅切换 closed 标记，不删数据、不动库存。
       结束后该货位不再出现在收购 / 出库登记的货位下拉中（可随时重新启用恢复）。 */
    async positionClose(id, closed) {
      const pos = db.positions.find((x) => x.id === id);
      if (!pos) throw new Error('库点不存在');
      const willClose = !!closed;
      pos.closed = willClose;
      save();
      log('出库库点', willClose ? '结束' : '重新启用', `${pos.name} 已${willClose ? '结束（不再出现在收/出库货位选择）' : '重新启用'}`);
      return { ...pos };
    },
    async positionAdjust(id, tons, reason, date) {
      const pos = db.positions.find((p) => p.id === id);
      if (!pos) throw new Error('库点不存在');
      if (tons == null || tons === '' || isNaN(+tons) || +tons < 0) throw new Error('请输入有效的盘点数量（不小于 0）');
      const before = db.inventory[id] || 0;
      db.inventory[id] = Math.round(+tons * 1000) / 1000;
      save();
      // 盘点日期：默认今天，补录往日盘点在此修正；日志时间跟随所选日期
      log('出库库点', '库存盘点', `${pos.name}：${before} → ${db.inventory[id]} 吨${reason ? `（${reason}）` : ''}`, stampOf(date));
      return db.inventory[id];
    },
    /* ---- 改库点：把某张出入库单据（含已结算）重新指派到另一个库点/货位 ----
       登记入错库点时用：仅改单据归属库点，并同步平移两库点的实时库存（已结算才移动吨数）；
       采购 / 销售 / 利润等聚合全部基于 records 实时重算，因此会自动归属到新库点。
       · 入库（已结算）：旧库点库存 −w，新库点库存 +w
       · 出库（已结算）：旧库点库存 +w（回补），新库点库存 −w（校验不穿仓）
       · 未结算单据：仅改 positionId，不动库存 */
    async repositionRecord(id, newPositionId, reason) {
      const newPos = db.positions.find((p) => p.id === newPositionId);
      if (!newPos) throw new Error('目标库点不存在');
      let rec = db.inbound.find((r) => r.id === id);
      const kind = rec ? 'inbound' : 'outbound';
      if (!rec) rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      const oldPosId = rec.positionId;
      if (oldPosId === newPositionId) throw new Error('新库点与当前库点相同，无需调整');
      const oldPos = db.positions.find((p) => p.id === oldPosId);
      const w = rec.settle ? (kind === 'inbound' ? (+rec.settle.settleWeight || 0) : (+rec.settle.netWeight || 0)) : 0;
      if (w > 0) {
        const oldInv = Math.round((db.inventory[oldPosId] || 0) * 1000) / 1000;
        const newInv = Math.round((db.inventory[newPositionId] || 0) * 1000) / 1000;
        if (kind === 'inbound') {
          const afterOld = Math.round((oldInv - w) * 1000) / 1000;
          if (afterOld < 0) throw new Error(`搬走后库点「${oldPos ? oldPos.name : oldPosId}」库存将为负（${afterOld} 吨），无法改库点`);
          db.inventory[oldPosId] = afterOld;
          db.inventory[newPositionId] = Math.round((newInv + w) * 1000) / 1000;
        } else {
          const afterNew = Math.round((newInv - w) * 1000) / 1000;
          if (afterNew < 0) throw new Error(`目标库点「${newPos.name}」当前库存仅 ${newInv} 吨，不足以承载本出库单 ${(+w).toFixed(3)} 吨，无法改库点`);
          db.inventory[oldPosId] = Math.round((oldInv + w) * 1000) / 1000;
          db.inventory[newPositionId] = afterNew;
        }
      }
      rec.positionId = newPositionId;
      if (rec.settle) rec.settle.positionId = newPositionId;
      rec.updateTime = fmtTime(new Date());
      save();
      log(kind === 'inbound' ? '收购入库' : '出库管理', '改库点', `${rec.ticketNo}：${oldPos ? oldPos.name : oldPosId} → ${newPos.name}${w > 0 ? `（库存 ${(+w).toFixed(3)} 吨随之转移）` : '（未结算，仅改归属）'}${reason ? `（${reason}）` : ''}`);
      return { id, kind, oldPosId, newPositionId, tons: w };
    },
    /* ---- 改单价：修正已结算单据的结算单价（吨数与库存不变） ----
       同步 rec.settle 与对应 settlement 记录的单价 / 金额；已付金额封顶到新应收，支付状态重算。
       入库：金额 = 结算吨数 × 单价；出库：金额 = 净重 × 单价 + 我付运费。 */
    async setRecordPrice(kind, id, newPrice) {
      const price = +newPrice;
      if (!price || price <= 0) throw new Error('单价必须大于 0');
      const rec = kind === 'inbound'
        ? db.inbound.find((r) => r.id === id)
        : db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('单据不存在');
      const s = rec.settle;
      if (!s) throw new Error('未结算单据暂无单价，请在结算时填写');
      const oldPrice = +s.price || 0;
      let amount;
      if (kind === 'inbound') {
        const w = +s.settleWeight || 0;
        amount = Math.round(w * price * 100) / 100;
        s.price = price; s.amount = amount;
      } else {
        const w = +s.netWeight || 0;
        const goods = Math.round(w * price * 100) / 100;
        const freightSelf = s.freightPayer === 'self' ? (+s.freight || 0) : 0;
        amount = Math.round((goods + freightSelf) * 100) / 100;
        s.price = price; s.goodsAmount = goods; s.amount = amount;
      }
      // 已付金额封顶到新应收（降价不产生负欠款），支付状态重算
      const paidCarry = Math.min(settlePaidOf(s), amount);
      s.paid = paidCarry;
      s.payStatus = amount - paidCarry <= 0.009 ? 'paid' : 'unpaid';
      // 同步一卡通结算记录，保证报表 / 结算页一致
      const st = db.settlements.find((x) => x.refId === id && x.type === kind);
      if (st) { st.price = price; st.amount = amount; st.paid = paidCarry; st.payStatus = s.payStatus; }
      rec.updateTime = fmtTime(new Date());
      save();
      log(kind === 'inbound' ? '收购入库' : '出库管理', '改单价',
        `${rec.ticketNo}：${oldPrice} → ${price} 元/吨，金额 ${amount} 元`);
      return { id, oldPrice, newPrice: price, amount, payStatus: s.payStatus };
    },
    /* ---- 库点预付 / 打款 ----
       给某库点打款：按入库单单号（ticketNo）升序顺次冲抵该库点未结清收购单。
       - 金额不够：未覆盖的单据继续挂欠款（顺延，等待下次打款平账）
       - 金额有余：超额转成该库点预付余额（pos.advance），供后续（如次日）同库点入库单自动抵扣 */
    async positionPrepay(posId, amount, note) {
      const pos = db.positions.find((p) => p.id === posId);
      if (!pos) throw new Error('库点不存在');
      let cash = Math.round((+amount || 0) * 100) / 100;
      if (cash <= 0) throw new Error('请填写有效的打款金额');
      const open = db.inbound
        .filter((r) => r.positionId === posId && r.settle)
        .map((r) => {
          const s = db.settlements.find((x) => x.refId === r.id && x.type === 'inbound');
          return { r, s, left: settleLeftOf(s || { paid: 0, amount: 0 }) };
        })
        .filter((o) => o.s && o.left > 0.009)
        .sort((a, b) => (a.r.ticketNo || '').localeCompare(b.r.ticketNo || ''));
      const applied = [];
      const now = fmtTime(new Date());
      const ppId = uid('PPY');   // 打款单据号：分摊到各入库单的付款都带上它，撤销时可精确回退
      for (const o of open) {
        if (cash <= 0.009) break;
        const pay = Math.min(o.left, cash);
        o.s.paid = Math.round((settlePaidOf(o.s) + pay) * 100) / 100;
        // advance:true —— 该笔现金已在「库点打款」整笔计入日记账，单据层面不再重复计
        o.s.payments = (o.s.payments || []).concat([{ amount: pay, time: now, note: note || `库点打款·${pos.name}`, advance: true, ppId }]);
        o.s.payStatus = settleLeftOf(o.s) <= 0.009 ? 'paid' : 'unpaid';
        if (o.r.settle) {
          o.r.settle.paid = o.s.paid;
          o.r.settle.payStatus = o.s.payStatus;
          o.r.settle.payments = o.s.payments.map((p) => ({ ...p }));
        }
        applied.push({ refId: o.r.id, ticketNo: o.r.ticketNo, amount: pay, left: settleLeftOf(o.s) });
        cash = Math.round((cash - pay) * 100) / 100;
      }
      const appliedSum = Math.round(applied.reduce((a, x) => a + x.amount, 0) * 100) / 100;
      const total = Math.round((appliedSum + cash) * 100) / 100; // 原始打款额
      let toAdvance = 0;
      if (cash > 0.009) {
        toAdvance = cash;
        pos.advance = Math.round(((+pos.advance || 0) + cash) * 100) / 100;
      }
      if (!Array.isArray(db.positionPrepay)) db.positionPrepay = [];   // 兜底：云端/旧快照缺该集合时自建
      const rec = { id: ppId, posId, posName: pos.name, amount: total, allocated: appliedSum, advance: toAdvance, applied, note: note || '库点打款', time: now };
      db.positionPrepay.push(rec);
      save();
      log('出库库点', '库点打款', `${pos.name} 打款 ${total} 元，分摊 ${applied.length} 单${toAdvance > 0 ? `，余 ${toAdvance} 元转库点预付` : ''}`);
      return { id: ppId, applied, appliedSum, toAdvance, advance: pos.advance };
    },
    /* ---- 撤销（删除）一笔库点打款 ----
       打错金额 / 打错库点时可用：按打款时的分摊明细逐单回退已付金额，
       转成库点预付的部分从预付余额扣回（已被后续入库单抵扣掉的部分如实提示）。 */
    async positionPrepayDel(id) {
      if (!Array.isArray(db.positionPrepay)) db.positionPrepay = [];
      const idx = db.positionPrepay.findIndex((p) => p.id === id);
      if (idx < 0) throw new Error('打款记录不存在或已被删除');
      const rec = db.positionPrepay[idx];
      const applied = Array.isArray(rec.applied) ? rec.applied : [];
      let reverted = 0, revertedCount = 0;
      applied.forEach((a) => {
        const s = db.settlements.find((x) => x.refId === a.refId && x.type === 'inbound');
        if (!s) return;
        const list = s.payments || [];
        let keep = list.filter((p) => p.ppId !== id);
        // 兼容旧数据（分摊明细里没有 ppId）：退掉一笔等额的「库点打款」来源付款
        if (keep.length === list.length && (+a.amount || 0) > 0) {
          let hitIdx = -1;
          for (let i = list.length - 1; i >= 0; i--) {
            const p = list[i];
            if (p.advance && Math.abs((+p.amount || 0) - (+a.amount || 0)) < 0.009) { hitIdx = i; break; }
          }
          if (hitIdx >= 0) keep = list.filter((_, i) => i !== hitIdx);
        }
        // 回退口径：只扣掉本次打款分摊掉的那部分（历史数据里「已付但未逐笔记录」的金额不受影响）
        const sumOf = (arr) => Math.round(arr.reduce((t, p) => t + (+p.amount || 0), 0) * 100) / 100;
        const removed = Math.round((sumOf(list) - sumOf(keep)) * 100) / 100;
        s.payments = keep;
        const paid = Math.max(0, Math.round((settlePaidOf(s) - removed) * 100) / 100);
        s.paid = paid;
        s.payStatus = settleLeftOf(s) <= 0.009 ? 'paid' : 'unpaid';
        const r = db.inbound.find((x) => x.id === a.refId);
        if (r && r.settle) {
          r.settle.paid = s.paid;
          r.settle.payStatus = s.payStatus;
          r.settle.payments = (s.payments || []).map((p) => ({ ...p }));
        }
        reverted = Math.round((reverted + (+a.amount || 0)) * 100) / 100;
        revertedCount += 1;
      });
      // 转预付部分：从库点预付余额扣回；已被后续入库单抵扣掉的部分无法自动回退，如实告知
      const pos = db.positions.find((p) => p.id === rec.posId);
      let advBack = 0, advShort = 0;
      if (pos) {
        const has = Math.round((+pos.advance || 0) * 100) / 100;
        const need = Math.round((+rec.advance || 0) * 100) / 100;
        advBack = Math.min(has, need);
        advShort = Math.round((need - advBack) * 100) / 100;
        pos.advance = Math.round((has - advBack) * 100) / 100;
      }
      db.positionPrepay.splice(idx, 1);
      save();
      log('出库库点', '撤销打款', `${rec.posName || '库点'} 撤销打款 ${rec.amount} 元：回退 ${revertedCount} 单共 ${reverted} 元${advBack > 0 ? `，收回预付 ${advBack} 元` : ''}${advShort > 0.009 ? `（其中 ${advShort} 元已被后续入库单抵扣，未自动回退）` : ''}`);
      return { ok: true, reverted, revertedCount, advanceBack: advBack, advanceShort: advShort };
    },
    async positionPrepayList(posId) {
      const list = (db.positionPrepay || []).map((p) => ({ ...p, applied: (p.applied || []).map((a) => ({ ...a })) }));
      return posId ? list.filter((p) => p.posId === posId) : list.sort((a, b) => (b.time || '').localeCompare(a.time || ''));
    },
    async inventory() { return { ...db.inventory }; },

    /* ---- 货位财务汇总：采购单价 / 采购总额 / 已付 / 欠款 / 销售金额 / 利润（按货位聚合） ----
       采购口径（合同与货位联动）：货位关联了未作废的采购合同时，采购单价 / 采购总额 /
       已打款 / 未打款取合同数据（数量 × 单价、已付、欠款），合同改动后实时同步；
       无关联合同时按累计入库结算聚合（source 标记口径来源）。
       利润口径（按吨实现）：利润 = 销售货款 − 已售吨数 × 采购单价，未售库存不计亏损。
         · 收入取「货款」，不含我方代垫、随货款一并收回的运费（运费一进一出，本身不产生利润）
         · 库点没有采购记录时取同品种整体加权采购价；仍无采购价则不记利润（noCostTons 标记），
           避免「有销售无采购」把全部销售额算成利润。 */
    async positionFinance() { return positionFinanceSync(); },

    /* ---- 每日销售利润：工作台「每日利润」与报表中心「利润分析」共用的唯一口径 ----
       逐张出库结算单：利润 = 货款 − 实际出库吨数 × 采购单价（库点加权价，缺则同品种加权价） */
    async profitDaily() { return { ...profitDailySync(), matchDays: truckMatchDays() }; },
    /** 利润逐单明细：date 为空返回全部，便于核对每张出库单的采购价来源 */
    async profitDetail(date) { return profitDetailSync(date); },
    /** 按车号查该车的入库采购单价（登记出库时预估利润用）：返回 { price, label, date, tons, tickets } */
    async truckCost(plate, date) {
      const resolve = truckCostResolver();
      const d = String(date || new Date().toISOString().slice(0, 10)).slice(0, 10);
      return resolve({ truckNo: plate }, d);
    },
    /** 出库单 id -> 利润明细（车号配对口径），供出库列表「利润」列直接取用 */
    async profitByOutbound() {
      const map = {};
      profitDetailSync(null).forEach((x) => { map[x.id] = x; });
      return map;
    },
    /** 计价方式：已统一为 truck（按车号配对），保留仅为兼容旧调用方 */
    async profitMethod() { return profitMethod(); },
    /** 车号配对的日期校验范围（天）：0 = 仅同日，N = 允许向前沿用 N 天内，-1 = 不限 */
    async truckMatchDays() { return truckMatchDays(); },
    async settings() { return JSON.parse(JSON.stringify(settingsObj())); },
    async settingsSave(patch) {
      db.features = db.features || { installed: [], pinned: [], data: {} };
      db.features.data = db.features.data || {};
      const s = db.features.data.settings && typeof db.features.data.settings === 'object' ? db.features.data.settings : {};
      Object.keys(patch || {}).forEach((k) => { s[k] = patch[k]; });
      db.features.data.settings = s;
      save();
      return JSON.parse(JSON.stringify(s));
    },

    /* ---- 客户档案 ---- */
    async customers() { return JSON.parse(JSON.stringify(db.customers)); },
    async customerSave(c) {
      const name = (c.name || '').trim();
      if (!name) throw new Error('请填写客户名称');
      if (c.id) {
        const cur = db.customers.find((x) => x.id === c.id);
        if (!cur) throw new Error('客户不存在');
        if (db.customers.some((x) => x.id !== c.id && x.name === name)) throw new Error('已存在同名客户');
        // 更名时同步更新历史单据上的客户名称，保证汇总不脱节
        if (cur.name !== name) {
          db.inbound.forEach((r) => { if (r.seller === cur.name) r.seller = name; });
          db.outbound.forEach((r) => { if (r.buyer === cur.name) r.buyer = name; });
        }
        Object.assign(cur, { name, type: c.type || cur.type, phone: c.phone || '', cardId: c.cardId || '', remark: c.remark || '', regDate: dayOf(c.regDate || cur.regDate), advance: (c.advance != null ? +c.advance : (cur.advance || 0)) });
        save(); log('客户管理', '编辑', `${cur.name}（${cur.type === 'seller' ? '售粮人' : '购粮单位'}）`);
        return { ...cur };
      }
      if (db.customers.some((x) => x.name === name)) throw new Error('已存在同名客户');
      // 建档日期：新建默认今天，补录老客户档案可改
      const cu = { id: uid('CU'), name, type: c.type || 'seller', phone: c.phone || '', cardId: c.cardId || '', remark: c.remark || '', regDate: dayOf(c.regDate), advance: 0 };
      db.customers.push(cu); save();
      log('客户管理', '新增', `${cu.name}（${cu.type === 'seller' ? '售粮人' : '购粮单位'}）`);
      return { ...cu };
    },
    async customerDelete(id) {
      const i = db.customers.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('客户不存在');
      const cu = db.customers[i];
      const inUse = db.inbound.some((r) => r.seller === cu.name) || db.outbound.some((r) => r.buyer === cu.name);
      if (inUse) throw new Error(`客户「${cu.name}」已被出入库单据引用，无法删除（可先作废相关单据）`);
      if ((+cu.advance || 0) > 0.009) throw new Error(`客户「${cu.name}」尚有预付余额 ${Math.round(cu.advance * 100) / 100} 元，请先清退预付再删除`);
      db.customers.splice(i, 1); save();
      log('客户管理', '删除', cu.name);
      return true;
    },
    /** 合并客户：把 from 的全部历史单据（收购售粮人 / 销售购粮单位 / 预付往来）并入 to，
     *  累加预付余额、迁移合同中的客户标注，并删除 from 档案。
     *  用于「客户名称打错，改名后发现已存在同名客户」的场景：提示用户确认同一人后调用本方法。 */
    async customerMerge(fromId, toId) {
      const from = db.customers.find((x) => x.id === fromId);
      const to = db.customers.find((x) => x.id === toId);
      if (!from || !to) throw new Error('客户不存在');
      if (from.id === to.id) throw new Error('不能合并到自身');
      const fName = from.name, tName = to.name;
      let movedInbound = 0, movedOutbound = 0, movedPrepay = 0;
      db.inbound.forEach((r) => { if (r.seller === fName) { r.seller = tName; movedInbound++; } });
      db.outbound.forEach((r) => { if (r.buyer === fName) { r.buyer = tName; movedOutbound++; } });
      (db.prepayments || []).forEach((p) => { if (p.custId === fromId) { p.custId = toId; p.custName = tName; movedPrepay++; } });
      // 合同里以客户名标注的往来一并迁移
      const cts = ((db.features || {}).data || {}).contracts || [];
      cts.forEach((c) => { if (c.customer === fName) c.customer = tName; });
      to.advance = Math.round(((to.advance || 0) + (from.advance || 0)) * 100) / 100;
      if (!to.phone && from.phone) to.phone = from.phone;
      if (!to.remark && from.remark) to.remark = from.remark;
      const idx = db.customers.findIndex((x) => x.id === fromId);
      db.customers.splice(idx, 1);
      save();
      log('客户管理', '合并', `「${fName}」并入「${tName}」（收购 ${movedInbound} 笔 / 销售 ${movedOutbound} 笔 / 预付 ${movedPrepay} 笔）`);
      return { merged: fName, into: tName, movedInbound, movedOutbound, movedPrepay };
    },
    /* ---- 客户往来账：预付 / 按客户结账 / 预付抵扣 ---- */
    async prepayments() { return (db.prepayments || []).map((p) => ({ ...p })); },
    /** 登记预付（打预付）：给该客户预存一笔余额，可用于后续到车结算时抵扣。
     *  direction 由客户类型决定：售粮人→我方付款(pay)；购粮单位→对方付款(recv)。
     *  amount 可为负表示退回预付（余额最低退到 0）。 */
    async customerPrepay(custId, amount, note) {
      const cu = db.customers.find((x) => x.id === custId);
      if (!cu) throw new Error('客户不存在');
      let amt = Math.round((+amount || 0) * 100) / 100;
      if (amt === 0) throw new Error('请填写有效的预付金额');
      const dir = cu.type === 'seller' ? 'pay' : 'recv';
      const advBefore = Math.round((+cu.advance || 0) * 100) / 100;
      let advAfter = advBefore;
      let recorded = amt;
      if (amt > 0) advAfter = Math.round((advAfter + amt) * 100) / 100;
      else { const cut = Math.min(advBefore, -amt); advAfter = Math.round((advBefore - cut) * 100) / 100; recorded = -cut; }
      cu.advance = advAfter;
      if (!Array.isArray(db.prepayments)) db.prepayments = [];
      db.prepayments.push({ id: uid('PPY'), custId, custName: cu.name, dir, amount: recorded, note: note || (amt >= 0 ? '登记预付' : '退回预付'), time: fmtTime(new Date()) });
      save();
      const verb = dir === 'pay' ? '收购预付（付给售粮人）' : '销售预收（购粮单位付来）';
      log('客户往来', verb, `${cu.name} ${recorded >= 0 ? '+' : '-'}${recorded} 元，预付余额 ${advAfter} 元`);
      return { id: db.prepayments[db.prepayments.length - 1].id, advance: advAfter, amount: recorded };
    },
    /** 按客户结账：把一笔款项分摊到该客户所有未结清单据（时间从早到晚），余款自动转预付 */
    async customerSettle(custId, amount, note) {
      const cu = db.customers.find((x) => x.id === custId);
      if (!cu) throw new Error('客户不存在');
      let cash = Math.round((+amount || 0) * 100) / 100;
      if (cash <= 0) throw new Error('请填写有效的结账金额');
      const refIds = new Set();
      db.inbound.forEach((r) => { if (r.seller === cu.name) refIds.add(r.id); });
      db.outbound.forEach((r) => { if (r.buyer === cu.name) refIds.add(r.id); });
      const open = db.settlements
        .map((s) => ({ s, left: settleLeftOf(s) }))
        .filter((o) => o.left > 0.009 && refIds.has(o.s.refId))
        .sort((a, b) => (a.s.time || '').localeCompare(b.s.time || ''));
      const applied = [];
      for (const o of open) {
        if (cash <= 0.009) break;
        const pay = Math.min(o.left, cash);
        o.s.paid = Math.round((settlePaidOf(o.s) + pay) * 100) / 100;
        o.s.payments = (o.s.payments || []).concat([{ amount: pay, time: fmtTime(new Date()), note: note || `按客户结账·${cu.name}` }]);
        o.s.payStatus = settleLeftOf(o.s) <= 0.009 ? 'paid' : 'unpaid';
        const rec = o.s.refId && db.inbound.find((r) => r.id === o.s.refId);
        if (rec && rec.settle) { rec.settle.paid = o.s.paid; rec.settle.payStatus = o.s.payStatus; }
        const recOut = o.s.refId && db.outbound.find((r) => r.id === o.s.refId);
        if (recOut && recOut.settle) { recOut.settle.paid = o.s.paid; recOut.settle.payStatus = o.s.payStatus; }
        applied.push({ ticketNo: o.s.ticketNo, amount: pay, left: settleLeftOf(o.s) });
        cash = Math.round((cash - pay) * 100) / 100;
      }
      const appliedSum = Math.round(applied.reduce((a, x) => a + x.amount, 0) * 100) / 100;
      let toAdvance = 0;
      if (cash > 0.009) {
        toAdvance = cash;
        cu.advance = Math.round(((+cu.advance || 0) + cash) * 100) / 100;
        db.prepayments.push({ id: uid('PPY'), custId, custName: cu.name, dir: cu.type === 'seller' ? 'pay' : 'recv', amount: cash, note: note || '结账余款转预付', time: fmtTime(new Date()) });
      }
      save();
      log('客户往来', '按客户结账', `${cu.name} 结账 ${amount} 元，分摊 ${applied.length} 单${toAdvance > 0 ? `，余 ${toAdvance} 元转预付` : ''}`);
      return { applied, appliedSum, toAdvance, advance: cu.advance };
    },
    /** 用预付余额抵扣该客户所有未结清单据（从早到晚），直到预付用完为止 */
    async customerDrawAdvance(custId, note) {
      const cu = db.customers.find((x) => x.id === custId);
      if (!cu) throw new Error('客户不存在');
      let adv = Math.round((+cu.advance || 0) * 100) / 100;
      if (adv <= 0.009) throw new Error('该客户暂无预付余额可抵扣');
      const refIds = new Set();
      db.inbound.forEach((r) => { if (r.seller === cu.name) refIds.add(r.id); });
      db.outbound.forEach((r) => { if (r.buyer === cu.name) refIds.add(r.id); });
      const open = db.settlements
        .map((s) => ({ s, left: settleLeftOf(s) }))
        .filter((o) => o.left > 0.009 && refIds.has(o.s.refId))
        .sort((a, b) => (a.s.time || '').localeCompare(b.s.time || ''));
      const applied = [];
      for (const o of open) {
        if (adv <= 0.009) break;
        const pay = Math.min(o.left, adv);
        o.s.paid = Math.round((settlePaidOf(o.s) + pay) * 100) / 100;
        // advance:true 标记此笔为预付抵扣，日记账不重复计入（现金已在打预付时计过）
        o.s.payments = (o.s.payments || []).concat([{ amount: pay, time: fmtTime(new Date()), note: note || `预付抵扣·${cu.name}`, advance: true }]);
        o.s.payStatus = settleLeftOf(o.s) <= 0.009 ? 'paid' : 'unpaid';
        const rec = o.s.refId && db.inbound.find((r) => r.id === o.s.refId);
        if (rec && rec.settle) { rec.settle.paid = o.s.paid; rec.settle.payStatus = o.s.payStatus; }
        const recOut = o.s.refId && db.outbound.find((r) => r.id === o.s.refId);
        if (recOut && recOut.settle) { recOut.settle.paid = o.s.paid; recOut.settle.payStatus = o.s.payStatus; }
        applied.push({ ticketNo: o.s.ticketNo, amount: pay, left: settleLeftOf(o.s) });
        adv = Math.round((adv - pay) * 100) / 100;
      }
      const used = Math.round(((+cu.advance || 0) - adv) * 100) / 100;
      cu.advance = adv;
      save();
      log('客户往来', '预付抵扣', `${cu.name} 用预付抵扣 ${applied.length} 单，消耗预付 ${used} 元，剩余 ${adv} 元`);
      return { applied, usedAdvance: used, advance: adv };
    },
    /** 客户交易汇总：入库/出库吨数与金额、待支付金额 */
    async customerStats() {
      const stl = await api.settlements();
      const unpaidByRef = {};
      stl.forEach((s) => { const left = settleLeftOf(s); if (left > 0.009) unpaidByRef[s.refId] = (unpaidByRef[s.refId] || 0) + left; });
      return db.customers.map((cu) => {
        const myIn = db.inbound.filter((r) => r.seller === cu.name && r.settle);
        const myOut = db.outbound.filter((r) => r.buyer === cu.name && r.settle);
        const inTons = myIn.reduce((a, r) => a + r.settle.settleWeight, 0);
        const inAmt = myIn.reduce((a, r) => a + r.settle.amount, 0);
        const outTons = myOut.reduce((a, r) => a + r.settle.netWeight, 0);
        const outAmt = myOut.reduce((a, r) => a + r.settle.amount, 0);
        const unpaid = myIn.concat(myOut).reduce((a, r) => a + (unpaidByRef[r.id] || 0), 0);
        return {
          id: cu.id, name: cu.name, type: cu.type, phone: cu.phone, cardId: cu.cardId, remark: cu.remark, regDate: cu.regDate || '',
          advance: Math.round((+cu.advance || 0) * 100) / 100,
          inCount: myIn.length, inTons: Math.round(inTons * 1000) / 1000, inAmt: Math.round(inAmt * 100) / 100,
          outCount: myOut.length, outTons: Math.round(outTons * 1000) / 1000, outAmt: Math.round(outAmt * 100) / 100,
          unpaid: Math.round(unpaid * 100) / 100
        };
      });
    },
    async logs() { return JSON.parse(JSON.stringify(db.logs)); },

    /* ---- 一卡通 ---- */
    async cards() { return JSON.parse(JSON.stringify(db.cards)); },
    async cardSave(card) {
      if (card.id) {
        const i = db.cards.findIndex((c) => c.id === card.id);
        db.cards[i] = { ...db.cards[i], ...card };
      } else {
        card.id = uid('C');
        card.cardNo = '6228 4801 ' + pad(db.cards.length + 1) + ' ' + (1000 + db.cards.length + 1);
        db.cards.push(card);
      }
      save(); log('一卡通', card.id ? '修改卡片' : '新增卡片', card.holder);
      return card;
    },
    async cardToggle(id) {
      const c = db.cards.find((x) => x.id === id);
      if (c) { c.status = c.status === 'active' ? 'frozen' : 'active'; save(); log('一卡通', '变更状态', `${c.holder} → ${c.status === 'active' ? '正常' : '冻结'}`); }
      return c;
    },

    /* ---- 价格 ---- */
    async prices(variety) {
      return db.prices.filter((p) => !variety || p.variety === variety)
        .sort((a, b) => b.date.localeCompare(a.date)).map((p) => ({ ...p }));
    },
    async priceSave(p) {
      p.id = uid('P');
      db.prices.push(p); save();
      log('价格维护', '新增价格', `${varietyOf(db, p.variety).name} ${p.price} 元/吨（${p.date}）`);
      return p;
    },
    async priceDelete(id) {
      db.prices = db.prices.filter((p) => p.id !== id); save();
    },

    /* ---- 入库 ---- */
    async inboundList(filter = {}) {
      let list = [...db.inbound];
      if (filter.status) list = list.filter((r) => r.status === filter.status);
      if (filter.variety) list = list.filter((r) => r.variety === filter.variety);
      if (filter.keyword) {
        const k = filter.keyword.trim();
        list = list.filter((r) => r.ticketNo.includes(k) || r.plate.includes(k) || (r.seller || '').includes(k));
      }
      if (filter.dateFrom) list = list.filter((r) => r.createTime.slice(0, 10) >= filter.dateFrom);
      if (filter.dateTo) list = list.filter((r) => r.createTime.slice(0, 10) <= filter.dateTo);
      return list.sort((a, b) => b.createTime.localeCompare(a.createTime));
    },
    async inboundCreate(data) {
      if (!data.positionId) throw new Error('请选择目标货位');
      const pos = db.positions.find((p) => p.id === data.positionId);
      if (!pos) throw new Error('请选择有效的目标货位');
      const v = varietyOf(db, pos.variety);
      const rec = {
        id: uid('IN'),
        ticketNo: nextTicketNo('RK', db.inbound, data.date),
        plate: data.plate, driver: data.driver, phone: data.phone,
        cardId: data.cardId || '', seller: data.seller,
        variety: pos.variety, source: data.source, contractNo: data.contractNo || '',
        positionId: data.positionId, status: 'registered',
        test: null, gross: null, tare: null, settle: null,
        remark: data.remark || '',
        createTime: stampOf(data.date), updateTime: fmtTime(new Date())
      };
      db.inbound.push(rec); save();
      log('收购入库', '登记', `${rec.ticketNo} ${rec.plate} ${v.name}`);
      return rec;
    },
    /** 收购直结：登记即按净重（吨数）结算入账，生成未支付结算记录（简化采购流程） */
    async inboundDirect(data) {
      if (!data.positionId) throw new Error('请选择目标货位');
      const pos = db.positions.find((p) => p.id === data.positionId);
      if (!pos) throw new Error('请选择有效的目标货位');
      const tons = +data.tons, price = +data.price;
      if (!tons || tons <= 0) throw new Error('请填写有效的吨数');
      if (!price || price <= 0) throw new Error('请填写有效的单价');
      if (!data.plate) throw new Error('请输入车牌号');
      const now = stampOf(data.date);
      const amount = Math.round(tons * price * 100) / 100;
      const invoice = invoiceNorm(data.invoice);
      // 库点预付自动抵扣：该库点有预付余额时，先冲抵本单货款（早打款的余款用于后续同库点入库单）
      let adv = Math.round((+pos.advance || 0) * 100) / 100;
      let advUsed = 0;
      if (adv > 0.009) {
        advUsed = Math.min(amount, adv);
        adv = Math.round((adv - advUsed) * 100) / 100;
        pos.advance = adv;
      }
      const paid = Math.round(advUsed * 100) / 100;
      const payStatus = amount - paid <= 0.009 ? 'paid' : 'unpaid';
      const payments = advUsed > 0.009
        ? [{ amount: advUsed, time: fmtTime(new Date()), note: `库点预付抵扣·${pos.name}`, advance: true }]
        : [];
      const rec = {
        id: uid('IN'),
        ticketNo: nextTicketNo('RK', db.inbound, data.date),
        plate: data.plate, driver: data.driver || '', phone: data.phone || '',
        cardId: '', seller: data.seller || '', variety: pos.variety,
        positionId: data.positionId, status: 'settled',
        direct: true, gross: null, tare: null, settle: null,
        remark: data.remark || '', createTime: now, updateTime: now
      };
      rec.settle = {
        netWeight: tons, dryWeight: tons, deduction: 0, settleWeight: tons,
        price, amount, positionId: data.positionId, cardNo: '', payStatus,
        paid, payments, invoice,
        time: now, operator: db.user.name
      };
      db.inventory[data.positionId] = Math.round(((db.inventory[data.positionId] || 0) + tons) * 1000) / 1000;
      db.settlements.unshift({
        id: uid('S'), type: 'inbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: rec.variety, weight: tons, price, amount,
        cardNo: '', payStatus, paid, payments: payments.map((p) => ({ ...p })), invoice, time: now
      });
      db.inbound.push(rec); save();
      autoAddSeller(data.seller);
      log('收购入库', '登记结算', `${rec.ticketNo} ${rec.plate} 吨数 ${tons} 吨，金额 ${amount} 元${advUsed > 0.009 ? `，已用库点预付抵扣 ${advUsed} 元${payStatus === 'paid' ? '' : `，尚欠 ${Math.round((amount - paid) * 100) / 100} 元`}` : ''}${invoice === 'no' ? '' : `，发票${invoiceLabel(invoice)}`}`);
      return rec;
    },
    /** 编辑直结单据：回滚旧结算后按新吨数/单价重新入账（保留支付状态） */
    async inboundDirectUpdate(id, data) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      if (!rec.settle) throw new Error('该单据不支持此编辑方式');
      const tons = +data.tons, price = +data.price;
      if (!tons || tons <= 0) throw new Error('请填写有效的吨数');
      if (!price || price <= 0) throw new Error('请填写有效的单价');
      if (!data.plate) throw new Error('请输入车牌号');
      const oldPosId = rec.positionId, oldSettle = rec.settle;
      const pos = db.positions.find((p) => p.id === (data.positionId || oldPosId));
      if (!pos) throw new Error('请选择有效的目标货位');
      const amount = Math.round(tons * price * 100) / 100;
      // 发票三态：未显式传入时沿用原状态（编辑表单始终会传 invoice）
      const invoice = data.invoice != null ? invoiceNorm(data.invoice) : invoiceNorm(oldSettle.invoice);
      const now = fmtTime(new Date());
      // 回滚旧结算（库存与结算记录）
      db.inventory[oldPosId] = Math.round(((db.inventory[oldPosId] || 0) - oldSettle.settleWeight) * 1000) / 1000;
      dropSettlementsOf(rec.id);
      // 已收金额封顶到新金额（编辑降价时不能超过新应收），支付状态随之重算
      const paidCarry = Math.min(settlePaidOf(oldSettle), amount);
      const payStatusCarry = amount - paidCarry <= 0.009 ? 'paid' : 'unpaid';
      // 写入新结算
      rec.positionId = pos.id;
      rec.settle = {
        netWeight: tons, dryWeight: tons, deduction: 0, settleWeight: tons,
        price, amount, positionId: pos.id, cardNo: '', payStatus: payStatusCarry,
        paid: paidCarry, payments: paidCarry > 0 ? (oldSettle.payments || []) : [], invoice,
        time: now, operator: db.user.name
      };
      db.inventory[pos.id] = Math.round(((db.inventory[pos.id] || 0) + tons) * 1000) / 1000;
      db.settlements.unshift({
        id: uid('S'), type: 'inbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: pos.variety, weight: tons, price, amount,
        cardNo: '', payStatus: payStatusCarry, paid: paidCarry, invoice, time: now
      });
      Object.assign(rec, {
        plate: data.plate, driver: data.driver || '', phone: data.phone || '',
        seller: (data.seller != null ? data.seller : rec.seller), variety: pos.variety, remark: data.remark || '',
        // 允许修正登记日期（补录往日单据）；未传则保持原登记时间
        createTime: data.date ? stampOf(data.date) : rec.createTime,
        updateTime: now
      });
      autoAddSeller(data.seller != null ? data.seller : rec.seller);
      save(); log('收购入库', '编辑结算', `${rec.ticketNo} 吨数 ${tons} 吨，金额 ${amount} 元${invoice === 'no' ? '' : `，发票${invoiceLabel(invoice)}`}`);
      return rec;
    },
    /** 收购登记付款（付给售粮人）：支持部分付款与「结清剩余」；金额封顶到剩余应付款 */
    async inboundPay(id, amount, note) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('入库单不存在');
      const s = db.settlements.find((x) => x.refId === id && x.type === 'inbound');
      if (!s) throw new Error('该单据尚未结算，无需登记付款');
      const remain = settleLeftOf(s);
      if (remain <= 0.009) throw new Error('该单据货款已付清');
      let amt = amount === 'all' ? remain : Math.round((+amount || 0) * 100) / 100;
      if (amt <= 0) throw new Error('请填写付款金额');
      if (amt > remain) amt = remain; // 超额按结清处理
      s.paid = Math.round((settlePaidOf(s) + amt) * 100) / 100;
      s.payments = (s.payments || []).concat([{ amount: amt, time: fmtTime(new Date()), note: note || '登记付款' }]);
      s.payStatus = settleLeftOf(s) <= 0.009 ? 'paid' : 'unpaid';
      if (rec.settle) { rec.settle.paid = s.paid; rec.settle.payStatus = s.payStatus; }
      save();
      const left = settleLeftOf(s);
      log('收购入库', '登记付款', `${rec.ticketNo} 付款 ${amt} 元${left > 0.009 ? `，尚欠 ${left} 元` : '，货款已付清'}`);
      return { id: s.id, amount: amt, paid: s.paid, unpaid: left, payStatus: s.payStatus, payments: s.payments };
    },
    /** 收购单据标记已开票（要发票·未收到 → 已收票），同步结算记录 */
    async inboundInvoice(id) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('入库单不存在');
      const cur = invoiceNorm(rec.settle ? rec.settle.invoice : rec.invoice);
      if (cur === 'no') throw new Error('该单据不需要发票，无需标记');
      if (cur === 'done') throw new Error('该单据已标记为已开票');
      rec.invoice = 'done';
      if (rec.settle) rec.settle.invoice = 'done';
      const s = db.settlements.find((x) => x.refId === id && x.type === 'inbound');
      if (s) s.invoice = 'done';
      save();
      log('收购入库', '标记开票', `${rec.ticketNo} 发票已开具`);
      return rec;
    },
    /** 批量开票（收购侧）：把多张「要发票·未开票」单据一次性标记为已开票，只写一条汇总日志 */
    async inboundInvoiceMany(ids) {
      const list = Array.isArray(ids) ? ids : [];
      const done = [], skipped = [];
      let sum = 0;   // 在循环内直接累加本单金额，避免按票号回查把同号单据重复计入
      for (const id of list) {
        const rec = db.inbound.find((r) => r.id === id);
        if (!rec) { skipped.push(id); continue; }
        const cur = invoiceNorm(rec.settle ? rec.settle.invoice : rec.invoice);
        if (cur !== 'pending') { skipped.push(rec.ticketNo || id); continue; }
        rec.invoice = 'done';
        if (rec.settle) rec.settle.invoice = 'done';
        const s = db.settlements.find((x) => x.refId === id && x.type === 'inbound');
        if (s) s.invoice = 'done';
        done.push(rec.ticketNo);
        sum += (rec.settle && rec.settle.amount) || 0;
      }
      if (!done.length) return { done, skipped, count: 0 };
      save();
      log('收购入库', '批量开票', `${done.length} 张单据已开票：${done.slice(0, 8).join('、')}${done.length > 8 ? ` 等 ${done.length} 张` : ''}${sum > 0 ? `，合计金额 ${Math.round(sum * 100) / 100} 元` : ''}`);
      return { done, skipped, count: done.length, amount: Math.round(sum * 100) / 100 };
    },
    async inboundAdvance(id, payload) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      const step = NEXT_STEP.inbound.find((s) => s.from === rec.status);
      if (!step) throw new Error('当前状态不可流转');
      const now = fmtTime(new Date());
      if (step.to === 'grossed') {
        rec.gross = { weight: +payload.weight, time: now, bridge: payload.bridge || 'CB-01', operator: db.user.name };
      } else if (step.to === 'tared') {
        rec.tare = { weight: +payload.weight, time: now, bridge: payload.bridge || 'CB-01', operator: db.user.name };
      } else if (step.to === 'settled') {
        const calc = calcInbound(db, rec);
        const price = payload.price != null && payload.price !== '' ? +payload.price : calc.price;
        const amount = Math.round(calc.settleWeight * price * 100) / 100;
        const invoice = invoiceNorm(payload.invoice);
        rec.settle = {
          netWeight: calc.net, dryWeight: calc.dry, deduction: calc.deduct,
          settleWeight: calc.settleWeight, price, amount,
          positionId: payload.positionId || rec.positionId,
          cardNo: payload.cardNo || '', payStatus: 'unpaid', paid: 0, payments: [], invoice,
          time: now, operator: db.user.name
        };
        rec.positionId = rec.settle.positionId;
        // 入库入账：库存增加
        db.inventory[rec.positionId] = Math.round(((db.inventory[rec.positionId] || 0) + calc.settleWeight) * 1000) / 1000;
        db.settlements.unshift({
          id: uid('S'), type: 'inbound', refId: rec.id, ticketNo: rec.ticketNo,
          variety: rec.variety, weight: calc.settleWeight, price, amount,
          cardNo: rec.settle.cardNo, payStatus: 'unpaid', paid: 0, payments: [], invoice, time: now
        });
        log('收购入库', '结算', `${rec.ticketNo} 结算重量 ${calc.settleWeight} 吨，金额 ${amount} 元${invoice === 'no' ? '' : `，发票${invoiceLabel(invoice)}`}`);
      }
      rec.status = step.to; rec.updateTime = now;
      save();
      return { rec, step };
    },
    async inboundReject(id, reason) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      rec.status = 'rejected'; rec.remark = reason || rec.remark; rec.updateTime = fmtTime(new Date());
      save(); log('收购入库', '作废', `${rec.ticketNo}：${reason || '无理由'}`);
      return rec;
    },
    async inboundUpdate(id, data) {
      const rec = db.inbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      if (rec.status !== 'registered') throw new Error('仅「已登记」状态的单据可编辑，后续环节请按流程流转或作废重开');
      if (!data.plate) throw new Error('请输入车牌号');
      if (!data.positionId) throw new Error('请选择目标货位');
      const v = varietyOf(db, db.positions.find((p) => p.id === data.positionId).variety);
      Object.assign(rec, {
        plate: data.plate, driver: data.driver, phone: data.phone,
        seller: (data.seller != null ? data.seller : rec.seller), cardId: data.cardId || '',
        variety: db.positions.find((p) => p.id === data.positionId).variety,
        source: data.source, contractNo: data.contractNo || '',
        positionId: data.positionId, remark: data.remark || '',
        // 允许修正登记日期（补录往日单据）；未传则保持原登记时间
        createTime: data.date ? stampOf(data.date) : rec.createTime,
        updateTime: fmtTime(new Date())
      });
      save(); log('收购入库', '编辑', `${rec.ticketNo} ${v.name} ${rec.plate}`);
      return rec;
    },
    async inboundDelete(id) {
      const i = db.inbound.findIndex((r) => r.id === id);
      if (i < 0) throw new Error('记录不存在');
      const rec = db.inbound[i];
      if (rec.settle) {
        // 已结算：回滚库存并删除对应结算记录
        const w = rec.settle.settleWeight || 0;
        const after = Math.round(((db.inventory[rec.positionId] || 0) - w) * 1000) / 1000;
        if (after < 0) {
          const pos = db.positions.find((p) => p.id === rec.positionId);
          throw new Error(`删除后货位「${pos ? pos.name : rec.positionId}」库存将为 ${after} 吨，请先删除或作废该货位的出库单据`);
        }
        db.inventory[rec.positionId] = after;
        dropSettlementsOf(rec.id);
        log('收购入库', '删除', `${rec.ticketNo} 已结算单据删除，库存回滚 −${w} 吨，结算记录同步删除`);
      } else {
        log('收购入库', '删除', `${rec.ticketNo}（${STATUS.inbound[rec.status].label}）`);
      }
      db.inbound.splice(i, 1); save();
      return true;
    },

    /* ---- 出库 ---- */
    async outboundList(filter = {}) {
      let list = [...db.outbound];
      if (filter.status) list = list.filter((r) => r.status === filter.status);
      if (filter.keyword) {
        const k = filter.keyword.trim();
        list = list.filter((r) => r.ticketNo.includes(k) || (r.buyer || '').includes(k));
      }
      if (filter.dateFrom) list = list.filter((r) => r.createTime.slice(0, 10) >= filter.dateFrom);
      if (filter.dateTo) list = list.filter((r) => r.createTime.slice(0, 10) <= filter.dateTo);
      return list.sort((a, b) => b.createTime.localeCompare(a.createTime));
    },
    async outboundCreate(data) {
      const pos = db.positions.find((p) => p.id === data.positionId);
      if (!pos) throw new Error('请选择有效的发货货位');
      const stock = db.inventory[data.positionId] || 0;
      if (!data.buyer) throw new Error('请填写购粮单位');
      if (!data.price || +data.price <= 0) throw new Error('请填写销售单价（元/吨）');
      if (+data.freight < 0) throw new Error('运费不能为负');
      const rec = {
        id: uid('OUT'),
        ticketNo: nextTicketNo('CK', db.outbound, data.date),
        variety: pos.variety, buyer: data.buyer,
        truckNo: (data.truckNo || '').trim(),
        positionId: data.positionId, planWeight: +data.planWeight || 0,
        price: +data.price || 0,
        freight: +data.freight || 0,
        freightPayer: data.freightPayer === 'self' ? 'self' : 'peer',
        status: 'registered', gross: null, tare: null, settle: null,
        remark: data.remark || '',
        createTime: stampOf(data.date), updateTime: fmtTime(new Date())
      };
      if (stock < rec.planWeight) throw new Error(`货位 ${pos ? pos.name : ''} 当前库存 ${stock} 吨，不足计划出库量 ${rec.planWeight} 吨`);
      db.outbound.push(rec); save();
      log('出库管理', '登记', `${rec.ticketNo} ${rec.buyer} 计划 ${rec.planWeight} 吨，单价 ${rec.price} 元/吨`);
      return rec;
    },
    /* ---- 出库直结：登记即结算，填写实际出库重量，直接扣库存（无需计划量 / 过磅） ---- */
    async outboundDirect(data) {
      const pos = db.positions.find((p) => p.id === data.positionId);
      if (!pos) throw new Error('请选择有效的发货货位');
      if (!data.buyer) throw new Error('请填写购粮单位');
      const tons = +data.tons;
      if (!tons || tons <= 0) throw new Error('请填写实际出库重量');
      const price = +data.price;
      if (!price || price <= 0) throw new Error('请填写销售单价（元/吨）');
      if (+data.freight < 0) throw new Error('运费不能为负');
      const stock = db.inventory[data.positionId] || 0;
      if (stock + 0.001 < tons) throw new Error(`货位「${pos.name}」当前库存 ${stock} 吨，不足出库 ${tons} 吨`);
      const now = stampOf(data.date);
      const freight = Math.round((+data.freight || 0) * 100) / 100;
      const freightPayer = data.freightPayer === 'self' ? 'self' : 'peer';
      const goods = Math.round(tons * price * 100) / 100;
      const freightSelf = freightPayer === 'self' ? freight : 0;
      const amount = Math.round((goods + freightSelf) * 100) / 100;
      const invoice = invoiceNorm(data.invoice);
      const rec = {
        id: uid('OUT'),
        ticketNo: nextTicketNo('CK', db.outbound, data.date),
        variety: pos.variety, buyer: data.buyer, truckNo: (data.truckNo || '').trim(),
        positionId: data.positionId,
        // 直结单据无「计划量/过磅」之分，planWeight 仅为兼容旧字段保留，等于实际出库重量
        planWeight: tons, price, freight, freightPayer, invoice,
        status: 'settled', direct: true, gross: null, tare: null, settle: null,
        remark: data.remark || '', createTime: now, updateTime: now
      };
      rec.settle = {
        netWeight: tons, price, goodsAmount: goods, freight, freightPayer, freightSelf,
        amount, invoice, cardNo: '', payStatus: 'unpaid', paid: 0, payments: [],
        time: now, operator: db.user.name
      };
      // 出库扣减库存
      db.inventory[rec.positionId] = Math.round((stock - tons) * 1000) / 1000;
      db.settlements.unshift({
        id: uid('S'), type: 'outbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: rec.variety, weight: tons, price, amount,
        cardNo: '', payStatus: 'unpaid', paid: 0, payments: [], invoice, time: now
      });
      db.outbound.push(rec);
      autoAddBuyer(data.buyer);
      save();
      log('出库管理', '登记结算', `${rec.ticketNo} ${rec.buyer} 实际出库 ${tons} 吨，货款 ${goods} 元${freightSelf ? `，我付运费 ${freight} 元计入应收，应收 ${amount} 元` : `，应收 ${amount} 元`}${invoice === 'no' ? '，不开票' : `，发票${invoiceLabel(invoice)}`}`);
      return rec;
    },
    /** 编辑出库直结单据：回滚旧结算库存后按新重量/单价重新入账（保留支付状态） */
    async outboundDirectUpdate(id, data) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      if (!rec.settle) throw new Error('该单据不支持此编辑方式');
      const tons = +data.tons, price = +data.price;
      if (!tons || tons <= 0) throw new Error('请填写实际出库重量');
      if (!price || price <= 0) throw new Error('请填写销售单价（元/吨）');
      if (!data.buyer) throw new Error('请填写购粮单位');
      if (+data.freight < 0) throw new Error('运费不能为负');
      const newPosId = data.positionId || rec.positionId;
      const pos = db.positions.find((p) => p.id === newPosId);
      if (!pos) throw new Error('请选择有效的发货货位');
      const oldPosId = rec.positionId, oldSettle = rec.settle;
      const now = fmtTime(new Date());
      // 本单此前占用的出库量（回滚基准）：优先取结算净重，缺失时回退到计划量
      const oldOut = (oldSettle && (oldSettle.netWeight || oldSettle.settleWeight)) || rec.planWeight || 0;
      // 先校验（不落任何修改）：可出库量 = 新货位库存 + 若新旧同货位则加上本次回滚的量
      const avail = (db.inventory[newPosId] || 0) + (newPosId === oldPosId ? oldOut : 0);
      if (avail + 0.001 < tons) throw new Error(`货位「${pos.name}」可用库存 ${avail} 吨，不足出库 ${tons} 吨`);
      // 回滚旧结算（库存加回 + 删除旧结算记录）
      db.inventory[oldPosId] = Math.round(((db.inventory[oldPosId] || 0) + oldOut) * 1000) / 1000;
      dropSettlementsOf(rec.id);
      const stock = db.inventory[newPosId] || 0;
      // 重新入账
      const freight = Math.round((+data.freight || 0) * 100) / 100;
      const freightPayer = data.freightPayer === 'self' ? 'self' : 'peer';
      const goods = Math.round(tons * price * 100) / 100;
      const freightSelf = freightPayer === 'self' ? freight : 0;
      const amount = Math.round((goods + freightSelf) * 100) / 100;
      const invoice = invoiceNorm(data.invoice);
      // 已收金额封顶到新应收（编辑后不得超额），支付状态随之重算
      const paidCarry = Math.min(settlePaidOf(oldSettle), amount);
      const payStatusCarry = amount - paidCarry <= 0.009 ? 'paid' : 'unpaid';
      rec.positionId = newPosId; rec.variety = pos.variety;
      rec.planWeight = tons; rec.price = price; rec.freight = freight;
      rec.freightPayer = freightPayer; rec.invoice = invoice;
      rec.settle = {
        netWeight: tons, price, goodsAmount: goods, freight, freightPayer, freightSelf,
        amount, invoice, cardNo: oldSettle.cardNo || '', payStatus: payStatusCarry,
        paid: paidCarry, payments: paidCarry > 0 ? (oldSettle.payments || []) : [],
        time: now, operator: db.user.name
      };
      Object.assign(rec, {
        buyer: data.buyer, truckNo: (data.truckNo || '').trim(),
        remark: data.remark || '',
        // 允许修正出库日期（补录往日单据）；未传则保持原登记时间
        createTime: data.date ? stampOf(data.date) : rec.createTime,
        updateTime: now
      });
      db.inventory[newPosId] = Math.round((stock - tons) * 1000) / 1000;
      db.settlements.unshift({
        id: uid('S'), type: 'outbound', refId: rec.id, ticketNo: rec.ticketNo,
        variety: rec.variety, weight: tons, price, amount,
        cardNo: rec.settle.cardNo, payStatus: payStatusCarry, paid: paidCarry, invoice, time: now
      });
      autoAddBuyer(data.buyer);
      save(); log('出库管理', '编辑结算', `${rec.ticketNo} 实际出库 ${tons} 吨，应收 ${amount} 元${invoice === 'no' ? '' : `，发票${invoiceLabel(invoice)}`}`);
      return rec;
    },
    /** 出库单据标记已开票（要发票·未开票 → 已开票），同步结算记录 */
    async outboundInvoice(id) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('出库单不存在');
      const cur = invoiceNorm(rec.settle ? rec.settle.invoice : rec.invoice);
      if (cur === 'no') throw new Error('该单据不开票，无需标记');
      if (cur === 'done') throw new Error('该单据已标记为已开票');
      rec.invoice = 'done';
      if (rec.settle) rec.settle.invoice = 'done';
      const s = db.settlements.find((x) => x.refId === id && x.type === 'outbound');
      if (s) s.invoice = 'done';
      save();
      log('出库管理', '标记开票', `${rec.ticketNo} 发票已开具`);
      return rec;
    },
    /** 批量开票（销售侧）：把多张「要发票·未开票」单据一次性标记为已开票，只写一条汇总日志 */
    async outboundInvoiceMany(ids) {
      const list = Array.isArray(ids) ? ids : [];
      const done = [], skipped = [];
      let sum = 0;   // 同上：循环内累加，不按票号回查
      for (const id of list) {
        const rec = db.outbound.find((r) => r.id === id);
        if (!rec) { skipped.push(id); continue; }
        const cur = invoiceNorm(rec.settle ? rec.settle.invoice : rec.invoice);
        if (cur !== 'pending') { skipped.push(rec.ticketNo || id); continue; }
        rec.invoice = 'done';
        if (rec.settle) rec.settle.invoice = 'done';
        const s = db.settlements.find((x) => x.refId === id && x.type === 'outbound');
        if (s) s.invoice = 'done';
        done.push(rec.ticketNo);
        sum += (rec.settle && rec.settle.amount) || 0;
      }
      if (!done.length) return { done, skipped, count: 0 };
      save();
      log('出库管理', '批量开票', `${done.length} 张单据已开票：${done.slice(0, 8).join('、')}${done.length > 8 ? ` 等 ${done.length} 张` : ''}${sum > 0 ? `，合计金额 ${Math.round(sum * 100) / 100} 元` : ''}`);
      return { done, skipped, count: done.length, amount: Math.round(sum * 100) / 100 };
    },
    /** 出库登记收款（买家付款）：支持部分收款与「结清剩余」；金额封顶到剩余欠款 */
    async outboundPay(id, amount, note) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('出库单不存在');
      const s = db.settlements.find((x) => x.refId === id && x.type === 'outbound');
      if (!s) throw new Error('该单据尚未结算，无需登记收款');
      const remain = settleLeftOf(s);
      if (remain <= 0.009) throw new Error('该单据货款已结清');
      let amt = amount === 'all' ? remain : Math.round((+amount || 0) * 100) / 100;
      if (amt <= 0) throw new Error('请填写收款金额');
      if (amt > remain) amt = remain; // 超额按结清处理
      s.paid = Math.round((settlePaidOf(s) + amt) * 100) / 100;
      s.payments = (s.payments || []).concat([{ amount: amt, time: fmtTime(new Date()), note: note || '登记收款' }]);
      s.payStatus = settleLeftOf(s) <= 0.009 ? 'paid' : 'unpaid';
      if (rec.settle) { rec.settle.paid = s.paid; rec.settle.payStatus = s.payStatus; }
      save();
      const left = settleLeftOf(s);
      log('出库管理', '登记收款', `${rec.ticketNo} 收款 ${amt} 元${left > 0.009 ? `，尚欠 ${left} 元` : '，货款已结清'}`);
      return { id: s.id, amount: amt, paid: s.paid, unpaid: left, payStatus: s.payStatus, payments: s.payments };
    },
    async outboundAdvance(id, payload) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      const step = NEXT_STEP.outbound.find((s) => s.from === rec.status);
      if (!step) throw new Error('当前状态不可流转');
      const now = fmtTime(new Date());
      if (step.to === 'grossed') {
        rec.gross = { weight: +payload.weight, time: now, bridge: payload.bridge || 'CB-01', operator: db.user.name };
      } else if (step.to === 'tared') {
        rec.tare = { weight: +payload.weight, time: now, bridge: payload.bridge || 'CB-01', operator: db.user.name };
      } else if (step.to === 'settled') {
        const calc = calcOutbound(db, rec);
        const price = payload.price != null && payload.price !== '' ? +payload.price : calc.price;
        const goods = Math.round(calc.net * price * 100) / 100;
        const freight = payload.freight != null && payload.freight !== '' ? +payload.freight : calc.freight;
        const freightPayer = payload.freightPayer || rec.freightPayer || 'peer';
        const freightSelf = freightPayer === 'self' ? freight : 0;
        const amount = Math.round((goods + freightSelf) * 100) / 100;
        rec.settle = {
          netWeight: calc.net, price, goodsAmount: goods, freight, freightPayer, freightSelf,
          amount, cardNo: payload.cardNo || '', payStatus: 'unpaid', paid: 0, payments: [],
          time: now, operator: db.user.name
        };
        // 出库扣减库存
        db.inventory[rec.positionId] = Math.round(((db.inventory[rec.positionId] || 0) - calc.net) * 1000) / 1000;
        db.settlements.unshift({
          id: uid('S'), type: 'outbound', refId: rec.id, ticketNo: rec.ticketNo,
          variety: rec.variety, weight: calc.net, price, amount,
          cardNo: rec.settle.cardNo, payStatus: 'unpaid', paid: 0, payments: [], time: now
        });
        log('出库管理', '结算', `${rec.ticketNo} 净重 ${calc.net} 吨，货款 ${goods} 元${freightSelf ? `，我付运费 ${freight} 元计入应收，应收 ${amount} 元` : `，应收 ${amount} 元`}`);
      }
      rec.status = step.to; rec.updateTime = now;
      save();
      return { rec, step };
    },
    async outboundReject(id, reason) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      rec.status = 'rejected'; rec.remark = reason || rec.remark; rec.updateTime = fmtTime(new Date());
      save(); log('出库管理', '作废', `${rec.ticketNo}：${reason || '无理由'}`);
      return rec;
    },
    async outboundUpdate(id, data) {
      const rec = db.outbound.find((r) => r.id === id);
      if (!rec) throw new Error('记录不存在');
      if (rec.status !== 'registered') throw new Error('仅「已登记」状态的单据可编辑，后续环节请按流程流转或作废重开');
      if (!data.buyer) throw new Error('请填写购粮单位');
      if (!data.positionId) throw new Error('请选择发货货位');
      if (!data.price || +data.price <= 0) throw new Error('请填写销售单价（元/吨）');
      const planWeight = +data.planWeight || 0;
      if (planWeight <= 0) throw new Error('计划出库量必须大于 0');
      const stock = db.inventory[data.positionId] || 0;
      if (stock < planWeight) throw new Error(`货位当前库存 ${stock} 吨，不足计划出库量 ${planWeight} 吨`);
      Object.assign(rec, {
        variety: db.positions.find((p) => p.id === data.positionId).variety, buyer: data.buyer,
        truckNo: (data.truckNo || '').trim(),
        positionId: data.positionId, planWeight,
        price: +data.price || 0, freight: +data.freight || 0,
        freightPayer: data.freightPayer === 'self' ? 'self' : 'peer',
        remark: data.remark || '',
        // 允许修正出库日期（补录往日单据）；未传则保持原登记时间
        createTime: data.date ? stampOf(data.date) : rec.createTime,
        updateTime: fmtTime(new Date())
      });
      save(); log('出库管理', '编辑', `${rec.ticketNo} ${rec.buyer} 计划 ${planWeight} 吨`);
      return rec;
    },
    async outboundDelete(id) {
      const i = db.outbound.findIndex((r) => r.id === id);
      if (i < 0) throw new Error('记录不存在');
      const rec = db.outbound[i];
      if (rec.settle) {
        // 已结算：回滚库存并删除对应结算记录
        const w = rec.settle.netWeight || 0;
        db.inventory[rec.positionId] = Math.round(((db.inventory[rec.positionId] || 0) + w) * 1000) / 1000;
        dropSettlementsOf(rec.id);
        log('出库管理', '删除', `${rec.ticketNo} 已结算单据删除，库存回滚 +${w} 吨，结算记录同步删除`);
      } else {
        log('出库管理', '删除', `${rec.ticketNo}（${STATUS.outbound[rec.status].label}）`);
      }
      db.outbound.splice(i, 1); save();
      return true;
    },

    /* ---- 结算 ---- */
    async settlements() {
      return db.settlements.map((s) => ({ ...s }));
    },
    async settlementPay(id) {
      const s = db.settlements.find((x) => x.id === id);
      if (!s) throw new Error('结算记录不存在');
      s.payStatus = s.payStatus === 'paid' ? 'unpaid' : 'paid';
      s.paid = s.payStatus === 'paid' ? s.amount : 0;   // 与实收金额保持一致
      save(); log('一卡通结算', s.payStatus === 'paid' ? '确认收款' : '取消收款', `${s.ticketNo} ${s.amount} 元`);
      return s;
    },
    async settlementDelete(id) {
      const i = db.settlements.findIndex((x) => x.id === id);
      if (i < 0) throw new Error('结算记录不存在');
      const s = db.settlements[i];
      db.settlements.splice(i, 1);
      save(); log('一卡通结算', '删除结算记录', `${s.ticketNo} ${s.amount} 元`);
      return true;
    },
    /* ---- 库存调整（合同管理等外部模块联动用） ---- */
    async stockAdjust(positionId, delta, reason) {
      const pos = db.positions.find((p) => p.id === positionId);
      if (!pos) throw new Error('货位不存在');
      const cur = db.inventory[positionId] || 0;
      const d = Math.round(+delta * 1000) / 1000;
      if (d < 0 && cur + d < 0) throw new Error(`货位「${pos.name}」当前库存仅 ${cur} 吨，不足以出库 ${-d} 吨`);
      db.inventory[positionId] = Math.round((cur + d) * 1000) / 1000;
      save(); log('合同管理', '库存联动', `${pos.name} ${d > 0 ? '+' : ''}${d} 吨（${reason}）`);
      return db.inventory[positionId];
    },
    /* ---- 清空业务数据（保留货位 / 品种 / 价格 / 用户 / 一卡通等基础数据） ---- */
    async clearBiz() {
      db.inbound = []; db.outbound = []; db.settlements = [];
      db.positions.forEach((p) => { db.inventory[p.id] = 0; });
      db.logs = [];
      save();
      log('系统管理', '清空业务数据', '出入库单据、结算流水已清空，库存归零；货位 / 品种 / 价格 / 用户 / 一卡通等基础数据保留');
      return true;
    },

    /* 一键清空全部业务数据（账套归零）：单据 + 客户 + 货位 + 合同 + 库存 + 日志。
       仅保留品种、用户、系统设置（监控/电子秤/功能安装状态）。 */
    async clearAll() {
      db.inbound = []; db.outbound = []; db.settlements = [];
      db.customers = [];
      db.positions = [];
      db.inventory = {};
      db.prices = [];
      db.features.data = {};
      db.logs = [];
      // 这是用户显式清空：允许空账套上传覆盖云端（否则会被空账套保护拦下）
      if (window.cloudSync && window.cloudSync.allowEmptyPush) window.cloudSync.allowEmptyPush();
      save();
      log('系统管理', '清空全部数据', '出入库单据、客户、货位、合同、库存、日志已全部清空，账套归零');
      return true;
    },

    /* ---- 监控 ---- */
    async monitors() { return JSON.parse(JSON.stringify(db.monitors)); },
    async monitorSave(m) {
      const i = db.monitors.findIndex((x) => x.id === m.id);
      if (i >= 0) db.monitors[i] = { ...db.monitors[i], ...m };
      save(); log('监控设置', '保存配置', m.name);
      return m;
    },
    async monitorAction(id, action) {
      const m = db.monitors.find((x) => x.id === id);
      if (!m) throw new Error('设备不存在');
      if (action === 'connect') { if (m.connected) throw new Error('设备已连接'); m.connected = true; }
      if (action === 'disconnect') { m.connected = false; m.previewing = false; }
      if (action === 'preview') { if (!m.connected) throw new Error('请先连接设备'); m.previewing = true; }
      if (action === 'stop') { m.previewing = false; }
      save(); log('监控设置', '设备操作', `${m.name} ${action}`);
      return m;
    },

    /* ---- 品种标准 ---- */
    async varietySave(v) {
      const i = db.varieties.findIndex((x) => x.code === v.code);
      if (i >= 0) db.varieties[i] = { ...db.varieties[i], ...v };
      save(); log('期初维护', '修改品种标准', v.name);
      return v;
    },

    /* ---- 系统 ---- */
    async users() {
      return [
        { id: 'U1', name: '管理员', role: '系统管理员', dept: '信息中心', status: 'active', last: fmtTime(new Date()) },
        { id: 'U2', name: '过磅员', role: '司磅员', dept: '仓储科', status: 'active', last: fmtTime(new Date(Date.now() - 86400000)) },
        { id: 'U3', name: '孙质检', role: '质检员', dept: '检验科', status: 'active', last: fmtTime(new Date(Date.now() - 172800000)) },
        { id: 'U4', name: '结算员', role: '财务', dept: '财务科', status: 'frozen', last: fmtTime(new Date(Date.now() - 604800000)) }
      ];
    },
    async changePwd(oldPwd, newPwd) {
      if (!oldPwd || !newPwd) throw new Error('请输入原密码与新密码');
      if (newPwd.length < 6) throw new Error('新密码长度不能少于 6 位');
      log('系统管理', '修改密码', '密码修改成功');
      return true;
    },
    async backup() {
      return JSON.stringify(db, null, 2);
    },
    async restore(json) {
      const parsed = JSON.parse(json);
      if (!parsed || !Array.isArray(parsed.inbound) || !Array.isArray(parsed.outbound)) throw new Error('备份文件格式不正确');
      db = parsed; save();
      log('系统管理', '恢复备份', '从备份文件恢复数据');
      return true;
    },
    async reset() {
      // 恢复演示数据：只写本机、不上传云端（savedAt 保持远古 + 不调 save/markDirty），
      // 否则演示数据会把云端真实账套覆盖掉；刷新后云端数据会自动覆盖回来。
      db = seed();
      db.meta.savedAt = '2000-01-01T00:00:00.000Z';
      persist();
      log('系统管理', '重置数据', '已载入演示数据（仅本机演示，不会上传云端）');
      return true;
    },
    /* ---- 功能中心：安装状态与运行时数据 ---- */
    async features() {
      return { installed: [...db.features.installed], pinned: [...db.features.pinned], data: db.features.data };
    },
    async featureSave(state) {
      db.features.installed = state.installed || [];
      db.features.pinned = state.pinned || [];
      db.features.data = state.data || {};
      save();
      return true;
    },
    /* ---- 玉米行情：手动补录，随账套云端同步 ---- */
    async marketList() {
      return JSON.parse(JSON.stringify(db.marketManual || []));
    },
    async marketSave(rec) {
      db.marketManual = db.marketManual || [];
      if (rec.id) {
        const i = db.marketManual.findIndex((x) => x.id === rec.id);
        if (i < 0) throw new Error('记录不存在');
        db.marketManual[i] = { ...db.marketManual[i], ...rec, src: 'manual', updatedAt: new Date().toISOString() };
        save();
        log('玉米行情', '编辑', `${db.marketManual[i].date} ${db.marketManual[i].entity}`);
        return { ...db.marketManual[i] };
      }
      const row = {
        id: uid('M'),
        date: rec.date || dayOf(),
        dim: rec.dim,
        entity: (rec.entity || '').trim(),
        price: +rec.price,
        change: rec.change === '' || rec.change == null ? 0 : +rec.change,
        unit: rec.unit || '元/吨',
        note: rec.note || '',
        src: 'manual',
        updatedAt: new Date().toISOString()
      };
      if (!row.entity) throw new Error('请填写主体名称');
      if (!isFinite(row.price)) throw new Error('请填写价格/数值');
      db.marketManual.push(row);
      save();
      log('玉米行情', '新增', `${row.date} ${row.entity} ${row.price}${row.unit}`);
      return { ...row };
    },
    async marketDelete(id) {
      db.marketManual = db.marketManual || [];
      const i = db.marketManual.findIndex((x) => x.id === id);
      if (i < 0) return false;
      const r = db.marketManual[i];
      db.marketManual.splice(i, 1);
      save();
      log('玉米行情', '删除', `${r.date} ${r.entity}`);
      return true;
    }
  };

  /* ============================================================
   * Dashboard 汇总（KPI 卡片数据）
   * ============================================================ */
  function summary(scope) {
    // scope: 'today' | 'month'
    const now = new Date();
    const key = scope === 'today'
      ? fmtDate(now)
      : `${now.getFullYear()}-${pad(now.getMonth() + 1)}`;
    const inRange = (t) => scope === 'today' ? t.slice(0, 10) === key : t.slice(0, 7) === key;
    const settledIn = db.inbound.filter((r) => r.status === 'settled' && r.settle && inRange(r.settle.time));
    const settledOut = db.outbound.filter((r) => r.status === 'settled' && r.settle && inRange(r.settle.time));
    const pendingIn = { registered: 0, grossed: 0, tared: 0 };
    db.inbound.forEach((r) => { if (pendingIn[r.status] !== undefined) pendingIn[r.status]++; });
    const pendingOut = { registered: 0, grossed: 0, tared: 0 };
    db.outbound.forEach((r) => { if (pendingOut[r.status] !== undefined) pendingOut[r.status]++; });
    // 库存与待收货款为实时状态，不随今日/本月统计范围变化
    const totalStock = Math.round(db.positions.reduce((s, p) => s + (db.inventory[p.id] || 0), 0) * 1000) / 1000;
    const totalCap = db.positions.reduce((s, p) => s + p.capacity, 0);
    // 待收货款按剩余欠款统计（支持部分收款后仍有尾款的情形）
    const outLeft = db.settlements
      .filter((s) => s.type === 'outbound')
      .map((s) => ({ left: settleLeftOf(s) }))
      .filter((x) => x.left > 0.009);
    return {
      inWeight: Math.round(settledIn.reduce((s, r) => s + r.settle.settleWeight, 0) * 1000) / 1000,
      inCount: settledIn.length,
      inAmount: Math.round(settledIn.reduce((s, r) => s + r.settle.amount, 0) * 100) / 100,
      outWeight: Math.round(settledOut.reduce((s, r) => s + r.settle.netWeight, 0) * 1000) / 1000,
      outCount: settledOut.length,
      outAmount: Math.round(settledOut.reduce((s, r) => s + r.settle.amount, 0) * 100) / 100,
      pendingIn, pendingOut,
      pendingInTotal: pendingIn.registered + pendingIn.grossed + pendingIn.tared,
      pendingOutTotal: pendingOut.registered + pendingOut.grossed + pendingOut.tared,
      totalStock, totalCap,
      stockUsage: totalCap > 0 ? totalStock / totalCap : 0,
      unpaidOut: Math.round(outLeft.reduce((s, x) => s + x.left, 0) * 100) / 100,
      unpaidOutCount: outLeft.length,
      inventory: { ...db.inventory }
    };
  }

  /* ---- 对外暴露 ---- */
  window.store = {
    api, summary,
    STATUS, NEXT_STEP,
    snapshot, replaceDB,   // 云端同步用：读取全量快照 / 用云端快照覆盖本地
    calcInbound: (rec) => calcInbound(db, rec),
    calcOutbound: (rec) => calcOutbound(db, rec),
    dryWeight, impurityDeduction,
    varietyOf: (code) => varietyOf(db, code),
    varieties: () => db.varieties,
    positions: () => db.positions,
    fmtTime, fmtDate, today, pad
  };
})(window);
