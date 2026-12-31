/* ============================================================
 * smart-input.js — 一句话智能识别录入
 *  在收购登记 / 出库登记表单顶部提供一句话输入框，
 *  自动识别 车号、司机、电话、日期、吨数、单价、货位、发票、买家、运费 等字段
 * ============================================================ */
(function (window) {
  'use strict';

  const LABELS = {
    plate: '车牌号', truckNo: '车号', driver: '司机', phone: '电话', date: '日期',
    positionId: '货位', tons: '吨数', price: '单价(元/吨)', amount: '金额(元)',
    freightPerTon: '运费(元/吨)', freightPayer: '运费承担方', invoice: '发票',
    buyer: '买家', seller: '售粮人', remark: '备注'
  };

  const PLATE_RE = /[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼使领][A-HJ-NP-Z][A-HJ-NP-Z0-9]{4,6}/;
  const PHONE_RE = /1[3-9]\d{9}/;

  const p2 = (n) => String(n).padStart(2, '0');
  const num = (s) => { const v = parseFloat(s); return isFinite(v) ? v : null; };

  function shiftDate(iso, days) {
    const d = new Date(iso + 'T00:00:00');
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
  }

  function parseDate(t, today) {
    if (/今天|今日/.test(t)) return today;
    if (/昨天|昨日/.test(t)) return shiftDate(today, -1);
    if (/前天/.test(t)) return shiftDate(today, -2);
    const y = today.slice(0, 4);
    let m = t.match(/(\d{4})\s*[-/年.]\s*(\d{1,2})\s*[-/月.]\s*(\d{1,2})/);
    if (m) return `${m[1]}-${p2(m[2])}-${p2(m[3])}`;
    m = t.match(/(\d{1,2})\s*月\s*(\d{1,2})\s*日?/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return `${y}-${p2(m[1])}-${p2(m[2])}`;
    m = t.match(/(?:^|[^\d])(\d{1,2})[-/](\d{1,2})(?![\d])/);
    if (m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= 31) return `${y}-${p2(m[1])}-${p2(m[2])}`;
    return '';
  }

  function parseTons(t) {
    let m = t.match(/(\d+(?:\.\d+)?)\s*(?:吨|t\b|T\b)/);
    if (m) return num(m[1]);
    m = t.match(/(?:净重|重量|吨数|数量|重)\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    if (m) return num(m[1]);
    return null;
  }

  function parsePrice(t) {
    let m = t.match(/(?:单价|价格|收购价|销售价|出货价)\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    if (m) return num(m[1]);
    m = t.match(/(\d+(?:\.\d+)?)\s*元\s*\/\s*吨/);
    if (m) return num(m[1]);
    m = t.match(/(\d+(?:\.\d+)?)\s*\/\s*吨/);
    if (m) return num(m[1]);
    return null;
  }

  function parseAmount(t) {
    let m = t.match(/(?:金额|总价|合计|一共|共计|总共|货款)\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    if (m) return num(m[1]);
    m = t.match(/(\d+(?:\.\d+)?)\s*元(?!\s*\/?\s*吨)(?!\s*\/\s*吨)/);
    if (m) return num(m[1]);
    return null;
  }

  function parseFreightPerTon(t) {
    // 只认紧跟「运费/运价」的数字，避免把「2680元/吨 运费30」里的 2680 当成运费
    let m = t.match(/(?:运费|运价)\s*(?:每吨|元\/吨|\/吨)?\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    if (m) return num(m[1]);
    m = t.match(/(?:每吨运费|吨运费)\s*[:：]?\s*(\d+(?:\.\d+)?)/);
    if (m) return num(m[1]);
    m = t.match(/(\d+(?:\.\d+)?)\s*元\s*\/?\s*吨\s*的?\s*(?:运费|运价)/);
    if (m) return num(m[1]);
    return null;
  }

  // 兜底：句中只有一个「裸数字」且已有吨数时，视为单价（如「28吨 2400」）
  function parseBarePrice(t, tons) {
    if (!tons) return null;
    let s = t.replace(PHONE_RE, ' ').replace(PLATE_RE, ' ')
      .replace(/\d+(?:\.\d+)?\s*(?:吨|元\s*\/?\s*吨|元|t\b|T\b)/g, ' ')
      .replace(/(?:运费|运价)\s*(?:每吨|\/吨)?\s*[:：]?\s*\d+(?:\.\d+)?/g, ' ')
      .replace(/\d{4}\s*[-/年.]\s*\d{1,2}\s*[-/月.]\s*\d{1,2}/g, ' ')
      .replace(/\d{1,2}\s*月\s*\d{1,2}\s*日?/g, ' ')
      .replace(/今天|今日|昨天|昨日|前天/g, ' ');
    const cands = [...s.matchAll(/\d+(?:\.\d+)?/g)]
      .map((m) => num(m[0]))
      .filter((v) => v != null && v >= 300 && v <= 20000);
    return cands.length === 1 ? cands[0] : null;
  }

  function parseFreightPayer(t) {
    if (/我付|我方付|我方承担|卖家付|我方|代付/.test(t)) return 'self';
    if (/对方付|买家付|对方承担|自提|买家承担/.test(t)) return 'peer';
    return '';
  }

  function parseInvoice(t) {
    if (/不要发票|无发票|不需发票|不开发票|免票/.test(t)) return 'no';
    if (/已开票|已开出发票|票已开/.test(t)) return 'done';
    if (/要发票|需发票|开票|开发票|带票/.test(t)) return 'pending';
    return '';
  }

  function parsePosition(t, positions) {
    let best = null;
    positions.forEach((p) => {
      if (t.indexOf(p.name) !== -1 && (!best || p.name.length > best.name.length)) best = p;
    });
    if (best) return best.id;
    const m = t.match(/(?:货位|仓位|仓库|入仓|存入|存入货位|出仓|出货货位)\s*[:：]?\s*([^\s,，。;；]{1,12})/);
    if (m) {
      const kw = m[1].replace(/(仓|库|货位)$/, '');
      const f = positions.find((p) => p.name.indexOf(kw) !== -1 || kw.indexOf(p.name) !== -1);
      if (f) return f.id;
    }
    return '';
  }

  function parsePerson(t, kind) {
    const key = kind === 'inbound' ? '司机|驾驶员' : '司机|驾驶员';
    let m = t.match(new RegExp('(?:' + key + ')\\s*[:：]?\\s*([^\\s,，。;；\\d]{2,4})'));
    if (m) return m[1];
    m = t.match(/([\u4e00-\u9fa5]{2,3})师傅/);
    if (m) return m[1];
    return '';
  }

  const TIME_WORD_RE = /^(?:今天|今日|昨天|昨日|前天|明天|上午|下午|晚上|\d{1,2}月\d{1,2}日?|\d{4}[-/年.]\d{1,2}[-/月.]\d{1,2}|\d{1,2}[-/]\d{1,2})$/;
  function parseBuyer(t) {
    let m = t.match(/(?:买家|客户|卖给|售给|销往|发往|发给|送至)\s*[:：]?\s*([^\s,，。;；\d]{2,20})/);
    if (m) return m[1];
    // 无关键词时取第一个「像名称」的片段：排除时间词、车牌、纯数字、带单位的数量
    for (const seg of t.split(/[，,；;、\s]/)) {
      const s = seg.trim();
      if (!s || s.length < 2 || s.length > 20) continue;
      if (TIME_WORD_RE.test(s) || PLATE_RE.test(s)) continue;
      if (/^\d/.test(s) || /吨|元|付|发票|运费|运价|仓|库|货位|备注|说明|师傅|司机/.test(s)) continue;
      return s;
    }
    return '';
  }

  function parseSeller(t) {
    const m = t.match(/(?:售粮人|卖家|农户|供应商|来源)\s*[:：]?\s*([^\s,，。;；\d]{2,20})/);
    return m ? m[1] : '';
  }

  function parseRemark(t) {
    const m = t.match(/(?:备注|说明|注意|补充)\s*[:：]?\s*(.+)$/);
    return m ? m[1].trim() : '';
  }

  /* ---------- 表格型数据（从 Excel / 网页表格复制的纯数据行） ----------
   * 典型：吉DC0715  63650  15400  48.25  2140
   *       = 车牌 / 毛重kg / 皮重kg / 净重吨 / 单价元每吨
   * 也支持：吉DC0715  48.25  2140       （吨数 / 单价）
   *        吉DC0715  48.25  2140  103255（吨数 / 单价 / 金额）
   */
  function splitLines(t) {
    return String(t || '').split(/\r?\n+/).map((s) => s.trim()).filter(Boolean);
  }
  function rowLooksTabular(line) {
    const nums = line.match(/\d+(?:\.\d+)?/g) || [];
    if (nums.length < 2) return false;
    return /\t/.test(line) || /[，,]/.test(line) || /\s{2,}/.test(line) || !!line.match(PLATE_RE);
  }
  // 表格里的日期列：2026-12-31 / 2026/12/31 / 2026年12月31日
  const DATE_RE = /(?:20)?\d{2}[-/.年]\s*\d{1,2}[-/.月]\s*\d{1,2}\s*日?/;
  function normDate(s) {
    const m = String(s || '').match(/(\d{4})[-/.年]\s*(\d{1,2})[-/.月]\s*(\d{1,2})/);
    return m ? `${m[1]}-${p2(+m[2])}-${p2(+m[3])}` : '';
  }
  // 千分位：25,780 → 25780；50,271.00 → 50271.00；1,234,567.89 → 1234567.89
  const deThousands = (s) => s.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?/g, (m) => m.replace(/,/g, ''));

  /* 表格列格式：净重(kg) / 单价(元/kg) / 金额(元)
   * 例如 25780 1.95 50271 → 25.78 吨 × 1950 元/吨 = 50,271 元
   * 判定：kg 1000~120000，单价 0.5~5，且 kg × 单价 ≈ 表内金额（误差 ≤ 2 元或 0.2%）
   * 只有三数乘积可对上才命中，不会误伤原「吨/元每吨」表格（其单价 ≥300）。
   */
  function pickKgPrice(nums) {
    for (let i = 0; i < nums.length; i++) {
      const kg = nums[i];
      if (!(kg >= 1000 && kg <= 120000)) continue;
      for (let j = 0; j < nums.length; j++) {
        if (i === j) continue;
        const p = nums[j];
        if (!(p >= 0.5 && p <= 5)) continue;
        const prod = kg * p;
        const hit = nums.some((v, k) => k !== i && k !== j && Math.abs(v - prod) <= Math.max(2, prod * 0.002));
        if (!hit) continue;
        return {
          tons: Math.round(kg) / 1000,               // kg → 吨
          price: Math.round(p * 1000 * 100) / 100,    // 元/kg → 元/吨
          amount: Math.round(prod * 100) / 100,
          kg, pricePerKg: p
        };
      }
    }
    return null;
  }

  // 无金额列（或金额有扣杂/折扣对不上）时：同时出现「1000~120000 的公斤数」和「0.5~5 的元/公斤」
  // 只可能是 净重(kg) + 单价(元/kg)，绝不按兜底把 1.95 当吨数、25780 当单价
  function pickKgPriceLoose(nums) {
    for (let i = 0; i < nums.length; i++) {
      const kg = nums[i];
      if (!(kg >= 1000 && kg <= 120000)) continue;
      for (let j = 0; j < nums.length; j++) {
        if (i === j) continue;
        const p = nums[j];
        if (!(p >= 0.5 && p <= 5)) continue;
        return {
          tons: Math.round(kg) / 1000,
          price: Math.round(p * 1000 * 100) / 100,
          kg, pricePerKg: p
        };
      }
    }
    return null;
  }

  // 从一串数字里定出 吨数 / 单价（可带毛重、皮重、金额）
  function pickTonPrice(nums) {
    // 0) 「净重kg × 单价(元/kg) ≈ 金额」优先：有金额列可校验，最可靠
    const kgHit = pickKgPrice(nums);
    if (kgHit) return kgHit;
    // 0.5) 无金额列 / 金额有出入时，按「公斤数 + 元/公斤单价」识别，防止吨数与单价颠倒
    const kgLoose = pickKgPriceLoose(nums);
    if (kgLoose) return kgLoose;
    // 1) 毛重 - 皮重 = 净重×1000：如 63650 15400 48.25 2140
    if (nums.length >= 4) {
      for (let a = 0; a < nums.length; a++) {
        for (let b = 0; b < nums.length; b++) {
          if (a === b) continue;
          const diff = (nums[a] - nums[b]) / 1000;
          if (!(diff > 0.1 && diff < 300)) continue;
          const cIdx = nums.findIndex((v, i) => i !== a && i !== b && Math.abs(v - diff) <= Math.max(0.05, diff * 0.002));
          if (cIdx === -1) continue;
          const rest = nums.filter((v, i) => i !== a && i !== b && i !== cIdx);
          const price = rest.filter((v) => v >= 300 && v <= 20000).sort((x, y) => x - y)[0];
          if (price != null) return { tons: Math.round(diff * 1000) / 1000, price, gross: nums[a], tare: nums[b] };
        }
      }
    }
    // 2) 吨数 × 单价 ≈ 金额：如 48.25 2140 103255
    for (let i = 0; i < nums.length; i++) {
      for (let j = 0; j < nums.length; j++) {
        if (i === j) continue;
        const t = nums[i], p = nums[j];
        if (!(t > 0 && t < 300) || !(p >= 300 && p <= 20000)) continue;
        const prod = t * p;
        if (nums.some((v, k) => k !== i && k !== j && Math.abs(v - prod) <= Math.max(1, prod * 0.02))) {
          return { tons: t, price: p, amount: Math.round(prod * 100) / 100 };
        }
      }
    }
    // 3) 只有两个数：小的当吨数、大的当单价
    if (nums.length === 2) {
      const s = nums.slice().sort((x, y) => x - y);
      if (s[0] < 300 && s[1] >= 300) return { tons: s[0], price: s[1] };
      if (s[0] < 300) return { tons: s[0], price: null };
      return { tons: null, price: null };
    }
    // 4) 兜底：第一个 <300 的当吨数，最小的 ≥300 当单价
    const tons = nums.find((v) => v > 0 && v < 300) || null;
    const price = nums.filter((v) => v >= 300 && v <= 20000).sort((x, y) => x - y)[0] || null;
    return { tons, price };
  }
  // 从剔除车牌/手机号后的文本里找出「客户 / 供货方」名称：
  // 取首个数字之前、纯中文/字母组成的 2~20 字片段；若没有则取最像名字的片段兜底。
  // 用于表格型数据（如「辽HJ0953 大连元彦 56.55 2145」），不污染车牌/吨数/单价识别。
  function parseParty(stripped) {
    const isName = (w) => /^[\u4e00-\u9fa5A-Za-z·•]{2,20}$/.test(w);
    const toks = stripped.split(/[\s,，;；、]+/).filter(Boolean);
    const leading = [];
    let seenNum = false;
    for (const tk of toks) {
      const w = tk.replace(/[。.]/g, '').trim();
      if (!w) continue;
      if (/\d/.test(tk)) { seenNum = true; continue; }   // 首个数字之后的文本不再计入
      if (isName(w) && !seenNum) leading.push(w);
    }
    if (leading.length) return leading.join(' ').trim();
    let best = '';
    for (const tk of toks) {
      if (/\d/.test(tk)) continue;
      const w = tk.replace(/[。.]/g, '').trim();
      if (isName(w) && w.length > best.length) best = w;
    }
    return best;
  }
  function parseRow(line) {
    const plateM = line.match(PLATE_RE);
    const phoneM = line.match(PHONE_RE);
    const dateM = line.match(DATE_RE);
    // 先剔除车牌/手机号/日期，否则「吉DC0715」里的 0715、「2026-12-31」里的 2026/12/31
    // 都会混进业务数字，导致吨数/单价被猜错
    let stripped = line.replace(plateM ? plateM[0] : '\u0000', ' ')
      .replace(phoneM ? phoneM[0] : '\u0000', ' ')
      .replace(dateM ? dateM[0] : '\u0000', ' ');
    stripped = deThousands(stripped);   // 25,780 → 25780，50,271.00 → 50271.00
    const nums = (stripped.match(/\d+(?:\.\d+)?/g) || [])
      .map(num)
      .filter((v) => v != null);
    const picked = pickTonPrice(nums);
    return {
      plate: plateM ? plateM[0] : '',
      phone: phoneM ? phoneM[0] : '',
      date: normDate(dateM ? dateM[0] : ''),
      party: parseParty(stripped),
      gross: picked.gross || null, tare: picked.tare || null,
      kg: picked.kg || null, pricePerKg: picked.pricePerKg || null,
      tons: picked.tons != null ? picked.tons : null,
      price: picked.price != null ? picked.price : null,
      amount: picked.amount != null ? picked.amount : (picked.tons && picked.price ? Math.round(picked.tons * picked.price * 100) / 100 : null)
    };
  }
  function parseRows(text) {
    const out = [];
    splitLines(text).forEach((line) => {
      if (!rowLooksTabular(line)) return;
      const r = parseRow(line);
      if (r.plate || r.tons || r.price) out.push(r);
    });
    return out;
  }

  /* ---------- 带表头的表格：按列名定位，按表头单位换算（最可靠） ----------
   * 例：日期  车牌  净重（公斤）  买粮单价（元/公斤）  买粮金额
   *     2026-12-31  吉AK9071  25,780  1.95  50,271.00
   * → 25.78 吨 / 1950 元每吨 / 50,271.00 元
   */
  const rnd = (v, d) => Math.round(v * Math.pow(10, d)) / Math.pow(10, d);
  const cleanNum = (s) => {
    const m = String(s || '').match(/-?\d[\d,]*(?:\.\d+)?/);
    return m ? num(deThousands(m[0])) : null;
  };
  // 由表头决定分隔符，数据行沿用同一种，避免「25,780」里的千分位逗号被误当列分隔符
  function detectDelim(line) {
    if (line.indexOf('\t') !== -1) return '\t';
    if ((line.match(/[,，]/g) || []).length >= 2) return 'csv';
    return /\s{2,}/.test(line) ? /\s{2,}/ : /\s+/;
  }
  function splitCsv(line, expect) {
    const out = []; let cur = '', q = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (c === '"') { if (q && line[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if ((c === ',' || c === '，') && !q) { out.push(cur.trim()); cur = ''; }
      else cur += c;
    }
    out.push(cur.trim());
    // 未加引号的 CSV 且含千分位（25,780）：列数多于表头时，把「数字,三位数字」还原为千分位
    if (expect && out.length > expect) {
      const fixed = String(line).replace(/(\d)[,，](\d{3})(?!\d)/g, '$1\u0001$2');
      return fixed.split(/[,，]/).map((s) => s.replace(/\u0001/g, ',').trim());
    }
    return out;
  }
  function splitCells(line, delim, expect) {
    if (delim === 'csv') return splitCsv(line, expect);
    return String(line).split(delim).map((s) => s.trim());
  }
  function classifyHeader(h) {
    const s = String(h || '').replace(/\s+/g, '');
    if (/日期|时间/.test(s)) return 'date';
    if (/车牌|车号|牌照/.test(s)) return 'plate';
    if (/电话|手机/.test(s)) return 'phone';
    if (/毛重/.test(s)) return 'gross';
    if (/皮重/.test(s)) return 'tare';
    if (/净重|重量|吨数|数量|重/.test(s)) return 'weight';
    if (/单价|价格|收购价|销售价|出货价/.test(s)) return 'price';
    if (/金额|货款|总价|合计/.test(s)) return 'amount';
    if (/客户|买家|供货方|售粮人|卖家|姓名|单位/.test(s)) return 'party';
    return '';
  }
  function unitFactor(h) {
    const s = String(h || '');
    if (/公斤|千克|kg/i.test(s)) return 1000;   // 1 吨 = 1000 公斤
    if (/斤/.test(s)) return 2000;              // 1 吨 = 2000 斤
    return 1;                                    // 吨 / 元每吨
  }
  function parseHeaderTable(text) {
    const lines = splitLines(text);
    let hi = -1, hCells = null, cols = null;
    let delim = null;
    for (let i = 0; i < Math.min(lines.length, 5); i++) {
      const d = detectDelim(lines[i]);
      const cells = splitCells(lines[i], d);
      const map = cells.map(classifyHeader);
      if (map.filter(Boolean).length >= 3 && (map.indexOf('weight') !== -1 || map.indexOf('price') !== -1)) {
        hi = i; hCells = cells; cols = map; delim = d; break;
      }
    }
    if (hi === -1) return null;
    const idx = (role) => cols.indexOf(role);
    const wF = idx('weight') >= 0 ? unitFactor(hCells[idx('weight')]) : 1;
    const pF = idx('price') >= 0 ? unitFactor(hCells[idx('price')]) : 1;
    const out = [];
    for (let i = hi + 1; i < lines.length; i++) {
      const line = lines[i];
      if (/合计|总计|小计/.test(line)) continue;
      const cells = splitCells(line, delim, hCells.length);
      if (cells.length < 2) continue;
      const get = (role) => { const k = idx(role); return k >= 0 && cells[k] ? cells[k].trim() : ''; };
      const plate = get('plate') || (line.match(PLATE_RE) || [''])[0];
      const date = normDate(get('date'));
      const phone = get('phone') || (line.match(PHONE_RE) || [''])[0];
      const w = cleanNum(get('weight'));
      const p = cleanNum(get('price'));
      const a = cleanNum(get('amount'));
      const g = cleanNum(get('gross'));
      const t = cleanNum(get('tare'));
      let tons = w != null ? rnd(w / wF, 3) : null;
      if (tons == null && g != null && t != null) tons = rnd((g - t) / wF, 3);
      const price = p != null ? rnd(p * pF, 2) : null;
      if (!plate && tons == null && price == null) continue;
      out.push({
        plate, phone, date, party: get('party'),
        gross: g, tare: t,
        kg: wF === 1000 ? w : null, pricePerKg: pF === 1000 ? p : null,
        tons, price,
        amount: a != null ? a : (tons != null && price != null ? rnd(tons * price, 2) : null)
      });
    }
    return out;
  }

  /* 主解析：text -> { fields, hit, miss } */
  function parse(text, kind, opts) {
    opts = opts || {};
    const positions = opts.positions || [];
    const today = opts.today || (window.store && window.store.today && window.store.today())
      || new Date().toISOString().slice(0, 10);
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    const f = {};

    const plateM = t.match(PLATE_RE);
    if (plateM) f.plate = plateM[0];
    const phoneM = t.match(PHONE_RE);
    if (phoneM) f.phone = phoneM[0];
    const driver = parsePerson(t, kind);
    if (driver) f.driver = driver;
    const d = parseDate(t, today);
    if (d) f.date = d;

    const tons = parseTons(t);
    if (tons != null) f.tons = tons;
    let price = parsePrice(t);
    const amount = parseAmount(t);
    if (price == null && amount != null && tons) price = Math.round(amount / tons);
    if (price == null) price = parseBarePrice(t, tons);      // 裸数字兜底（如「28吨 2400」）
    if (price != null) f.price = price;
    if (amount != null && price != null) f.amount = Math.round(tons * price * 100) / 100;

    const posId = parsePosition(t, positions);
    if (posId) f.positionId = posId;
    const inv = parseInvoice(t);
    if (inv) f.invoice = inv;
    const rem = parseRemark(t);
    if (rem) f.remark = rem;

    if (kind === 'outbound') {
      const buyer = parseBuyer(t);
      if (buyer) f.buyer = buyer;
      const ft = parseFreightPerTon(t);
      if (ft != null) f.freightPerTon = ft;
      const fp = parseFreightPayer(t);
      if (fp) f.freightPayer = fp;
    } else {
      const seller = parseSeller(t);
      if (seller) f.seller = seller;
    }

    const hit = Object.keys(f).map((k) => ({ key: k, label: LABELS[k] || k, value: f[k] }));
    return { fields: f, hit };
  }

  /* ---------- 表单挂载：在 modal body 顶部插入一句话录入区 ---------- */
  function demoText(kind, opts) {
    const posName = (opts && opts.positions && opts.positions[0] && opts.positions[0].name) || '1号仓';
    return kind === 'outbound'
      ? `XX饲料厂 京A66666 35吨 2680元/吨 运费30 我付 要发票 ${posName}`
      : `鲁A12345 大连元彦 32.5吨 2560元/吨 ${posName} 要发票`;
  }

  function style() {
    if (document.getElementById('si-style')) return;
    const s = document.createElement('style');
    s.id = 'si-style';
    s.textContent = `.si-box{margin-bottom:14px;padding:12px 14px;border:1px dashed var(--primary);border-radius:10px;background:var(--primary-light,#eef4ff)}`
      + `.si-box .si-title{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:13.5px;font-weight:700;color:var(--primary);margin-bottom:8px}`
      + `.si-box textarea{width:100%;padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:13.5px;resize:vertical;background:#fff;line-height:1.6}`
      + `.si-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}`
      + `.si-res{margin-top:8px;font-size:12.5px;color:var(--text-2);line-height:1.8}`
      + `.si-res .si-chip{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;margin:0 6px 4px 0;border-radius:9px;background:#fff;border:1px solid var(--border);font-size:12px}`
      + `.si-res .si-chip b{color:var(--text-1);font-weight:700}`
      + `.si-res .si-warn{color:var(--orange,#d97706)}`
      + `.si-tip{font-size:12px;color:var(--text-3);margin-top:4px}`
      + `.si-batch{margin-top:6px;border:1px solid var(--border);border-radius:8px;background:#fff;padding:8px 10px}`
      + `.si-batch-head{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;font-size:12.5px;color:var(--text-2);margin-bottom:6px}`
      + `.si-batch-head b{color:var(--text);font-weight:700}`
      + `.si-batch-acts{display:flex;gap:8px}`
      + `table.si-tbl{width:100%;border-collapse:collapse;font-size:12.5px}`
      + `table.si-tbl th{text-align:left;font-size:11.5px;font-weight:600;color:var(--text-3);padding:4px 8px;border-bottom:1px solid var(--border)}`
      + `table.si-tbl td{padding:5px 8px;border-bottom:1px solid var(--border-2);color:var(--text)}`
      + `table.si-tbl .num{text-align:right;font-variant-numeric:tabular-nums}`
      + `.si-mono{font-family:ui-monospace,Menlo,Consolas,monospace}`;
    document.head.appendChild(s);
  }

  function attach(bodyEl, kind, opts) {
    if (!bodyEl) return;
    opts = opts || {};
    style();
    const box = document.createElement('div');
    box.className = 'si-box';
    box.innerHTML = `
      <div class="si-title"><span>⚡ 一句话智能录入</span><span style="font-weight:400;font-size:11.5px;color:var(--text-3)">一句话 或 直接从 Excel 复制的整行数据都能识别</span></div>
      <textarea rows="2" placeholder="一句话：${demoText(kind, opts)}&#10;或表格行：辽HJ0953  大连元彦  56.55  2145（可一次粘多行，自动识别客户/供货方）"></textarea>
      <div class="si-acts">
        <button class="btn btn-sm btn-primary" data-a="run">识别并填入</button>
        <button class="btn btn-sm btn-ghost" data-a="demo">填入示例</button>
        <button class="btn btn-sm btn-ghost" data-a="clr">清空</button>
      </div>
      <div class="si-res"></div>
      <div class="si-tip">支持三类表格列：①「车牌 客户 净重 单价」（吨/元每吨，如 辽HJ0953 大连元彦 56.55 2145）②「车牌 毛重 皮重 净重 单价」（毛重−皮重自动校验）③<b>「日期 车牌 净重（公斤） 买粮单价（元/公斤） 买粮金额」</b>（带表头按列名识别，带千分位逗号也支持，按表单单位填入并核对金额）；<b>一次粘贴多行可「批量保存」成多条单据</b>，每行日期/客户/供货方自动识别，其余公共信息取下方表单当前值；Ctrl + Enter 快速识别。</div>`;
    bodyEl.insertBefore(box, bodyEl.firstChild);

    const ta = box.querySelector('textarea');
    const res = box.querySelector('.si-res');
    let rows = [], cur = 0;
    // 表单录入单位：kg（公斤 / 元每公斤）或 ton（吨 / 元每吨）；内部记录始终是吨 / 元每吨
    const unitMode = () => (typeof opts.unitMode === 'function' ? opts.unitMode() : opts.unitMode)
      || (kind === 'outbound' ? 'ton' : 'kg');
    const lab = (key) => unitMode() === 'kg' && key === 'tons' ? '净重(公斤)'
      : unitMode() === 'kg' && key === 'price' ? '买粮单价(元/公斤)' : (LABELS[key] || key);
    const dispWeight = (r) => unitMode() === 'kg'
      ? (r.kg != null ? r.kg : (r.tons != null ? rnd(r.tons * 1000, 0) : null)) : r.tons;
    const dispPrice = (r) => unitMode() === 'kg'
      ? (r.pricePerKg != null ? r.pricePerKg : (r.price != null ? rnd(r.price / 1000, 3) : null)) : r.price;

    function setField(name, val) {
      const el = bodyEl.querySelector(`[name="${name}"]`);
      if (!el) return false;
      el.value = val;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }

    // 表格型：把第 i 行填入表单
    function applyRow(i) {
      const r = rows[i];
      if (!r) return;
      cur = i;
      const applied = [];
      const put = (name, key, val) => {
        if (val === '' || val == null) return;
        if (setField(name, val)) applied.push({ key, label: lab(key), value: val });
      };
      put(kind === 'outbound' ? 'truckNo' : 'plate', 'plate', r.plate);
      put('phone', 'phone', r.phone);
      put('date', 'date', r.date);
      const partyKey = kind === 'outbound' ? 'buyer' : 'seller';
      put(partyKey, partyKey, r.party);   // 客户/供货方：出库=买家，入库=售粮人
      put('tons', 'tons', dispWeight(r));
      put('price', 'price', dispPrice(r));
      const fmt = (v) => Number(v).toLocaleString('zh-CN', { maximumFractionDigits: 2 });
      if (unitMode() === 'kg') {
        // 表单已按公斤/元每公斤显示，与 Excel 数值一致；仅在回显里补金额便于核对
        if (r.amount != null) applied.push({ key: 'amount', label: '买粮金额(元)', value: fmt(r.amount) });
      } else if (r.kg != null && r.pricePerKg != null) {
        // 吨模式下同时给出原表公斤单价，方便核对
        const it = applied.find((a) => a.key === 'tons');
        const ip = applied.find((a) => a.key === 'price');
        if (it) it.value = `${fmt(r.kg)} 公斤 → ${r.tons} 吨`;
        if (ip) ip.value = `${r.pricePerKg} 元/公斤 → ${r.price} 元/吨`;
        if (r.amount != null) applied.push({ key: 'amount', label: LABELS.amount, value: fmt(r.amount) });
      }
      // 毛重 / 皮重补记到备注（备注为空时才写，避免覆盖已有内容）
      if (r.gross && r.tare) {
        const rm = bodyEl.querySelector('[name="remark"]');
        if (rm && !String(rm.value || '').trim()) {
          rm.value = `毛重 ${r.gross}kg，皮重 ${r.tare}kg`;
          applied.push({ key: 'remark', label: LABELS.remark, value: rm.value });
        }
      }
      const list = rows.length > 1
        ? `<div>共识别 <b>${rows.length}</b> 条明细，点击任一条填入下方表单：</div><div>`
        + rows.map((x, k) => `<span class="si-chip" data-row="${k}" style="cursor:pointer${k === cur ? ';border-color:var(--primary);box-shadow:0 0 0 2px rgba(37,99,235,.15)' : ''}">${k + 1}. ${x.plate || '无车牌'} · ${dispWeight(x) != null ? dispWeight(x) + (unitMode() === 'kg' ? '公斤' : '吨') : '重量—'} · ${dispPrice(x) != null ? dispPrice(x) + (unitMode() === 'kg' ? '元/公斤' : '元/吨') : '单价—'}</span>`).join('')
        + `</div>`
        : '';
      const chips = applied.map((a) => `<span class="si-chip">${a.label}：<b>${a.value}</b></span>`).join('');
      const miss = [];
      if (!r.plate) miss.push('车牌');
      if (r.tons == null) miss.push('吨数');
      if (r.price == null) miss.push('单价');
      res.innerHTML = list
        + `<div>第 ${cur + 1} 条已填入：${chips}</div>`
        + (rows.length > 1 ? `<div style="margin-top:2px"><button class="btn btn-sm btn-ghost" data-a="prev">← 上一条</button> <button class="btn btn-sm btn-ghost" data-a="next">下一条 →</button></div>` : '')
        + (miss.length ? `<div class="si-warn">第 ${cur + 1} 条未识别到：${miss.join('、')}，请在下方补充。</div>` : '');
      res.querySelectorAll('[data-row]').forEach((el) => { el.onclick = () => applyRow(+el.dataset.row); });
      const pv = res.querySelector('[data-a="prev"]'); if (pv) pv.onclick = () => applyRow((cur - 1 + rows.length) % rows.length);
      const nx = res.querySelector('[data-a="next"]'); if (nx) nx.onclick = () => applyRow((cur + 1) % rows.length);
    }

    /* ---------- 批量：把多行一次性提交成多条单据 ---------- */
    // 表单当前值作为「公共信息」；每行只覆盖车牌/吨数/单价/毛重皮重
    function baseFields() {
      const base = {};
      bodyEl.querySelectorAll('input[name],select[name],textarea[name]').forEach((el) => {
        if (!el.name) return;
        if (['tons', 'price', 'amountShow', 'amount'].indexOf(el.name) !== -1) return; // 每行不同
        if (el.name === (kind === 'outbound' ? 'truckNo' : 'plate')) return;           // 每行不同
        base[el.name] = el.value;
      });
      return base;
    }
    function buildRecords(list) {
      const base = baseFields();
      const plateKey = kind === 'outbound' ? 'truckNo' : 'plate';
      const partyKey = kind === 'outbound' ? 'buyer' : 'seller';
      return list.map((r) => {
        const o = Object.assign({}, base);
        o[plateKey] = r.plate || '';
        if (r.phone) o.phone = r.phone;
        if (r.date) o.date = r.date;                 // 表格自带日期列时逐行覆盖
        o[partyKey] = r.party || base[partyKey] || '';   // 每行各自的客户/供货方
        o.tons = r.tons;
        o.price = r.price;
        if (r.gross && r.tare) {
          const wtxt = `毛重 ${r.gross}kg，皮重 ${r.tare}kg`;
          o.remark = String(base.remark || '').trim() ? `${base.remark}；${wtxt}` : wtxt;
        }
        if (kind === 'outbound' && o.freightPerTon != null && o.freightPerTon !== '') {
          o.freight = Math.round((r.tons || 0) * (+o.freightPerTon || 0) * 100) / 100;
        }
        return o;
      });
    }
    function batchPreview(list) {
      const recs = buildRecords(list);
      const isKg = unitMode() === 'kg';
      const sumT = recs.reduce((s, r) => s + (+r.tons || 0), 0);
      const sumW = isKg ? Math.round(sumT * 1000) : sumT;
      const sumA = recs.reduce((s, r) => s + Math.round((+r.tons || 0) * (+r.price || 0) * 100) / 100, 0);
      const fmtT = (v) => (Math.round(v * 1000) / 1000).toLocaleString('zh-CN');
      const fmtM = (v) => Math.round(v).toLocaleString('zh-CN');
      const wOf = (r) => isKg ? Math.round((+r.tons || 0) * 1000) : r.tons;
      const pOf = (r) => isKg ? Math.round((+r.price || 0) / 1000 * 1000) / 1000 : r.price;
      const partyKey = kind === 'outbound' ? 'buyer' : 'seller';
      const partyLabel = kind === 'outbound' ? '买家' : '供货方/售粮人';
      const rowsHTML = recs.map((r, i) => `<tr>
        <td>${i + 1}</td>
        <td class="si-mono">${r[kind === 'outbound' ? 'truckNo' : 'plate'] || '<span class="si-warn">缺车牌</span>'}</td>
        <td>${r[partyKey] || '<span class="si-warn">—</span>'}</td>
        <td class="num">${r.tons != null ? fmtT(wOf(r)) : '<span class="si-warn">—</span>'}</td>
        <td class="num">${r.price != null ? pOf(r) : '<span class="si-warn">—</span>'}</td>
        <td class="num">${r.tons != null && r.price != null ? fmtM(r.tons * r.price) : '—'}</td>
        <td class="num"><button class="btn-link danger" data-del="${i}">移除</button></td>
      </tr>`).join('');
      res.innerHTML = `<div class="si-batch">
        <div class="si-batch-head">
          <span>共识别 <b>${recs.length}</b> 条，合计 <b>${fmtT(sumW)}</b> ${isKg ? '公斤' : '吨'} / <b>¥${fmtM(sumA)}</b></span>
          <span class="si-batch-acts">
            <button class="btn btn-sm btn-primary" data-a="save">${recs.length > 1 ? `批量保存 ${recs.length} 条` : '保存此条'}</button>
            <button class="btn btn-sm btn-ghost" data-a="cancel">取消</button>
          </span>
        </div>
        <table class="si-tbl"><thead><tr><th>#</th><th>${kind === 'outbound' ? '车号' : '车牌'}</th><th>${partyLabel}</th><th class="num">${isKg ? '净重(公斤)' : '吨数'}</th><th class="num">${isKg ? '买粮单价(元/公斤)' : '单价(元/吨)'}</th><th class="num">${isKg ? '买粮金额(元)' : '金额(元)'}</th><th></th></tr></thead><tbody>${rowsHTML}</tbody></table>
        <div class="si-tip">${isKg ? '<b>数值与 Excel 表格一致（公斤 / 元每公斤），保存时系统自动折算成吨入库；</b>' : (list.some((r) => r.kg) ? '<b>已按表头把「净重(公斤) / 单价(元/公斤)」换算为「吨 / 元每吨」，并与买粮金额核对一致；</b>' : '')}公共信息（货位/发票/司机等）取下方表单当前值，表格带日期列时按行日期；每行的客户/供货方已自动识别，点「移除」可剔除某行。</div>
      </div>`;
      res.querySelectorAll('[data-del]').forEach((b) => {
        b.onclick = () => { rows.splice(+b.dataset.del, 1); if (!rows.length) { res.innerHTML = ''; return; } batchPreview(rows); };
      });
      res.querySelector('[data-a="cancel"]').onclick = () => { res.innerHTML = ''; rows = []; };
      res.querySelector('[data-a="save"]').onclick = async () => {
        if (!opts.onBatchSave) { toastSafe('当前表单不支持批量保存，请逐条填入', 'warn'); return; }
        const btn = res.querySelector('[data-a="save"]');
        btn.disabled = true; btn.textContent = '保存中…';
        try { await opts.onBatchSave(buildRecords(rows)); }
        catch (e) { btn.disabled = false; btn.textContent = `批量保存 ${rows.length} 条`; }
      };
    }
    function toastSafe(msg, type) { if (window.ui && window.ui.toast) window.ui.toast(msg, type || 'ok'); }

    function run() {
      const text = ta.value.trim();
      if (!text) { res.innerHTML = '<span class="si-warn">请先输入或粘贴一句话</span>'; return; }
      // ① 带表头的表格：按列名定位 + 按表头单位换算，单行/多行都走表格路径
      const hdr = parseHeaderTable(text);
      if (hdr && !hdr.length) {
        res.innerHTML = '<span class="si-warn">只识别到表头，请再粘贴表格的数据行。</span>';
        return;
      }
      if (hdr) {
        rows = hdr;
        if (rows.length > 1) {
          batchPreview(rows);
          const one = document.createElement('div');
          one.style.cssText = 'margin-top:6px';
          one.innerHTML = `<button class="btn btn-sm btn-ghost" data-a="one">改为逐条填入（可单条微调）</button>`;
          res.appendChild(one);
          one.querySelector('[data-a="one"]').onclick = () => applyRow(0);
        } else {
          applyRow(0);
        }
        return;
      }
      // ② 无表头的表格行：多行时进入「批量保存」模式
      const rws = parseRows(text).filter((r) => r.tons != null || r.price != null || r.plate);
      if (rws.length > 1) {
        rows = rws;
        batchPreview(rows);
        const one = document.createElement('div');
        one.style.cssText = 'margin-top:6px';
        one.innerHTML = `<button class="btn btn-sm btn-ghost" data-a="one">改为逐条填入（可单条微调）</button>`;
        res.appendChild(one);
        one.querySelector('[data-a="one"]').onclick = () => applyRow(0);
        return;
      }
      // ③ 自然语言一句话；若只有一行表格数据，用它补全自然语言没认出的吨数/单价
      rows = [];
      const r = parse(text, kind, opts);
      if (rws.length === 1) {
        const row = rws[0];
        if (r.fields.tons == null && row.tons != null) r.fields.tons = row.tons;
        if (r.fields.price == null && row.price != null) r.fields.price = row.price;
        if (!r.fields.plate && row.plate) r.fields.plate = row.plate;
        if (!r.fields.phone && row.phone) r.fields.phone = row.phone;
        const pk = kind === 'outbound' ? 'buyer' : 'seller';
        if (!r.fields[pk] && row.party) r.fields[pk] = row.party;
        if (row.gross && row.tare && !r.fields.remark) r.fields.remark = `毛重 ${row.gross}kg，皮重 ${row.tare}kg`;
      }
      // 车号字段：入库为 plate，出库为 truckNo
      const applied = [];
      Object.keys(r.fields).forEach((k) => {
        const target = k === 'plate' && kind === 'outbound' ? 'truckNo' : k;
        let v = r.fields[k];
        if (v === '' || v == null) return;
        if (k === 'amount') return;             // 金额由表单自动算
        // 自然语言识别出的吨/元每吨，按表单当前录入单位换算后填入
        if (unitMode() === 'kg' && k === 'tons') v = Math.round(v * 1000);
        if (unitMode() === 'kg' && k === 'price') v = Math.round(v / 1000 * 1000) / 1000;
        if (setField(target, v)) applied.push({ key: k, label: lab(k), value: v });
      });
      // 运费承担方/发票是 select，value 已直接设置
      if (!applied.length) {
        res.innerHTML = '<span class="si-warn">没识别出可填的字段，请手动填写或换种说法（如「32.5吨 2560元/吨」）</span>';
        return;
      }
      const chips = applied.map((a) => {
        let shown = a.value;
        if (a.key === 'positionId') {
          const p = (opts.positions || []).find((x) => x.id === a.value);
          shown = p ? p.name : a.value;
        }
        if (a.key === 'invoice') shown = { no: '不要发票', pending: '要发票·未开票', done: '要发票·已开票' }[a.value] || a.value;
        if (a.key === 'freightPayer') shown = a.value === 'self' ? '我付（计入应收）' : '对方付';
        return `<span class="si-chip">${a.label}：<b>${shown}</b></span>`;
      }).join('');
      const need = kind === 'outbound' ? ['buyer', 'tons', 'price'] : ['plate', 'tons', 'price'];
      const missing = need.filter((n) => !applied.some((a) => a.key === n));
      res.innerHTML = `<div>已识别 ${applied.length} 项：${chips}</div>`
        + (missing.length ? `<div class="si-warn">未识别到：${missing.map((n) => LABELS[n]).join('、')}，请在下方补充。</div>` : '');
    }

    box.querySelector('[data-a="run"]').onclick = run;
    box.querySelector('[data-a="demo"]').onclick = () => { ta.value = demoText(kind, opts); ta.focus(); };
    box.querySelector('[data-a="clr"]').onclick = () => { ta.value = ''; res.innerHTML = ''; };
    ta.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); run(); } });
    return box;
  }

  window.smartInput = { parse, parseRows, parseRow, parseHeaderTable, attach, demoText, LABELS };
})(window);
