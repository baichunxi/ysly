/* ============================================================
 * pages-trade.js — 收购入库 / 出库管理 / 仓储货位 / 价格维护
 * ============================================================ */
(function (window) {
  'use strict';
  const { api, STATUS, NEXT_STEP } = window.store;
  const S = window.store.STATUS;
  const { icon, toast, modal, confirmDialog, fmt, formData, exportCSV } = window.ui;

  /* 发票状态（收购 / 销售通用）：no 不开票 / pending 要发票·未开票 / done 要发票·已开票（兼容旧 'yes'） */
  const invoiceState = (v) => (v === 'pending' || v === 'done') ? v : (v === 'yes' ? 'pending' : 'no');
  const invoiceBadge = (v) => {
    const iv = invoiceState(v);
    return iv === 'pending' ? '<span class="badge b-amber">未开票</span>'
      : iv === 'done' ? '<span class="badge b-green">已开票</span>'
      : '<span class="badge b-gray">不要</span>';
  };

  /* ---- 一键开票（收购 / 销售通用）：多选后把「要发票·未开票」单据批量标记为已开票 ---- */
  function selectPendingInvoice(list, selected, onDone) {
    const pend = list.filter((r) => r.settle && invoiceState(r.settle.invoice) === 'pending');
    if (!pend.length) return toast('当前没有「要发票·未开票」的单据', 'warn');
    pend.forEach((r) => selected.add(r.id));
    toast(`已选中 ${pend.length} 张待开票单据，点「一键开票」确认`, 'ok');
    onDone && onDone();
  }
  async function batchInvoice(kind, ids, list, onDone) {
    const pend = ids.filter((id) => {
      const r = list.find((x) => x.id === id);
      return r && r.settle && invoiceState(r.settle.invoice) === 'pending';
    });
    if (!pend.length) return toast('所选单据中没有待开票记录（仅「要发票·未开票」可开票）', 'warn');
    const nos = pend.map((id) => (list.find((x) => x.id === id) || {}).ticketNo).filter(Boolean);
    confirmDialog('一键开票', `确定把所选 <b>${pend.length}</b> 张待开票单据标记为「已开票」吗？<br><span style="font-size:12px;color:var(--text-3)">${nos.slice(0, 10).join('、')}${nos.length > 10 ? ` 等 ${nos.length} 张` : ''}</span>`, async () => {
      try {
        const res = kind === 'inbound'
          ? await api.inboundInvoiceMany(pend)
          : await api.outboundInvoiceMany(pend);
        toast(`已开票 ${res.count} 张${res.amount ? `，金额合计 ${fmt.money(res.amount)} 元` : ''}`, 'ok');
        onDone && onDone();
      } catch (e) { toast('开票失败：' + e.message, 'err'); }
    }, '确认开票');
  }

  /* ============================================================
   * 通用：一键移库（收购 / 出库通用）—— 多选后把所选单据批量改到同一目标库点
   * ============================================================ */
  async function batchRepos(kind, ids, list, onDone) {
    const recs = ids.map((id) => list.find((x) => x.id === id)).filter(Boolean);
    if (!recs.length) return toast('请先勾选要移库的单据', 'warn');
    const positions = (await api.positions()).filter((p) => !p.closed);
    if (positions.length < 2) return toast('当前可用库点不足 2 个，无法移库', 'warn');
    const inv = await api.inventory();
    const m = modal({
      title: '一键移库', icon: 'swap',
      body: `<div style="font-size:13px;color:var(--text-2);line-height:1.7;margin-bottom:12px">
          将把所选 <b>${recs.length}</b> 张${kind === 'inbound' ? '入库' : '出库'}单据统一改到目标库点；已结算单据的吨数会随之在库点间转移，利润与货位财务自动归属新库点。
        </div>
        <div class="form-grid">
          <div class="form-item"><label>改到库点<span class="req">*</span></label>
            <select name="newPos">${positions.map((p) => `<option value="${p.id}">${p.name}（库存 ${fmt.num(inv[p.id] || 0, 1)} 吨）</option>`).join('')}</select></div>
          <div class="form-item"><label>原因（可选）</label><input name="reason" placeholder="如：登记时选错库点"></div>
        </div>
        <div style="font-size:12px;color:var(--text-3);margin-top:4px">出库单若改到库存不足的库点会被拦截并跳过，不影响其余单据。</div>`,
      foot: (() => { const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:10px'; f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-green" data-a="s">确认移库</button>`; return f; })()
    });
    m.foot.querySelector('[data-a="c"]').onclick = () => m.close();
    m.foot.querySelector('[data-a="s"]').onclick = async () => {
      const newPos = m.body.querySelector('[name="newPos"]').value;
      const reason = (m.body.querySelector('[name="reason"]').value || '').trim();
      if (!newPos) return toast('请选择目标库点', 'warn');
      const targets = recs.filter((r) => r.positionId !== newPos);   // 已在该库点的无需移动
      if (!targets.length) { m.close(); return toast('所选单据已都在该库点', 'warn'); }
      m.close();
      let ok = 0, fail = 0; const fails = [];
      for (const r of targets) {
        try { await api.repositionRecord(r.id, newPos, reason || '批量一键移库'); ok++; }
        catch (e) { fail++; fails.push(`${r.ticketNo}（${e.message}）`); }
      }
      const newName = ((await api.positions()).find((p) => p.id === newPos) || {}).name || '';
      if (fail === 0) toast(`已移库 ${ok} 张单据到「${newName}」`, 'ok');
      else toast(`已移库 ${ok} 张，跳过 ${fail} 张：${fails.slice(0, 5).join('、')}${fails.length > 5 ? ' 等' : ''}`, ok ? 'warn' : 'err');
      onDone && onDone();
    };
  }

  /* ============================================================
   * 通用：批量改单价（收购 / 出库通用）—— 仅作用于已结算单据
   * ============================================================ */
  async function batchSetPrice(kind, ids, list, onDone) {
    const recs = ids.map((id) => list.find((x) => x.id === id)).filter(Boolean);
    if (!recs.length) return toast('请先勾选要改价的单据', 'warn');
    const settled = recs.filter((r) => r.settle);
    const skipped = recs.length - settled.length;
    if (!settled.length) return toast('所选单据均未结算，暂无单价可改（未结算单请在结算时填写单价）', 'warn');
    const m = modal({
      title: '批量改单价', icon: 'price',
      body: `<div style="font-size:13px;color:var(--text-2);line-height:1.7;margin-bottom:12px">
          将对 <b>${settled.length}</b> 张已结算${kind === 'inbound' ? '入库' : '出库'}单统一调整单价${skipped ? `；另有 <b>${skipped}</b> 张未结算单据会被跳过` : ''}。
          改价只改单价与金额，<b>吨数与库存不变</b>；已付金额超过新应收的部分会自动封顶。
        </div>
        <div class="form-grid">
          <div class="form-item"><label>调整方式</label>
            <select name="mode">
              <option value="set">统一设为目标单价</option>
              <option value="delta">在原单价基础上增减（元/吨）</option>
            </select></div>
          <div class="form-item"><label id="pLabel">目标单价(元/吨)<span class="req">*</span></label>
            <input name="val" type="number" step="0.01" placeholder="如 2185"></div>
        </div>
        <div style="font-size:12px;color:var(--text-3);margin-top:4px" id="pHint">示例：设 2185，则所有选中单据单价都变为 2185 元/吨。</div>`,
      foot: (() => { const f = document.createElement('div'); f.style.cssText = 'display:flex;gap:10px'; f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-amber" data-a="s">确认改价</button>`; return f; })()
    });
    const sel = m.body.querySelector('[name="mode"]');
    const lab = m.body.querySelector('#pLabel');
    const hint = m.body.querySelector('#pHint');
    sel.onchange = () => {
      const delta = sel.value === 'delta';
      lab.innerHTML = delta ? '增减金额(元/吨)<span class="req">*</span>' : '目标单价(元/吨)<span class="req">*</span>';
      hint.textContent = delta ? '示例：填 −20 表示每单单价下调 20 元/吨，填 15 表示上调 15 元/吨。' : '示例：设 2185，则所有选中单据单价都变为 2185 元/吨。';
    };
    m.foot.querySelector('[data-a="c"]').onclick = () => m.close();
    m.foot.querySelector('[data-a="s"]').onclick = async () => {
      const input = m.body.querySelector('[name="val"]');
      const raw = (input.value || '').trim();
      const val = +raw;
      if (!raw || !isFinite(val)) return toast('请填写调整数值', 'warn');
      const mode = sel.value;
      m.close();
      let ok = 0, fail = 0; const fails = [];
      for (const r of settled) {
        const target = mode === 'set' ? val : Math.round(((+r.settle.price || 0) + val) * 100) / 100;
        try { await api.setRecordPrice(kind, r.id, target); ok++; }
        catch (e) { fail++; fails.push(`${r.ticketNo}（${e.message}）`); }
      }
      toast(fail === 0 ? `已调整 ${ok} 张单据单价` : `已调整 ${ok} 张，失败 ${fail} 张：${fails.slice(0, 3).join('、')}${fails.length > 3 ? ' 等' : ''}`, fail ? (ok ? 'warn' : 'err') : 'ok');
      onDone && onDone();
    };
  }

  /* ============================================================
   * 通用：批量删除（收购 / 出库通用）—— 已结算自动回滚库存与结算记录
   * ============================================================ */
  function batchDeleteRecords(kind, ids, list, onDone) {
    const recs = ids.map((id) => list.find((x) => x.id === id)).filter(Boolean);
    if (!recs.length) return toast('请先勾选要删除的单据', 'warn');
    const settledCnt = recs.filter((r) => r.settle).length;
    const tonsOf = (r) => (r.settle ? (r.settle.settleWeight || r.settle.netWeight || 0) : 0);
    const lines = recs.slice(0, 12).map((r) => `${r.ticketNo}${r.settle ? `（${fmt.num(tonsOf(r), 3)} 吨）` : '（未结算）'}`).join('<br>');
    confirmDialog('批量删除单据',
      `确定删除所选 <b>${recs.length}</b> 张${kind === 'inbound' ? '入库' : '出库'}单据吗？<br>` +
      (settledCnt ? `其中已结算 <b>${settledCnt}</b> 张，将回滚库存并删除对应结算记录。<br>` : '') +
      `<br><span style="font-size:12px;color:var(--text-3)">${lines}${recs.length > 12 ? '<br>…' : ''}</span><br>` +
      `<span style="color:var(--red)">操作不可恢复，请确认。</span>`,
      async () => {
        let ok = 0, fail = 0; const fails = [];
        for (const r of recs) {
          try {
            if (kind === 'inbound') await api.inboundDelete(r.id);
            else await api.outboundDelete(r.id);
            ok++;
          } catch (e) { fail++; fails.push(`${r.ticketNo}（${e.message}）`); }
        }
        toast(fail === 0 ? `已删除 ${ok} 张单据` : `已删除 ${ok} 张，失败 ${fail} 张：${fails.slice(0, 3).join('、')}${fails.length > 3 ? ' 等' : ''}`, fail ? (ok ? 'warn' : 'err') : 'ok');
        onDone && onDone();
      }, '确认删除');
  }

  /* ============================================================
   * 通用：下一步流转模态框
   * ============================================================ */
  function advanceModal(type, rec, onDone) {
    const step = NEXT_STEP[type].find((s) => s.from === rec.status);
    if (!step) return toast('该记录已完结', 'warn');
    const bridges = [{ id: 'CB-01', name: '一号电子秤' }, { id: 'CB-02', name: '二号电子秤' }];
    let bodyHtml = '', title = `${rec.ticketNo} · ${step.action}`;

    if (type === 'inbound') {
      if (step.to === 'grossed' || step.to === 'tared') {
        bodyHtml = `<div class="form-grid">
          <div class="form-item"><label>${step.to === 'grossed' ? '毛重(吨)' : '皮重(吨)'}<span class="req">*</span></label><input name="weight" type="number" step="0.01" min="0" placeholder="如 ${step.to === 'grossed' ? '38.50' : '15.20'}"></div>
          <div class="form-item"><label>电子秤</label><select name="bridge">${bridges.map((b) => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div>
        </div>
        <div style="margin-top:12px;font-size:12.5px;color:var(--text-2)">提示：${step.to === 'grossed' ? '车辆上磅稳定后读取数值。' : '空车下磅稳定后读取数值。'}实际现场可通过电子称串口自动采集，此处为手工录入通道。</div>`;
      } else {
        const calc = window.store.calcInbound(rec);
        bodyHtml = `
        <div class="calc-result" style="margin-bottom:16px">
          <div class="calc-line"><span>净重（毛重 − 皮重）</span><span class="cl-v">${fmt.ton(calc.net)}</span></div>
          <div class="calc-line total"><span>结算重量</span><span class="cl-v">${fmt.ton(calc.settleWeight)}</span></div>
        </div>
        <div class="form-grid">
          <div class="form-item"><label>结算单价(元/吨)<span class="req">*</span></label><input name="price" type="number" min="0" value="${calc.price}"></div>
          <div class="form-item"><label>结算金额(元)</label><input name="amountShow" value="${fmt.num(calc.settleWeight * calc.price)}" readonly></div>
          <div class="form-item"><label>扣款卡号</label><input name="cardNo" placeholder="如 6228 4801 01 1001"></div>
          <div class="form-item"><label>入库货位</label><select name="positionId">${window.store.positions().filter((p) => !p.closed || (rec && p.id === rec.positionId)).map((p) => `<option value="${p.id}" ${p.id === rec.positionId ? 'selected' : ''}>${p.name}</option>`).join('')}</select></div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-3)">按净重结算，结算后库存自动入账，并生成结算记录（默认未支付状态）。</div>`;
      }
    } else {
      if (step.to === 'grossed' || step.to === 'tared') {
        bodyHtml = `<div class="form-grid">
          <div class="form-item"><label>${step.to === 'grossed' ? '毛重(吨)' : '皮重(吨)'}<span class="req">*</span></label><input name="weight" type="number" step="0.01" min="0" placeholder="如 ${step.to === 'grossed' ? '42.30' : '15.50'}"></div>
          <div class="form-item"><label>电子秤</label><select name="bridge">${bridges.map((b) => `<option value="${b.id}">${b.name}</option>`).join('')}</select></div>
        </div>`;
      } else {
        const calc = window.store.calcOutbound(rec);
        const freight = +rec.freight || 0;
        const self = rec.freightPayer === 'self';
        const goods = calc.net * calc.price;
        const amount = Math.round((goods + (self ? freight : 0)) * 100) / 100;
        bodyHtml = `
        <div class="calc-result" style="margin-bottom:16px">
          <div class="calc-line"><span>净重（毛重 − 皮重）</span><span class="cl-v">${fmt.ton(calc.net)}</span></div>
          <div class="calc-line"><span>货款（净重 × 单价）</span><span class="cl-v" id="outGoods">${fmt.money(goods)}</span></div>
          <div class="calc-line" id="outFreightLine" style="${self ? '' : 'display:none'}"><span>我付运费</span><span class="cl-v" style="color:var(--green)">+ ${fmt.money(freight)}</span></div>
          <div class="calc-line total"><span>应收金额</span><span class="cl-v" id="outAmountPreview">${fmt.money(amount)}</span></div>
        </div>
        <div class="form-grid">
          <div class="form-item"><label>销售单价(元/吨)<span class="req">*</span></label><input name="price" type="number" min="0" step="1" value="${calc.price}"></div>
          <div class="form-item"><label>运费(元)</label><input name="freight" type="number" min="0" step="1" value="${freight}"></div>
          <div class="form-item"><label>运费承担方</label>
            <select name="freightPayer">
              <option value="peer" ${self ? '' : 'selected'}>对方付</option>
              <option value="self" ${self ? 'selected' : ''}>我付（计入应收，买家连运费一起付）</option>
            </select></div>
          <div class="form-item"><label>收款卡号</label><input name="cardNo" placeholder="选填"></div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-3)">结算后自动扣减货位库存，并生成结算记录（默认未支付状态）。</div>`;
      }
    }

    const m = modal({
      title, icon: type === 'inbound' ? 'in' : 'out',
      body: bodyHtml,
      foot: (() => {
        const f = document.createElement('div');
        f.innerHTML = `<button class="btn btn-danger" data-a="r">作废</button>
          <div style="flex:1"></div>
          <button class="btn btn-ghost" data-a="c">取消</button>
          <button class="btn btn-primary" data-a="s">确认${step.action}</button>`;
        f.style.cssText = 'display:flex;gap:10px;width:100%';
        f.querySelector('[data-a="c"]').onclick = () => m.close();
        f.querySelector('[data-a="r"]').onclick = () => {
          m.close();
          confirmDialog('作废单据', `确定作废 ${rec.ticketNo} 吗？作废后该单不再参与后续作业。`, async () => {
            if (type === 'inbound') await api.inboundReject(rec.id, '人工作废'); else await api.outboundReject(rec.id, '人工作废');
            toast('已作废'); onDone && onDone();
          }, '确认作废');
        };
        f.querySelector('[data-a="s"]').onclick = async () => {
          const d = formData(m.body);
          try {
            if (step.to === 'grossed' || step.to === 'tared') {
              if (d.weight === '' || +d.weight <= 0) return toast('请输入有效的重量', 'warn');
            }
            if (step.to === 'settled' && (!d.price || +d.price <= 0)) return toast('请输入有效的单价', 'warn');
            if (type === 'inbound') await api.inboundAdvance(rec.id, d); else await api.outboundAdvance(rec.id, d);
            m.close();
            toast(step.to === 'settled' ? '结算完成，库存已入账' : `${step.action}完成`);
            onDone && onDone();
          } catch (e) { toast('操作失败：' + e.message, 'err'); }
        };
        return f;
      })()
    });

    // 单价 / 运费 / 承担方联动金额预览
    const priceInput = m.body.querySelector('[name="price"]');
    if (priceInput) {
      const refresh = () => {
        const price = +priceInput.value || 0;
        if (type === 'inbound') {
          const calc = window.store.calcInbound(rec);
          const am = m.body.querySelector('[name="amountShow"]');
          if (am) am.value = fmt.num(calc.settleWeight * price);
        } else {
          const net = window.store.calcOutbound(rec).net;
          const freight = +m.body.querySelector('[name="freight"]').value || 0;
          const self = m.body.querySelector('[name="freightPayer"]').value === 'self';
          const goods = net * price;
          m.body.querySelector('#outGoods').textContent = fmt.money(goods);
          m.body.querySelector('#outFreightLine').style.display = self ? '' : 'none';
          m.body.querySelector('#outFreightLine').querySelector('.cl-v').textContent = '+ ' + fmt.money(freight);
          m.body.querySelector('#outAmountPreview').textContent = fmt.money(Math.round((goods + (self ? freight : 0)) * 100) / 100);
        }
      };
      priceInput.addEventListener('input', refresh);
      m.body.querySelector('[name="freight"]').addEventListener('input', refresh);
      m.body.querySelector('[name="freightPayer"]').onchange = refresh;
    }
    return m;
  }

  /* ============================================================
   * 收购入库
   * ============================================================ */
  async function pageInbound(root) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('in', 18)}</span>收购入库</div>
            <div class="page-desc">登记 → 毛检 → 皮检 → 结算，按净重结算；每笔收购落到具体货位，行内登记付款 / 标记开票；检索用「数据筛选」</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" id="btnNew">${icon('plus', 14)} 收购登记</button>
          </div>
        </div>
        <div class="card">
          <div class="panel-head"><div class="panel-title">入库单据 <span class="tag" id="cntTag"></span></div>
            <div style="display:flex;gap:8px"><button class="btn btn-sm btn-ghost" id="btnSelInv">选待开票</button><button class="btn btn-sm btn-ghost" id="btnExport">${icon('download', 13)} 导出</button></div></div>
          <div class="bulk-bar" id="bulkBar" style="display:none">
            <span class="bulk-info">已选 <b id="selCount">0</b> 单</span>
            <span class="bulk-info">待平账应付合计 <b id="selLeft">0.00</b> 元</span>
            <span class="bulk-info" id="selInvWrap">待开票 <b id="selInv">0</b> 单</span>
            <div style="flex:1"></div>
            <button class="btn btn-sm btn-primary" id="btnBatch">多选平账</button>
            <button class="btn btn-sm btn-amber" id="btnBatchInv">一键开票</button>
            <button class="btn btn-sm btn-green" id="btnBatchRepos">一键移库</button>
            <button class="btn btn-sm btn-amber" id="btnBatchPrice">批量改价</button>
            <button class="btn btn-sm btn-danger" id="btnBatchDel">批量删除</button>
            <button class="btn btn-sm btn-ghost" id="btnClearSel">取消选择</button>
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th class="col-check"><input type="checkbox" id="cbAll" title="全选"></th><th>单号</th><th>车牌</th><th>品种</th><th>收购货位</th><th class="num">净重(吨)</th><th class="num">采购单价(元/吨)</th><th class="num">金额</th><th>应付</th><th>发票</th><th>状态</th><th class="num">登记时间</th><th style="min-width:200px">操作</th></tr></thead>
            <tbody id="inBody"></tbody>
          </table></div>
        </div>
      </div>`;

    let paying = null;    // 行内登记付款的单据 id（不弹窗）
    let invoicing = null; // 行内确认开票的单据 id（不弹窗）
    let selected = new Set(); // 多选平账的选中单据 id
    const leftMap = {};   // 每单欠款额度（用于平账汇总）
    const invMap = {};    // 每单发票状态（pending 可开票，用于一键开票汇总）
    const KIND = 'inbound';

    async function render() {
      const list = await api.inboundList({});
      // 清理已不存在的选中项
      selected = new Set([...selected].filter((id) => list.some((r) => r.id === id)));
      const posMap = {};
      window.store.positions().forEach((p) => { posMap[p.id] = p; });
      // 每笔收购的付款进度（按结算记录 refId 关联；兼容无 paid 字段的历史数据）
      const stl = await api.settlements();
      const payOf = {};
      stl.forEach((s) => { if (s.type === 'inbound') payOf[s.refId] = s; });
      const paidOfSt = (s) => (s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0));
      document.getElementById('cntTag').textContent = `共 ${list.length} 单`;
      document.getElementById('inBody').innerHTML = list.map((r) => {
        const step = NEXT_STEP.inbound.find((s) => s.from === r.status);
        const net = r.settle ? fmt.num(r.settle.netWeight, 3) : (r.gross && r.tare ? fmt.num(r.gross.weight - r.tare.weight, 3) : '-');
        const posName = (posMap[r.positionId] || {}).name || '-';
        // 金额 / 应付进度 / 发票：已结算单据显示，未结算显示占位
        const amtVal = r.settle ? r.settle.amount : null;
        const st = payOf[r.id];
        const sPaid = st ? paidOfSt(st) : 0;
        const left = amtVal != null ? Math.round((amtVal - sPaid) * 100) / 100 : 0;
        leftMap[r.id] = left;
        const amtCell = amtVal != null ? fmt.money(amtVal) : '-';
        const payCell = r.settle
          ? (left > 0.009
            ? `<span class="badge b-red">应付 ${fmt.money(left)}</span>${sPaid > 0 ? `<div style="font-size:11px;color:var(--text-3);font-weight:400">已付 ${fmt.money(sPaid)}</div>` : ''}`
            : `<span class="badge b-green">已付清</span><div style="font-size:11px;color:var(--text-3);font-weight:400">已付 ${fmt.money(sPaid)}</div>`)
          : '<span style="color:var(--text-3)">-</span>';
        const invCell = r.settle ? invoiceBadge(r.settle.invoice) : '<span style="color:var(--text-3)">-</span>';
        invMap[r.id] = r.settle ? invoiceState(r.settle.invoice) : 'no';
        return `<tr>
          <td class="col-check"><input type="checkbox" class="cbRow" data-id="${r.id}" ${selected.has(r.id) ? 'checked' : ''}></td>
          <td><b>${r.ticketNo}</b></td><td>${r.plate}</td><td>${window.store.varietyOf(r.variety).name}</td>
          <td>${posName}</td>
          <td class="num">${net}</td>
          <td class="num" style="font-weight:600;color:${r.settle ? 'var(--amber)' : 'var(--text-3)'}">${r.settle ? fmt.int(r.settle.price) : '-'}</td>
          <td class="num" style="font-weight:700">${amtCell}</td>
          <td>${payCell}</td>
          <td>${invCell}</td>
          <td><span class="badge ${S.inbound[r.status].badge}">${S.inbound[r.status].label}</span></td>
          <td class="num">${r.createTime}</td>
          <td><div class="ops">${step ? `<button class="btn btn-sm btn-primary" data-go="${r.id}">${step.action}</button>` : '<span style="color:var(--text-3)">—</span>'}
            ${r.status === 'registered' || (r.settle && !r.gross) ? `<button class="btn-link" data-edit="${r.id}">编辑</button>` : ''}
            ${r.settle && left > 0.009 ? `<button class="btn-link" data-pay="${r.id}">付款</button>` : ''}
            ${r.settle && invoiceState(r.settle.invoice) === 'pending' ? `<button class="btn-link" data-inv="${r.id}">开票</button>` : ''}
            <button class="btn-link" data-detail="${r.id}">详情</button>
            <button class="btn-link danger" data-del="${r.id}">删除</button></div></td>
        </tr>${paying === r.id ? `<tr><td colspan="13" style="background:var(--primary-light)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600">登记付款</span>
            <input class="inline-input" name="payAmt" type="number" step="1" min="0" placeholder="金额（元）">
            <button class="btn-link" data-id="${r.id}" data-a="payok">确认</button>
            <button class="btn-link" data-id="${r.id}" data-a="payall">结清剩余 ${fmt.money(left)}</button>
            <button class="btn-link" data-id="${r.id}" data-a="payx">取消</button>
            <span style="font-size:12px;color:var(--text-3)">应付 ${fmt.money(amtVal || 0)} · 已付 ${fmt.money(sPaid)} · 尚欠 ${fmt.money(left)}</span>
          </div></td></tr>` : ''}${invoicing === r.id ? `<tr><td colspan="13" style="background:var(--primary-light)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600">发票开具</span>
            <span style="font-size:12px;color:var(--text-3)">确认本单已开具发票？确认后本单标记为「已开票」</span>
            <button class="btn-link" data-id="${r.id}" data-a="invok">确认已开票</button>
            <button class="btn-link" data-id="${r.id}" data-a="invx">取消</button>
          </div></td></tr>` : ''}`;
      }).join('') || '<tr><td colspan="13" class="empty">暂无单据，点击右上角「收购登记」开始</td></tr>';

      if (paying) { const inp = document.querySelector('#inBody input[name="payAmt"]'); if (inp) inp.focus(); }

      // 多选平账 / 一键开票：复选框、全选、批量操作条
      function refreshBulk() {
        const total = [...selected].reduce((a, id) => a + (leftMap[id] || 0), 0);
        const cnt = [...selected].filter((id) => (leftMap[id] || 0) > 0.009).length;
        const invCnt = [...selected].filter((id) => invMap[id] === 'pending').length;
        const bulk = document.getElementById('bulkBar');
        if (bulk) {
          document.getElementById('selCount').textContent = selected.size;
          document.getElementById('selLeft').textContent = fmt.money(total);
          const si = document.getElementById('selInv');
          if (si) si.textContent = invCnt;
          const siw = document.getElementById('selInvWrap');
          if (siw) siw.style.color = invCnt > 0 ? 'var(--amber)' : 'var(--text-3)';
          const bi = document.getElementById('btnBatchInv');
          if (bi) bi.disabled = invCnt === 0;
          bulk.style.display = selected.size > 0 ? 'flex' : 'none';
        }
        const cbAll = document.getElementById('cbAll');
        if (cbAll) cbAll.checked = list.length > 0 && list.every((r) => selected.has(r.id));
        return { total, cnt, invCnt };
      }
      const cbAllEl = root.querySelector('#cbAll');
      if (cbAllEl) cbAllEl.onchange = () => {
        if (cbAllEl.checked) list.forEach((r) => selected.add(r.id));
        else list.forEach((r) => selected.delete(r.id));
        render();
      };
      root.querySelectorAll('.cbRow').forEach((c) => c.onchange = () => {
        if (c.checked) selected.add(c.dataset.id); else selected.delete(c.dataset.id);
        refreshBulk();
      });
      const btnBatch = root.querySelector('#btnBatch');
      if (btnBatch) btnBatch.onclick = async () => {
        const ids = [...selected];
        const { total, cnt } = refreshBulk();
        if (cnt === 0) return toast('所选单据均无待平账欠款', 'warn');
        confirmDialog('多选平账', `确定对所选 <b>${ids.length}</b> 单中 <b>${cnt}</b> 张有欠款的单据执行平账吗？<br>将一次性结清应付欠款合计 <b>${fmt.money(total)}</b> 元（已付清单据自动跳过）。`, async () => {
          let done = 0, sum = 0;
          for (const id of ids) {
            try { const res = await api.inboundPay(id, 'all'); done++; sum += res.amount; }
            catch (e) { /* 已付清或无结算记录，跳过 */ }
          }
          selected = new Set(); render();
          toast(`已平账 ${done} 单，结清应付欠款 ${fmt.money(sum)} 元`, 'ok');
        }, '确认平账');
      };
      const btnClear = root.querySelector('#btnClearSel');
      if (btnClear) btnClear.onclick = () => { selected = new Set(); render(); };
      // 一键开票：把选中单据里「要发票·未开票」的一次性标记已开票
      const btnSelInv = root.querySelector('#btnSelInv');
      if (btnSelInv) btnSelInv.onclick = () => selectPendingInvoice(list, selected, render);
      const btnBatchInv = root.querySelector('#btnBatchInv');
      if (btnBatchInv) btnBatchInv.onclick = () => batchInvoice(KIND, [...selected], list, () => { selected = new Set(); render(); });
      const btnBatchRepos = root.querySelector('#btnBatchRepos');
      if (btnBatchRepos) btnBatchRepos.onclick = () => batchRepos(KIND, [...selected], list, () => { selected = new Set(); render(); }).catch((e) => toast('移库失败：' + e.message, 'err'));
      const btnBatchPrice = root.querySelector('#btnBatchPrice');
      if (btnBatchPrice) btnBatchPrice.onclick = () => batchSetPrice(KIND, [...selected], list, () => { selected = new Set(); render(); }).catch((e) => toast('改价失败：' + e.message, 'err'));
      const btnBatchDel = root.querySelector('#btnBatchDel');
      if (btnBatchDel) btnBatchDel.onclick = () => batchDeleteRecords(KIND, [...selected], list, () => { selected = new Set(); render(); });
      refreshBulk();

      root.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => { paying = b.dataset.pay; render(); });
      root.querySelectorAll('[data-a="payx"]').forEach((b) => b.onclick = () => { paying = null; render(); });
      root.querySelectorAll('[data-inv]').forEach((b) => b.onclick = () => { invoicing = b.dataset.inv; render(); });
      root.querySelectorAll('[data-a="invx"]').forEach((b) => b.onclick = () => { invoicing = null; render(); });
      root.querySelectorAll('[data-a="invok"]').forEach((b) => b.onclick = async () => {
        try {
          await api.inboundInvoice(b.dataset.id);
          invoicing = null; render();
          toast('已标记为已开票', 'ok');
        } catch (e) { toast('操作失败：' + e.message, 'err'); }
      });
      root.querySelectorAll('[data-a="payok"], [data-a="payall"]').forEach((b) => b.onclick = async () => {
        const id = b.dataset.id;
        const all = b.dataset.a === 'payall';
        let amt = 'all';
        if (!all) {
          const inp = document.querySelector('#inBody input[name="payAmt"]');
          amt = Math.round((+(inp && inp.value) || 0) * 100) / 100;
          if (amt <= 0) return toast('请填写付款金额', 'warn');
        }
        try {
          const res = await api.inboundPay(id, amt);
          paying = null; render();
          toast(res.unpaid > 0.009
            ? `已登记付款 ${fmt.money(res.amount)} 元，尚欠 ${fmt.money(res.unpaid)}`
            : `付款 ${fmt.money(res.amount)} 元已登记，货款已付清`, 'ok');
        } catch (e) { toast('登记失败：' + e.message, 'err'); }
      });

      root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => {
        const rec = list.find((x) => x.id === b.dataset.go);
        advanceModal('inbound', rec, render);
      });
      root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
        const rec = list.find((x) => x.id === b.dataset.edit);
        window.inboundCreateModal(render, null, rec);
      });
      root.querySelectorAll('[data-detail]').forEach((b) => b.onclick = () => {
        const r = list.find((x) => x.id === b.dataset.detail);
        const calc = r.settle ? null : window.store.calcInbound(r);
        modal({
          title: `单据详情 · ${r.ticketNo}`, icon: 'file', wide: true,
          body: `<div class="form-grid cols-3" style="font-size:13px">
            <div class="form-item readonly"><label>车牌号</label><input value="${r.plate}" readonly></div>
            <div class="form-item readonly"><label>司机</label><input value="${r.driver || '-'}" readonly></div>
            <div class="form-item readonly"><label>品种</label><input value="${window.store.varietyOf(r.variety).name}" readonly></div>
            <div class="form-item readonly"><label>收购货位</label><input value="${(window.store.positions().find((p) => p.id === r.positionId) || {}).name || '-'}" readonly></div>
            <div class="form-item readonly"><label>状态</label><input value="${S.inbound[r.status].label}" readonly></div>
            <div class="form-item readonly"><label>登记时间</label><input value="${r.createTime}" readonly></div>
          </div>
          ${r.settle ? `<div class="calc-result" style="margin-top:14px">
            <div class="calc-line"><span>结算吨数</span><span class="cl-v">${fmt.ton(r.settle.netWeight)}</span></div>
            <div class="calc-line"><span>结算单价</span><span class="cl-v">${fmt.int(r.settle.price)} 元/吨</span></div>
            <div class="calc-line total"><span>结算金额</span><span class="cl-v">${fmt.money(r.settle.amount)}</span></div>
            ${(() => {
              const paid = r.settle.paid != null ? (+r.settle.paid || 0) : (r.settle.payStatus === 'paid' ? r.settle.amount : 0);
              const left = Math.round((r.settle.amount - paid) * 100) / 100;
              const iv = invoiceState(r.settle.invoice);
              return `<div class="calc-line"><span>已付金额</span><span class="cl-v" style="color:var(--green)">${fmt.money(paid)}</span></div>
                <div class="calc-line"><span>发票</span><span class="cl-v">${iv === 'pending' ? '要发票 · 未开票' : iv === 'done' ? '要发票 · 已开票' : '不要发票'}</span></div>
                <div class="calc-line total"><span>支付状态</span><span class="cl-v" style="color:${left > 0.009 ? 'var(--red)' : 'var(--green)'}">${left > 0.009 ? `应付 ${fmt.money(left)}` : '已付清'}</span></div>`;
            })()}
          </div>` : (calc && calc.net > 0 ? `<div style="margin-top:14px;font-size:12.5px;color:var(--text-2)">试算：净重 ${fmt.ton(calc.net)} 吨（待称重结算）</div>` : '')}
          ${r.remark ? `<div style="margin-top:10px;font-size:12.5px;color:var(--orange)">备注：${r.remark}</div>` : ''}`,
          foot: (() => {
            const f = document.createElement('div');
            f.innerHTML = `<button class="btn btn-ghost" data-a="c">关闭</button>`;
            f.querySelector('[data-a="c"]').onclick = () => m.close();
            return f;
          })()
        });
      });
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
        const r = list.find((x) => x.id === b.dataset.del);
        const settled = !!r.settle;
        confirmDialog('删除单据', settled
          ? `确定删除已结算单据 <b>${r.ticketNo}</b> 吗？<br>将回滚库存 ${fmt.num(r.settle.settleWeight, 3)} 吨，并同步删除对应结算记录。<br><span style="color:var(--orange)">若该货位已有出库扣减，需先删除出库单，否则会被拦截。</span>操作不可恢复。`
          : `确定删除单据 <b>${r.ticketNo}</b>（${S.inbound[r.status].label}）吗？操作不可恢复。`, async () => {
          try { await api.inboundDelete(r.id); toast('单据已删除'); render(); }
          catch (e) { toast('删除失败：' + e.message, 'err'); }
        }, '确认删除');
      });
    }

    root.querySelector('#btnNew').onclick = () => window.inboundCreateModal(render);
    root.querySelector('#btnExport').onclick = async () => {
      const list = await api.inboundList({});
      window.ui.exportCSV(`入库单据_${window.store.today()}.csv`, [
        ['单号', '车牌', '品种', '收购货位', '吨数(吨)', '金额(元)', '已付(元)', '支付状态', '发票', '状态', '登记时间'],
        ...list.map((r) => {
          const paid = r.settle ? (r.settle.paid != null ? (+r.settle.paid || 0) : (r.settle.payStatus === 'paid' ? r.settle.amount : 0)) : 0;
          const left = r.settle ? Math.round((r.settle.amount - paid) * 100) / 100 : 0;
          return [r.ticketNo, r.plate, window.store.varietyOf(r.variety).name,
            (window.store.positions().find((p) => p.id === r.positionId) || {}).name || '',
            r.settle ? r.settle.netWeight : (r.gross && r.tare ? Math.round((r.gross.weight - r.tare.weight) * 1000) / 1000 : ''),
            r.settle ? r.settle.amount : '',
            r.settle ? (r.settle.paid || 0) : '',
            !r.settle ? '' : (left > 0.009 ? `应付 ${fmt.money(left)}` : '已付清'),
            !r.settle ? '' : (invoiceState(r.settle.invoice) === 'pending' ? '未开票' : invoiceState(r.settle.invoice) === 'done' ? '已开票' : '不要'),
            S.inbound[r.status].label, r.createTime];
        })
      ]);
      toast('导出成功', 'ok');
    };
    render();
  }

  /* ============================================================
   * 出库管理
   * ============================================================ */
  async function pageOutbound(root) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('out', 18)}</span>出库管理</div>
            <div class="page-desc">登记即结算：填写实际出库重量与单价，自动算金额并扣减库存；运费按吨计，可选我付 / 对方付；发票三态、行内收款，状态列显示已清账 / 欠款</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" id="btnNew">${icon('plus', 14)} 出库登记</button>
          </div>
        </div>
        <div class="card">
          <div class="panel-head"><div class="panel-title">出库单据 <span class="tag" id="cntTag"></span></div>
            <div style="display:flex;gap:8px"><button class="btn btn-sm btn-ghost" id="btnSelInv">选待开票</button></div></div>
          <div class="bulk-bar" id="bulkBar" style="display:none">
            <span class="bulk-info">已选 <b id="selCount">0</b> 单</span>
            <span class="bulk-info">待平账应收合计 <b id="selLeft">0.00</b> 元</span>
            <span class="bulk-info" id="selInvWrap">待开票 <b id="selInv">0</b> 单</span>
            <div style="flex:1"></div>
            <button class="btn btn-sm btn-primary" id="btnBatch">多选平账</button>
            <button class="btn btn-sm btn-amber" id="btnBatchInv">一键开票</button>
            <button class="btn btn-sm btn-green" id="btnBatchRepos">一键移库</button>
            <button class="btn btn-sm btn-amber" id="btnBatchPrice">批量改价</button>
            <button class="btn btn-sm btn-danger" id="btnBatchDel">批量删除</button>
            <button class="btn btn-sm btn-ghost" id="btnClearSel">取消选择</button>
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th class="col-check"><input type="checkbox" id="cbAll" title="全选"></th><th>单号</th><th>买家</th><th>车号</th><th>货位</th><th class="num">实际出库(吨)</th><th class="num">单价</th><th class="num">应收金额</th><th class="num">利润(元)</th><th>发票</th><th>状态</th><th class="num">出库时间</th><th style="min-width:150px">操作</th></tr></thead>
            <tbody id="outBody"></tbody>
          </table></div>
        </div>
      </div>`;

    let paying = null;   // 行内登记收款的单据 id（不弹窗）
    let invoicing = null; // 行内确认开票的单据 id（不弹窗）
    let selected = new Set(); // 多选平账的选中单据 id
    const leftMap = {};   // 每单欠款额度（用于平账汇总）
    const invMap = {};    // 每单发票状态（pending 可开票，用于一键开票汇总）
    const KIND = 'outbound';

    async function render() {
      const list = await api.outboundList({});
      // 清理已不存在的选中项
      selected = new Set([...selected].filter((id) => list.some((r) => r.id === id)));
      const fin = await api.positionFinance();
      const pmap = await (api.profitByOutbound ? api.profitByOutbound() : {});
      const stl = await api.settlements();
      // 每笔出库单的收款状态（按结算记录 refId 关联；兼容无 paid 字段的历史数据）
      const payOf = {};
      stl.forEach((s) => { if (s.type === 'outbound') payOf[s.refId] = s; });
      const paidOfSt = (s) => (s.paid != null ? (+s.paid || 0) : (s.payStatus === 'paid' ? s.amount : 0));
      document.getElementById('cntTag').textContent = `共 ${list.length} 单`;
      document.getElementById('outBody').innerHTML = list.map((r) => {
        const step = NEXT_STEP.outbound.find((s) => s.from === r.status);
        const pos = window.store.positions().find((p) => p.id === r.positionId);
        // 实际出库重量：已结算取结算净重；历史过磅单取 毛重−皮重
        const net = r.settle ? fmt.num(r.settle.netWeight, 3)
          : (r.gross && r.tare ? fmt.num(r.gross.weight - r.tare.weight, 3) : '-');
        const price = r.settle ? r.settle.price : r.price;
        const amount = r.settle ? fmt.money(r.settle.amount)
          : (r.price ? fmt.money(Math.round((r.planWeight * r.price + (r.freightPayer === 'self' ? (r.freight || 0) : 0)) * 100) / 100) : '-');
        const invoice = r.settle ? invoiceBadge(r.settle.invoice) : '-';
        invMap[r.id] = r.settle ? invoiceState(r.settle.invoice) : 'no';
        const netVal = r.settle ? r.settle.netWeight : (r.gross && r.tare ? r.gross.weight - r.tare.weight : null);
        const amtVal = r.settle ? r.settle.amount
          : (r.price ? Math.round((r.planWeight * r.price + (r.freightPayer === 'self' ? (r.freight || 0) : 0)) * 100) / 100 : null);
        // 利润（与全站统一口径：按车号配对）= 该单货款 − 出库吨数 × 该车号入库的采购单价；
        // 车号配不到入库单时不计利润（提示补录 / 修正车号），避免把销售额全额算成利润
        const pi = pmap[r.id];
        let profitCell = '<span style="color:var(--text-3)">-</span>';
        if (pi && pi.counted) {
          profitCell = `<span style="color:${pi.profit >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700" title="车号 ${pi.truckNo || '-'} 配到入库价 ${fmt.int(pi.costPrice)} 元/吨（${pi.costPriceLabel || ''}）">${pi.profit >= 0 ? '' : '-'}${fmt.money(Math.abs(pi.profit))}</span>`;
        } else if (pi && pi.tons > 0) {
          profitCell = `<span style="color:var(--text-3)" title="${pi.costPriceLabel || '未匹配到入库车号'}，未计利润">未匹配</span>`;
        }
        // 收款状态：已结算单据的状态列显示「已清账 / 欠款金额」并附已收小字；在办单据仍显示流程状态
        const st = payOf[r.id];
        const sPaid = st ? paidOfSt(st) : 0;
        const left = amtVal != null ? Math.round((amtVal - sPaid) * 100) / 100 : 0;
        leftMap[r.id] = left;
        const statusCell = r.settle
          ? (left > 0.009
            ? `<span class="badge b-red">欠款 ${fmt.money(left)}</span>${sPaid > 0 ? `<div style="font-size:11px;color:var(--text-3);font-weight:400">已收 ${fmt.money(sPaid)}</div>` : ''}`
            : `<span class="badge b-green">已清账</span><div style="font-size:11px;color:var(--text-3);font-weight:400">已收 ${fmt.money(sPaid)}</div>`)
          : `<span class="badge ${S.outbound[r.status].badge}">${S.outbound[r.status].label}</span>`;
        return `<tr>
          <td class="col-check"><input type="checkbox" class="cbRow" data-id="${r.id}" ${selected.has(r.id) ? 'checked' : ''}></td>
          <td><b>${r.ticketNo}</b></td><td>${r.buyer}</td><td>${r.truckNo || '-'}</td>
          <td>${pos ? pos.name : '-'}</td><td class="num">${net}</td>
          <td class="num">${price ? fmt.num(price, 0) : '-'}</td>
          <td class="num">${amount}</td>
          <td class="num">${profitCell}</td>
          <td>${invoice}</td>
          <td>${statusCell}</td>
          <td class="num">${r.createTime}</td>
          <td><div class="ops">${step ? `<button class="btn btn-sm btn-primary" data-go="${r.id}">${step.action}</button>` : ''}
            ${r.status === 'registered' || (r.settle && !r.gross) ? `<button class="btn-link" data-edit="${r.id}">编辑</button>` : ''}
            ${r.settle && left > 0.009 ? `<button class="btn-link" data-pay="${r.id}">收款</button>` : ''}
            ${r.settle && invoiceState(r.settle.invoice) === 'pending' ? `<button class="btn-link" data-inv="${r.id}">开票</button>` : ''}
            <button class="btn-link danger" data-del="${r.id}">删除</button></div></td>
        </tr>${paying === r.id ? `<tr><td colspan="13" style="background:var(--primary-light)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600">登记收款</span>
            <input class="inline-input" name="payAmt" type="number" step="1" min="0" placeholder="金额（元）">
            <button class="btn-link" data-id="${r.id}" data-a="payok">确认</button>
            <button class="btn-link" data-id="${r.id}" data-a="payall">结清剩余 ${fmt.money(left)}</button>
            <button class="btn-link" data-id="${r.id}" data-a="payx">取消</button>
            <span style="font-size:12px;color:var(--text-3)">应收 ${fmt.money(amtVal || 0)} · 已收 ${fmt.money(sPaid)} · 欠款 ${fmt.money(left)}</span>
          </div></td></tr>` : ''}${invoicing === r.id ? `<tr><td colspan="13" style="background:var(--primary-light)">
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;padding:2px 0">
            <span style="font-size:13px;font-weight:600">发票开具</span>
            <span style="font-size:12px;color:var(--text-3)">买家 ${r.buyer} 的发票已开具？确认后本单标记为「已开票」</span>
            <button class="btn-link" data-id="${r.id}" data-a="invok">确认已开票</button>
            <button class="btn-link" data-id="${r.id}" data-a="invx">取消</button>
          </div></td></tr>` : ''}`;
      }).join('') || '<tr><td colspan="13" class="empty">暂无出库单</td></tr>';

      if (paying) { const inp = document.querySelector('#outBody input[name="payAmt"]'); if (inp) inp.focus(); }

      // 多选平账 / 一键开票：复选框、全选、批量操作条
      function refreshBulk() {
        const total = [...selected].reduce((a, id) => a + (leftMap[id] || 0), 0);
        const cnt = [...selected].filter((id) => (leftMap[id] || 0) > 0.009).length;
        const invCnt = [...selected].filter((id) => invMap[id] === 'pending').length;
        const bulk = document.getElementById('bulkBar');
        if (bulk) {
          document.getElementById('selCount').textContent = selected.size;
          document.getElementById('selLeft').textContent = fmt.money(total);
          const si = document.getElementById('selInv');
          if (si) si.textContent = invCnt;
          const siw = document.getElementById('selInvWrap');
          if (siw) siw.style.color = invCnt > 0 ? 'var(--amber)' : 'var(--text-3)';
          const bi = document.getElementById('btnBatchInv');
          if (bi) bi.disabled = invCnt === 0;
          bulk.style.display = selected.size > 0 ? 'flex' : 'none';
        }
        const cbAll = document.getElementById('cbAll');
        if (cbAll) cbAll.checked = list.length > 0 && list.every((r) => selected.has(r.id));
        return { total, cnt, invCnt };
      }
      const cbAllEl = root.querySelector('#cbAll');
      if (cbAllEl) cbAllEl.onchange = () => {
        if (cbAllEl.checked) list.forEach((r) => selected.add(r.id));
        else list.forEach((r) => selected.delete(r.id));
        render();
      };
      root.querySelectorAll('.cbRow').forEach((c) => c.onchange = () => {
        if (c.checked) selected.add(c.dataset.id); else selected.delete(c.dataset.id);
        refreshBulk();
      });
      const btnBatch = root.querySelector('#btnBatch');
      if (btnBatch) btnBatch.onclick = async () => {
        const ids = [...selected];
        const { total, cnt } = refreshBulk();
        if (cnt === 0) return toast('所选单据均无待平账欠款', 'warn');
        confirmDialog('多选平账', `确定对所选 <b>${ids.length}</b> 单中 <b>${cnt}</b> 张有欠款的单据执行平账吗？<br>将一次性结清应收欠款合计 <b>${fmt.money(total)}</b> 元（已收清单据自动跳过）。`, async () => {
          let done = 0, sum = 0;
          for (const id of ids) {
            try { const res = await api.outboundPay(id, 'all'); done++; sum += res.amount; }
            catch (e) { /* 已收清或无结算记录，跳过 */ }
          }
          selected = new Set(); render();
          toast(`已平账 ${done} 单，结清应收欠款 ${fmt.money(sum)} 元`, 'ok');
        }, '确认平账');
      };
      const btnClear = root.querySelector('#btnClearSel');
      if (btnClear) btnClear.onclick = () => { selected = new Set(); render(); };
      // 一键开票：把选中单据里「要发票·未开票」的一次性标记已开票
      const btnSelInv = root.querySelector('#btnSelInv');
      if (btnSelInv) btnSelInv.onclick = () => selectPendingInvoice(list, selected, render);
      const btnBatchInv = root.querySelector('#btnBatchInv');
      if (btnBatchInv) btnBatchInv.onclick = () => batchInvoice(KIND, [...selected], list, () => { selected = new Set(); render(); });
      const btnBatchRepos = root.querySelector('#btnBatchRepos');
      if (btnBatchRepos) btnBatchRepos.onclick = () => batchRepos(KIND, [...selected], list, () => { selected = new Set(); render(); }).catch((e) => toast('移库失败：' + e.message, 'err'));
      const btnBatchPrice = root.querySelector('#btnBatchPrice');
      if (btnBatchPrice) btnBatchPrice.onclick = () => batchSetPrice(KIND, [...selected], list, () => { selected = new Set(); render(); }).catch((e) => toast('改价失败：' + e.message, 'err'));
      const btnBatchDel = root.querySelector('#btnBatchDel');
      if (btnBatchDel) btnBatchDel.onclick = () => batchDeleteRecords(KIND, [...selected], list, () => { selected = new Set(); render(); });
      refreshBulk();

      root.querySelectorAll('[data-go]').forEach((b) => b.onclick = () => {
        const rec = list.find((x) => x.id === b.dataset.go);
        advanceModal('outbound', rec, render);
      });
      root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
        const rec = list.find((x) => x.id === b.dataset.edit);
        outboundCreateModal(render, rec);
      });
      root.querySelectorAll('[data-pay]').forEach((b) => b.onclick = () => {
        paying = b.dataset.pay; render();
      });
      root.querySelectorAll('[data-a="payx"]').forEach((b) => b.onclick = () => { paying = null; render(); });
      root.querySelectorAll('[data-inv]').forEach((b) => b.onclick = () => { invoicing = b.dataset.inv; render(); });
      root.querySelectorAll('[data-a="invx"]').forEach((b) => b.onclick = () => { invoicing = null; render(); });
      root.querySelectorAll('[data-a="invok"]').forEach((b) => b.onclick = async () => {
        try {
          await api.outboundInvoice(b.dataset.id);
          invoicing = null; render();
          toast('已标记为已开票', 'ok');
        } catch (e) { toast('操作失败：' + e.message, 'err'); }
      });
      root.querySelectorAll('[data-a="payok"], [data-a="payall"]').forEach((b) => b.onclick = async () => {
        const id = b.dataset.id;
        const all = b.dataset.a === 'payall';
        let amt = 'all';
        if (!all) {
          const inp = document.querySelector('#outBody input[name="payAmt"]');
          amt = Math.round((+(inp && inp.value) || 0) * 100) / 100;
          if (amt <= 0) return toast('请填写收款金额', 'warn');
        }
        try {
          const res = await api.outboundPay(id, amt);
          paying = null; render();
          toast(res.unpaid > 0.009
            ? `已登记收款 ${fmt.money(res.amount)} 元，尚欠 ${fmt.money(res.unpaid)}`
            : `收款 ${fmt.money(res.amount)} 元已登记，货款已结清`, 'ok');
        } catch (e) { toast('登记失败：' + e.message, 'err'); }
      });
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
        const r = list.find((x) => x.id === b.dataset.del);
        const settled = !!r.settle;
        confirmDialog('删除单据', settled
          ? `确定删除已结算单据 <b>${r.ticketNo}</b> 吗？<br>将回滚库存 ${fmt.num(r.settle.netWeight, 3)} 吨，并同步删除对应结算记录，操作不可恢复。`
          : `确定删除单据 <b>${r.ticketNo}</b>（${S.outbound[r.status].label}）吗？操作不可恢复。`, async () => {
          try { await api.outboundDelete(r.id); toast('单据已删除'); render(); }
          catch (e) { toast('删除失败：' + e.message, 'err'); }
        }, '确认删除');
      });
    }

    /* ---------- 出库登记 / 编辑模态框（直结：实际出库重量，登记即结算） ---------- */
    async function outboundCreateModal(onDone, rec) {
      const positions = window.store.positions();
      const inv = await api.inventory();
      const fin = await api.positionFinance();
      const stl = await api.settlements();
      const editing = !!rec;
      // 出库日期：新建默认今天，编辑回显原登记日期（补录往日单据在此修正）
      const dstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const dateVal = editing ? (rec.createTime || '').slice(0, 10) : dstr(new Date());
      // 编辑已结算单据时，展示当前收款进度（保存后按新金额重算）
      const myS = editing ? stl.find((s) => s.refId === rec.id && s.type === 'outbound') : null;
      const mySPaid = myS ? (myS.paid != null ? (+myS.paid || 0) : (myS.payStatus === 'paid' ? myS.amount : 0)) : 0;
      const mySLeft = myS ? Math.round((myS.amount - mySPaid) * 100) / 100 : 0;
      // 直结单据（已结算且无过磅记录）按实际重量编辑；历史「已登记」单据沿用旧字段
      const legacyRegistered = editing && !rec.settle && rec.status === 'registered';
      const wVal = editing ? (rec.settle ? rec.settle.netWeight : rec.planWeight) : '';
      const pVal = editing ? (rec.settle ? rec.settle.price : rec.price) : '';
      // 运费按吨输入：回显时把历史「总运费」折算成每吨运费（总运费 = 实际出库重量 × 每吨运费）
      const fTotalVal = editing ? +((rec.settle ? rec.settle.freight : rec.freight) || 0) : 0;
      const fWVal = editing ? (rec.settle ? rec.settle.netWeight : rec.planWeight) : 0;
      const fPerTonVal = editing && fWVal ? Math.round(fTotalVal / fWVal * 100) / 100 : '';
      const payerVal = editing ? (rec.settle ? rec.settle.freightPayer : rec.freightPayer) : 'peer';
      const invVal = editing && rec.settle
        ? ((rec.settle.invoice === 'pending' || rec.settle.invoice === 'done') ? rec.settle.invoice : (rec.settle.invoice === 'yes' ? 'pending' : 'no'))
        : 'no';
      const m = modal({
        title: editing ? `编辑单据 · ${rec.ticketNo}` : '出库登记', icon: 'out',
        body: `<div class="form-grid">
          <div class="form-item"><label>买家<span class="req">*</span></label><input name="buyer" placeholder="如 XX饲料厂" value="${editing ? rec.buyer : ''}"></div>
          <div class="form-item"><label>车号</label><input name="truckNo" placeholder="如 京A12345" value="${editing ? (rec.truckNo || '') : ''}"></div>
          <div class="form-item"><label>出库日期</label><input name="date" type="date" value="${dateVal}"></div>
          <div class="form-item"><label>实际出库重量(吨)<span class="req">*</span></label><input name="tons" type="number" step="0.001" min="0" placeholder="如 30.000" value="${wVal}"></div>
          <div class="form-item"><label>销售单价(元/吨)<span class="req">*</span></label><input name="price" type="number" step="1" min="0" placeholder="如 2600" value="${pVal}"></div>
          <div class="form-item"><label>金额(元)<small style="color:var(--text-3);font-weight:400">自动计算</small></label><input name="amountShow" readonly placeholder="自动按 重量 × 单价 计算"></div>
          <div class="form-item"><label>发票<span class="req">*</span></label>
            <select name="invoice">
              <option value="no" ${invVal === 'no' ? 'selected' : ''}>不要发票</option>
              <option value="pending" ${invVal === 'pending' ? 'selected' : ''}>要发票 · 未开票</option>
              <option value="done" ${invVal === 'done' ? 'selected' : ''}>要发票 · 已开票</option>
            </select></div>
          <div class="form-item"><label>运费(元/吨)</label><input name="freightPerTon" type="number" step="0.1" min="0" placeholder="如 30" value="${fPerTonVal}"></div>
          <div class="form-item"><label>运费承担方</label>
            <select name="freightPayer">
              <option value="peer" ${payerVal === 'peer' ? 'selected' : ''}>对方付</option>
              <option value="self" ${payerVal === 'self' ? 'selected' : ''}>我付（计入应收，买家连运费一起付）</option>
            </select></div>
          <div class="form-item full"><label>出货货位<span class="req">*</span></label>
            <select name="positionId" id="obPos">${positions.filter((p) => !p.closed || (editing && rec && p.id === rec.positionId)).map((p) => `<option value="${p.id}" ${editing && rec.positionId === p.id ? 'selected' : ''}>${p.name}（${window.store.varietyOf(p.variety).name}，库存 ${fmt.num(inv[p.id] || 0, 1)} 吨）</option>`).join('')}</select></div>
          <div class="form-item full"><label>备注</label><textarea name="remark" rows="2" placeholder="选填">${editing ? (rec.remark || '') : ''}</textarea></div>
        </div>
        <div id="obEstimate" style="margin-top:10px;padding:10px 14px;background:var(--primary-light);border-radius:8px;font-size:13px;color:var(--text-2)"></div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">${editing ? '保存修改' : '提交登记'}</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          f.querySelector('[data-a="s"]').onclick = async () => {
            const d = formData(m.body);
            if (!d.buyer) return toast('请输入买家', 'warn');
            const w = +d.tons;
            if (!w || w <= 0) return toast('请输入有效的实际出库重量', 'warn');
            if (!d.price || +d.price <= 0) return toast('请输入销售单价', 'warn');
            if (+d.freightPerTon < 0) return toast('运费不能为负', 'warn');
            // 运费按吨折算成总运费（总运费 = 实际出库重量 × 每吨运费）后提交
            d.freight = Math.round(w * (+d.freightPerTon || 0) * 100) / 100;
            try {
              if (editing) {
                if (legacyRegistered) await api.outboundUpdate(rec.id, { ...d, planWeight: w });
                else await api.outboundDirectUpdate(rec.id, d);
              } else await api.outboundDirect(d);
              m.close();
              toast(editing ? '单据已更新' : '出库登记成功，已结算并扣减库存');
              onDone && onDone();
            }
            catch (e) { toast((editing ? '保存失败：' : '登记失败：') + e.message, 'err'); }
          };
          return f;
        })()
      });
      // 金额实时计算：货款 = 重量 × 单价；运费按吨输入（总运费 = 重量 × 每吨运费），我付运费时应收扣除；
      // 预计利润与「实际实现利润」同口径：货款（剔除代垫运费）− 吨数 × 车号配对采购价。
      // 车号配不到入库单时，实际结算后该单不计利润；此处按货位价仅作参考估算并明确提示。
      const est = async () => {
        const w = +m.body.querySelector('[name="tons"]').value || 0;
        const price = +m.body.querySelector('[name="price"]').value || 0;
        const perTon = +m.body.querySelector('[name="freightPerTon"]').value || 0;
        const freight = Math.round(w * perTon * 100) / 100;
        const self = m.body.querySelector('[name="freightPayer"]').value === 'self';
        const goods = Math.round(w * price * 100) / 100;
        const receivable = Math.round((goods + (self ? freight : 0)) * 100) / 100;
        const amt = m.body.querySelector('[name="amountShow"]');
        if (amt) amt.value = goods ? fmt.int(goods) : '';
        // 采购单价：先按车号配对 + 日期校验（与利润口径一致），配不到再取货位 / 合同价
        const truckEl = m.body.querySelector('[name="truckNo"]');
        const dateEl = m.body.querySelector('[name="date"]');
        const truck = truckEl ? (truckEl.value || '').trim() : '';
        const outDate = dateEl ? (dateEl.value || '').slice(0, 10) : '';
        let pur = 0, purSrc = '', truckMiss = '', truckMatched = false;
        if (truck && api.truckCost) {
          const tc = await api.truckCost(truck, outDate);
          if (tc && tc.price > 0) { pur = tc.price; truckMatched = true; purSrc = `车号 ${truck} 入库价（${tc.label || ''}）`; }
          else if (tc && tc.label) truckMiss = tc.label;      // 车号相同但日期校验未通过 / 无此车号
        }
        if (!pur) {
          pur = (fin[m.body.querySelector('[name="positionId"]').value] || {}).price || 0;
          if (pur > 0) purSrc = truck
            ? `${truckMiss || `车号 ${truck} 当日无入库记录`}，暂按货位采购单价估算（建议先补录该车号当天的入库单）`
            : '货位采购单价';
        }
        // 必须用「货款」而非「应收」（应收含我方代垫运费，运费代收代付不构成利润），
        // 否则预计利润会比实际利润多出一笔运费，用户一对比就以为利润对不上。
        const pf = Math.round((goods - w * pur) * 100) / 100;
        const profitHint = pur > 0
          ? `；${purSrc} <b style="color:var(--text)">${fmt.int(pur)}</b> 元/吨，<b>预计利润</b>（按货款口径、尚未结算）约 <b style="color:${pf >= 0 ? 'var(--green)' : 'var(--red)'}">${pf >= 0 ? '' : '-'}${fmt.num(Math.abs(pf))}</b> 元${!truckMatched ? ' <span style="color:var(--orange)">（车号未配到入库单：实际结算后该单不计利润，此处仅按货位价参考估算，建议先补录入库或修正车号）</span>' : ''}`
          : '；该货位暂无采购单价，暂无法估算利润';
        const payTxt = myS
          ? `；本单已收 <b style="color:var(--text)">${fmt.money(mySPaid)}</b> 元${mySLeft > 0.009 ? `，欠款 <b style="color:var(--red)">${fmt.money(mySLeft)}</b> 元（保存后按新金额重算）` : '，货款已清账'}`
          : '';
        const freightTxt = self && freight
          ? ` + 我付运费 <b style="color:var(--text)">${fmt.money(freight)}</b> 元（${fmt.num(w, 3)} 吨 × ${fmt.num(perTon, 2)} 元/吨，买家连运费一并支付）`
          : '';
        m.body.querySelector('#obEstimate').innerHTML =
          `货款 <b style="color:var(--text)">${fmt.money(goods)}</b> 元${freightTxt}，应收 <b style="color:var(--primary)">${fmt.money(receivable)}</b> 元（登记即结算，直接扣减货位库存）${profitHint}${payTxt}；「出库日期」默认今天，补录往日单据可改`;
      };
      ['tons', 'price', 'freightPerTon', 'truckNo'].forEach((n) => m.body.querySelector(`[name="${n}"]`).addEventListener('input', est));
      m.body.querySelector('[name="freightPayer"]').onchange = est;
      m.body.querySelector('[name="positionId"]').onchange = est;
      // 出库日期参与车号配对的日期校验：改日期要重新预估采购单价
      const dateEst = m.body.querySelector('[name="date"]');
      if (dateEst) dateEst.onchange = est;
      est();
      // 一句话智能识别录入：粘贴一整句自动填好买家/车号/吨数/单价/运费/货位等
      // 多行表格数据（过磅单）可「批量保存」成多条出库单据
      if (window.smartInput) {
        window.smartInput.attach(m.body, 'outbound', {
          positions,
          onBatchSave: async (recs) => {
            const bad = recs.filter((r) => !(+r.tons > 0) || !(+r.price > 0));
            if (bad.length) return toast(`有 ${bad.length} 条缺少吨数/单价，请先补全`, 'warn');
            if (!recs[0].buyer) return toast('请先在下方填写买家', 'warn');
            if (!recs[0].positionId) return toast('请先在下方选择出货货位', 'warn');
            let n = 0;
            try {
              for (const r of recs) { await api.outboundDirect(r); n++; }
            } catch (e) {
              toast(`已保存 ${n} 条后失败：${e.message}`, 'err');
              return;
            }
            m.close();
            const tons = recs.reduce((s, r) => s + (+r.tons || 0), 0);
            const amt = recs.reduce((s, r) => s + (+r.tons || 0) * (+r.price || 0), 0);
            toast(`批量出库成功：${n} 车 / ${(Math.round(tons * 1000) / 1000).toLocaleString('zh-CN')} 吨 / ¥${Math.round(amt).toLocaleString('zh-CN')}`, 'ok');
            onDone && onDone();
          }
        });
      }
    }

    root.querySelector('#btnNew').onclick = () => outboundCreateModal(render);
    // 暴露到全局：测试与其他模块可直接调起出库登记（与 window.inboundCreateModal 一致）
    window.outboundCreateModal = outboundCreateModal;
    render();
  }


  /* ============================================================
   * 仓储货位
   * ============================================================ */
  async function pageWarehouse(root) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('warehouse', 18)}</span>出库库点</div>
            <div class="page-desc">库点仓容（累计入库吨数）与实时库存一览，支持库点新增 / 编辑 / 删除 / 打款预付；不再使用的库点可「结束」（结束后不再出现在收购 / 出库登记的货位选择中，可随时重新启用）</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" id="btnAddPos">${icon('plus', 14)} 新增库点</button>
          </div>
        </div>
        <div class="quick-grid" id="posGrid" style="grid-template-columns:repeat(auto-fill,minmax(250px,1fr))"></div>
        <div class="card">
          <div class="panel-head"><div class="panel-title">${icon('db', 16)}库存台账</div><span class="panel-sub">库存 = 入库结算入账 − 出库结算扣减 ± 调整</span></div>
          <div style="font-size:12px;color:var(--text-3);line-height:1.8;padding:0 0 10px;border-bottom:1px dashed var(--border)">
            金额口径（按货位自动聚合，<b>合同与货位单价金额实时联动</b>）：<b>采购单价 / 采购总额 / 已打款 / 未打款</b> —— 货位关联了采购合同时取合同数据（数量 × 单价、已付、欠款），合同改动后自动同步；无关联合同时按累计入库结算聚合。<b>销售金额</b> = 累计出库结算应收（含代垫运费）；<b>利润</b>与全站统一按<b>车号配对</b>计算：<b>利润 = 每张出库单的货款（不含代垫运费）− 出库吨数 × 该车号入库的采购单价</b>（当天这辆车没送粮则沿用最近一次该车号的入库价；<b>出库车号配不到入库单时不计利润</b>，补录 / 修正车号后自动计入）。
          </div>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>出库名称</th><th>品种</th><th class="num">库存(吨)</th><th class="num">仓容(吨)</th><th class="num">采购单价(元/吨)</th><th class="num">采购总额(元)</th><th class="num">已打款(元)</th><th class="num">未打款(元)</th><th class="num">库点预付(元)</th><th class="num">销售金额(元)</th><th class="num">利润(元)</th><th style="width:110px">操作</th></tr></thead>
            <tbody id="invBody"></tbody>
            <tfoot id="invFoot"></tfoot>
          </table></div>
        </div>
      </div>`;

    /* ---------- 货位新增 / 编辑模态框 ---------- */
    function posModal(pos, onDone) {
      const varieties = window.store.varieties();
      // 建仓日期：新建默认今天，编辑回显原建仓日期（补录老货位档案在此修正）
      const cdstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const cdVal = pos ? (pos.createdDate || '') : cdstr(new Date());
      const m = modal({
        title: pos ? `编辑货位 — ${pos.name}` : '新增货位', icon: 'warehouse',
        body: `<div class="form-grid">
          <div class="form-item"><label>出库名称<span class="req">*</span></label><input name="name" value="${pos ? pos.name : ''}" placeholder="如 锦州库点A"></div>
          <div class="form-item"><label>存放品种<span class="req">*</span></label>
            <select name="variety">${varieties.map((v) => `<option value="${v.code}" ${pos && pos.variety === v.code ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>
          <div class="form-item"><label>建仓日期</label><input name="createdDate" type="date" value="${cdVal}"></div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-3)">「建仓日期」默认今天，补录老库点档案在此修改。仓容 = 该库点累计入库吨数（系统按入库结算自动汇总，无需手填）。删除库点时若仍有库存或被单据 / 合同引用，会列出影响并支持「清空并删除」。</div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">${pos ? '保存修改' : '创建货位'}</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          f.querySelector('[data-a="s"]').onclick = async () => {
            const d = formData(m.body);
            try {
              await api.positionSave({ id: pos ? pos.id : '', ...d });
              m.close(); toast(pos ? '货位已更新' : '货位已创建'); onDone && onDone();
            } catch (e) { toast('保存失败：' + e.message, 'err'); }
          };
          return f;
        })()
      });
      return m;
    }

    /* ---------- 库点打款预付模态框 ---------- */
    async function prepayModal(pos, onDone) {
      const adv = Math.round((+pos.advance || 0) * 100) / 100;
      const m = modal({
        title: `库点打款预付 — ${pos.name}`, icon: 'coin',
        body: `<div class="form-grid">
          <div class="form-item"><label>库点</label><input value="${pos.name}" disabled></div>
          <div class="form-item"><label>当前库点预付余额（元）</label><input value="${fmt.money(adv)}" disabled></div>
          <div class="form-item"><label>打款金额（元）<span class="req">*</span></label><input name="amount" type="number" min="0.01" step="1" placeholder="本次打给该库点的货款"></div>
          <div class="form-item"><label>备注</label><input name="note" placeholder="如 预付${pos.name}玉米款"></div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-3)">打款将<b>按单号顺序</b>自动冲抵该库点的未结清收购单：早单先冲，钱不够时未覆盖的单据继续挂欠款（顺延）；多付部分自动转成该库点预付余额，供后续同库点入库单抵扣。</div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">确认打款</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          let busy = false;   // 防重复提交：钱款操作，双击/手抖不能打两笔
          f.querySelector('[data-a="s"]').onclick = async () => {
            if (busy) return;
            const okBtn = f.querySelector('[data-a="s"]');
            const oldTxt = okBtn ? okBtn.textContent : '';
            busy = true;
            if (okBtn) { okBtn.disabled = true; okBtn.textContent = '打款中…'; }
            const d = formData(m.body);
            try {
              const res = await api.positionPrepay(pos.id, d.amount, d.note);
              m.close();
              const sum = Math.round((res.appliedSum + res.toAdvance) * 100) / 100;
              toast(`已打款 ${fmt.money(sum)} 元：分摊 ${res.applied.length} 单${res.toAdvance > 0.009 ? `，余 ${fmt.money(res.toAdvance)} 元转库点预付` : ''}`, 'ok');
              onDone && onDone();
            } catch (e) {
              busy = false;
              if (okBtn) { okBtn.disabled = false; okBtn.textContent = oldTxt; }
              // 出错也刷新一次：万一改动已落库（例如写日志环节异常），界面要显示真实状态，避免「提示失败实际成功」
              try { onDone && onDone(); } catch (_) { /* 刷新失败不影响错误提示 */ }
              toast('打款失败：' + e.message, 'err');
            }
          };
          return f;
        })()
      });
      return m;
    }

    async function render() {
      const positions = await api.positions();
      const inv = await api.inventory();
      const fin = await api.positionFinance();
      // 每日入库吨数（按货位 × 结算日期归集），用于「仓容(吨)」单击明细
      const inb = await api.inboundList({}).catch(() => []);
      const dailyInbound = {};
      inb.forEach((r) => {
        if (!r.settle) return;
        const pid = r.positionId;
        const day = String(r.settle.time || r.createTime || '').slice(0, 10);
        if (!day) return;
        dailyInbound[pid] = dailyInbound[pid] || {};
        dailyInbound[pid][day] = Math.round(((dailyInbound[pid][day] || 0) + (r.settle.settleWeight || 0)) * 1000) / 1000;
      });
      document.getElementById('posGrid').innerHTML = positions.map((p) => {
        const tons = inv[p.id] || 0;
        const cap = (fin[p.id] || {}).tons || 0;   // 仓容 = 该库点累计入库吨数
        // 卡片只展示库存与仓容；采购/销售/利润等金额在下方「库存台账」按库点列示，避免卡片信息过载
        return `<div class="card pos-card${p.closed ? ' pos-closed' : ''}">
          <div class="pos-head">
            <div><div class="pos-name">${p.name}${p.closed ? ' <span class="pos-badge">已结束</span>' : ''}</div><div class="pos-meta">${window.store.varietyOf(p.variety).name}${p.createdDate ? ` · 建仓 ${p.createdDate}` : ''}</div></div>
          </div>
          <div class="pos-foot"><span>${fmt.num(tons, 1)} 吨</span><span>仓容 ${fmt.num(cap, 1)} 吨</span>${Math.round((+p.advance || 0) * 100) / 100 > 0.009 ? `<span style="color:var(--purple)">预付 ${fmt.money(p.advance)}</span>` : ''}</div>
          <div class="pos-acts">
            <button class="btn-link" data-edit="${p.id}">编辑</button>
            ${p.closed ? `<button class="btn-link" data-reopen="${p.id}">重新启用</button>` : `<button class="btn-link" data-close="${p.id}">结束</button>`}
            <button class="btn-link" data-pospay="${p.id}">打款预付</button>
            <button class="btn-link danger" data-del="${p.id}">删除</button>
          </div>
        </div>`;
      }).join('') || '<div class="card" style="grid-column:1/-1;padding:30px;text-align:center;color:var(--text-3)">暂无库点，点击右上角「新增库点」创建</div>';

      document.getElementById('invBody').innerHTML = positions.map((p) => {
        const tons = inv[p.id] || 0;
        const cap = (fin[p.id] || {}).tons || 0;   // 仓容 = 累计入库吨数
        const f = fin[p.id] || { tons: 0, amount: 0, paid: 0, unpaid: 0, price: 0, outAmount: 0, profit: 0 };
        const dMap = dailyInbound[p.id] || {};
        const dDays = Object.keys(dMap).sort().reverse();
        const dTotal = Math.round(dDays.reduce((s, d) => s + dMap[d], 0) * 1000) / 1000;
        const dRows = dDays.length
          ? dDays.map((d) => `<tr><td>${d}</td><td class="num">${fmt.num(dMap[d], 3)}</td></tr>`).join('')
          : '<tr><td colspan="2" class="empty">该库点暂无入库明细</td></tr>';
        return `<tr><td><b>${p.name}</b>${p.closed ? ' <span class="pos-badge">已结束</span>' : ''}</td><td>${window.store.varietyOf(p.variety).name}</td>
        <td class="num">${fmt.num(tons, 1)}</td><td class="num"><button type="button" class="cap-toggle" data-cap="${p.id}" aria-expanded="false" title="展开 / 收起每日入库吨数">${fmt.num(cap, 1)}<span class="cap-arrow">▸</span></button></td>
        <td class="num" title="${f.source === 'contract' ? '采购数据取自关联采购合同（数量 × 单价、已付、欠款）' : '采购数据取自累计入库结算'}">${f.tons > 0 ? fmt.int(f.price) : '-'}</td>
        <td class="num">${f.tons > 0 ? fmt.money(f.amount) : '-'}</td>
        <td class="num" style="color:${f.paid > 0 ? 'var(--green)' : 'var(--text-3)'}">${f.paid ? fmt.money(f.paid) : '-'}</td>
        <td class="num" style="color:${f.unpaid > 0 ? 'var(--red)' : 'var(--text-3)'};font-weight:${f.unpaid > 0 ? 700 : 400}">${f.unpaid ? fmt.money(f.unpaid) : '-'}</td>
        <td class="num" style="color:${Math.round((+p.advance || 0) * 100) / 100 > 0.009 ? 'var(--purple)' : 'var(--text-3)'};font-weight:${Math.round((+p.advance || 0) * 100) / 100 > 0.009 ? 700 : 400}">${Math.round((+p.advance || 0) * 100) / 100 > 0.009 ? fmt.money(p.advance) : '-'}</td>
        <td class="num" style="color:var(--blue)">${f.outAmount ? fmt.money(f.outAmount) : '-'}</td>
        <td class="num" style="color:${f.profit >= 0 ? 'var(--green)' : 'var(--red)'};font-weight:700">${f.profit ? (f.profit >= 0 ? '' : '-') + fmt.money(Math.abs(f.profit)) : '-'}</td>
        <td><button class="btn-link" data-edit="${p.id}">编辑</button> <button class="btn-link" data-pospay="${p.id}">打款预付</button> <button class="btn-link danger" data-del="${p.id}">删除</button></td></tr>
        <tr class="cap-detail" data-caprow="${p.id}" hidden><td colspan="12">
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
      }).join('') || '<tr><td colspan="12" class="empty">暂无库点</td></tr>';
      // 合计行：让每列金额可加总核对，避免「看不清是哪一列」
      const tStock = Math.round(positions.reduce((s, p) => s + (inv[p.id] || 0), 0) * 1000) / 1000;
      const tCap = positions.reduce((s, p) => s + ((fin[p.id] || {}).tons || 0), 0);
      const tAmt = positions.reduce((s, p) => s + ((fin[p.id] || {}).amount || 0), 0);
      const tPaid = positions.reduce((s, p) => s + ((fin[p.id] || {}).paid || 0), 0);
      const tUnpaid = positions.reduce((s, p) => s + ((fin[p.id] || {}).unpaid || 0), 0);
      const tAdv = positions.reduce((s, p) => s + Math.round((+p.advance || 0) * 100) / 100, 0);
      const tOut = positions.reduce((s, p) => s + ((fin[p.id] || {}).outAmount || 0), 0);
      const tProfit = positions.reduce((s, p) => s + ((fin[p.id] || {}).profit || 0), 0);
      const foot = document.getElementById('invFoot');
      if (foot) foot.innerHTML = positions.length ? `<tr style="background:var(--bg-2);font-weight:700">
        <td>合计（${positions.length} 个库点）</td><td>-</td>
        <td class="num">${fmt.num(tStock, 1)}</td><td class="num">${fmt.num(tCap, 1)}</td>
        <td>-</td>
        <td class="num">${fmt.money(tAmt)}</td>
        <td class="num" style="color:var(--green)">${fmt.money(tPaid)}</td>
        <td class="num" style="color:${tUnpaid > 0 ? 'var(--red)' : 'var(--text-3)'}">${fmt.money(tUnpaid)}</td>
        <td class="num" style="color:${tAdv > 0.009 ? 'var(--purple)' : 'var(--text-3)'}">${tAdv > 0.009 ? fmt.money(tAdv) : '-'}</td>
        <td class="num" style="color:var(--blue)">${fmt.money(tOut)}</td>
        <td class="num" style="color:${tProfit >= 0 ? 'var(--green)' : 'var(--red)'}">${tProfit >= 0 ? '' : '-'}${fmt.money(Math.abs(tProfit))}</td>
        <td>-</td></tr>` : '';

      document.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
        const p = positions.find((x) => x.id === b.dataset.edit);
        posModal(p, render);
      });
      document.querySelectorAll('[data-pospay]').forEach((b) => b.onclick = () => {
        const p = positions.find((x) => x.id === b.dataset.pospay);
        prepayModal(p, render);
      });
      document.querySelectorAll('[data-del]').forEach((b) => b.onclick = async () => {
        const p = positions.find((x) => x.id === b.dataset.del);
        // 有库存 / 有单据或合同引用时：明确告知影响，确认后「清空并删除」，不再让用户卡在报错里
        const stock = Math.round(((await api.inventory())[p.id] || 0) * 1000) / 1000;
        const ins = (await api.inboundList({})).filter((r) => r.positionId === p.id).length;
        const outs = (await api.outboundList({})).filter((r) => r.positionId === p.id).length;
        const feats = await api.features();
        const cts = (((feats || {}).data || {}).contracts || []).filter((c) => c.positionId === p.id).length;
        const blockers = [];
        if (stock > 0) blockers.push(`库存 <b>${fmt.num(stock, 1)} 吨</b>（删除后货位库存清零并记账）`);
        if (ins + outs > 0) blockers.push(`被 <b>${ins + outs}</b> 张单据引用（${ins} 收购 / ${outs} 出库，删除后其「目标货位」置空）`);
        if (cts > 0) blockers.push(`被 <b>${cts}</b> 份合同关联（删除后合同关联货位置空）`);
        if (blockers.length) {
          confirmDialog('删除货位', `货位「<b>${p.name}</b>」：<br>${blockers.join('<br>')}<br><br>确定删除？操作不可恢复；如需保留单据关联，请先改绑其他库点。`, async () => {
            try { await api.positionDelete(p.id, { force: true }); toast('货位已删除（库存已清零、相关引用已解除）'); render(); }
            catch (e) { toast('删除失败：' + e.message, 'err'); }
          }, '清空并删除');
        } else {
          confirmDialog('删除货位', `确定删除货位「${p.name}」吗？操作不可恢复。`, async () => {
            try { await api.positionDelete(p.id); toast('货位已删除'); render(); }
            catch (e) { toast('删除失败：' + e.message, 'err'); }
          }, '确认删除');
        }
      });
      document.querySelectorAll('[data-close]').forEach((b) => b.onclick = async () => {
        const p = positions.find((x) => x.id === b.dataset.close);
        confirmDialog('结束货位', `确定结束货位「<b>${p.name}</b>」吗？<br>结束后该货位将<b>不再出现在收购 / 出库登记的货位选择</b>中（库存与历史数据保留，可随时「重新启用」）。`, async () => {
          try { await api.positionClose(p.id, true); toast('货位已结束', 'ok'); render(); }
          catch (e) { toast('操作失败：' + e.message, 'err'); }
        }, '结束货位');
      });
      document.querySelectorAll('[data-reopen]').forEach((b) => b.onclick = async () => {
        const p = positions.find((x) => x.id === b.dataset.reopen);
        try { await api.positionClose(p.id, false); toast('货位已重新启用'); render(); }
        catch (e) { toast('操作失败：' + e.message, 'err'); }
      });
      document.querySelectorAll('[data-cap]').forEach((b) => b.onclick = () => {
        const pid = b.dataset.cap;
        const tb = b.closest('tbody');
        const row = tb && tb.querySelector('[data-caprow="' + pid + '"]');
        if (!row) return;
        const open = row.hasAttribute('hidden');
        if (open) { row.removeAttribute('hidden'); b.classList.add('open'); b.setAttribute('aria-expanded', 'true'); }
        else { row.setAttribute('hidden', ''); b.classList.remove('open'); b.setAttribute('aria-expanded', 'false'); }
      });
    }

    root.querySelector('#btnAddPos').onclick = () => posModal(null, render);
    render();
  }

  /* ============================================================
   * 客户管理（售粮人 / 购粮单位档案 + 交易汇总）
   * ============================================================ */
  async function pageCustomer(root) {
    root.innerHTML = `
      <div class="page">
        <div class="page-head">
          <div>
            <div class="page-title"><span class="ico">${icon('users', 18)}</span>客户管理</div>
            <div class="page-desc">售粮人与购粮单位档案，自动汇总往来交易与待支付金额</div>
          </div>
          <div class="page-actions">
            <button class="btn btn-primary" id="btnAddCu">${icon('plus', 14)} 新增客户</button>
          </div>
        </div>
        <div class="kpi-grid" id="cuKpi" style="grid-template-columns:repeat(5,1fr);margin-bottom:14px"></div>        <div class="card">
          <div class="panel-head">
            <div class="panel-title">客户档案 <span class="tag" id="cuCnt"></span></div>
            <div class="fc-search" style="min-width:200px">${icon('search', 14)}<input id="cuKw" placeholder="搜索客户名称 / 电话"></div>
          </div>
            <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th>客户名称</th><th>类型</th><th>联系电话</th><th class="num">采购(吨)</th><th class="num">采购金额(元)</th><th class="num">销售(吨)</th><th class="num">销售金额(元)</th><th class="num">预付余额(元)</th><th class="num">待支付(元)</th><th style="width:200px">操作</th></tr></thead>
            <tbody id="cuBody"></tbody>
          </table></div>
        </div>
      </div>`;

    async function render() {
      const stats = await api.customerStats();
      const kw = (root.querySelector('#cuKw').value || '').trim();
      const shown = kw ? stats.filter((c) => c.name.includes(kw) || (c.phone || '').includes(kw)) : stats;
      root.querySelector('#cuCnt').textContent = `共 ${shown.length} 位`;
      // KPI
      const sellers = stats.filter((c) => c.type === 'seller').length;
      const buyers = stats.filter((c) => c.type === 'buyer').length;
      const totalUnpaid = stats.reduce((a, c) => a + c.unpaid, 0);
      const totalAdvance = stats.reduce((a, c) => a + (c.advance || 0), 0);
      root.querySelector('#cuKpi').innerHTML = [
        { cls: 'k-indigo', label: '客户总数', value: fmt.int(stats.length), unit: '位', trend: `售粮人 ${sellers} · 购粮单位 ${buyers}` },
        { cls: 'k-green', label: '累计采购', value: fmt.num(stats.reduce((a, c) => a + c.inTons, 0), 1), unit: '吨', trend: `金额 ${fmt.money(stats.reduce((a, c) => a + c.inAmt, 0))} · ${stats.reduce((a, c) => a + c.inCount, 0)} 笔` },
        { cls: 'k-blue', label: '累计销售', value: fmt.num(stats.reduce((a, c) => a + c.outTons, 0), 1), unit: '吨', trend: `金额 ${fmt.money(stats.reduce((a, c) => a + c.outAmt, 0))} · ${stats.reduce((a, c) => a + c.outCount, 0)} 笔` },
        { cls: totalAdvance > 0.009 ? 'k-amber' : 'k-gray', label: '预付余额合计', value: fmt.money(totalAdvance), unit: '元', trend: totalAdvance > 0.009 ? '已打预付 / 预收，可抵扣后续到车' : '暂无预付' },
        { cls: totalUnpaid > 0 ? 'k-rose' : 'k-green', label: '待支付合计', value: fmt.money(totalUnpaid), unit: '元', trend: totalUnpaid > 0 ? '存在未收款/未付款结算单' : '全部已结清' }
      ].map((k) => `
        <div class="kpi ${k.cls}">
          <div class="k-label">${k.label}</div>
          <div><span class="k-value">${k.value}</span><span class="k-unit">${k.unit}</span></div>
          <div class="k-trend">${k.trend}</div>
        </div>`).join('');
      // 表格
      root.querySelector('#cuBody').innerHTML = shown.map((c) => {
        return `<tr>
          <td><b>${c.name}</b>${c.regDate ? `<div style="font-size:11.5px;color:var(--text-3)">建档 ${c.regDate}</div>` : ''}${c.remark ? `<div style="font-size:11.5px;color:var(--text-3)">${c.remark}</div>` : ''}</td>
          <td><span class="badge ${c.type === 'seller' ? 'b-orange' : 'b-blue'}">${c.type === 'seller' ? '售粮人' : '购粮单位'}</span></td>
          <td class="num">${c.phone || '-'}</td>
          <td class="num">${c.inTons ? fmt.num(c.inTons, 1) : '-'}</td>
          <td class="num">${c.inAmt ? fmt.money(c.inAmt) : '-'}</td>
          <td class="num">${c.outTons ? fmt.num(c.outTons, 1) : '-'}</td>
          <td class="num">${c.outAmt ? fmt.money(c.outAmt) : '-'}</td>
          <td class="num" style="font-weight:700;color:${c.advance > 0.009 ? 'var(--amber, #d97706)' : 'var(--text-3)'}">${c.advance > 0.009 ? fmt.money(c.advance) : '—'}</td>
          <td class="num" style="font-weight:700;color:${c.unpaid > 0 ? 'var(--red)' : 'var(--text-3)'}">${c.unpaid ? fmt.money(c.unpaid) : '—'}</td>
          <td>
            <button class="btn-link" data-settle="${c.id}">结账</button>
            <button class="btn-link" data-prepay="${c.id}">预付</button>
            <button class="btn-link" data-draw="${c.id}" ${c.advance > 0.009 ? '' : 'disabled style="opacity:.4;cursor:default"'}>抵扣</button>
            <button class="btn-link" data-edit="${c.id}">编辑</button>
          </td>
        </tr>`;
      }).join('') || '<tr><td colspan="10" class="empty">暂无客户，点击右上角「新增客户」</td></tr>';
      root.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => {
        const c = stats.find((x) => x.id === b.dataset.edit);
        cuModal(c, render);
      });
      root.querySelectorAll('[data-del]').forEach((b) => b.onclick = () => {
        const c = stats.find((x) => x.id === b.dataset.del);
        confirmDialog('删除客户', `确定删除客户「<b>${c.name}</b>」吗？已被出入库单据引用的客户无法删除。`, async () => {
          try { await api.customerDelete(c.id); toast('客户已删除'); render(); }
          catch (e) { toast('删除失败：' + e.message, 'err'); }
        }, '确认删除');
      });
      // 按客户结账：一笔款项分摊到该客户所有未结清单据，余款转预付
      root.querySelectorAll('[data-settle]').forEach((b) => b.onclick = () => {
        const c = stats.find((x) => x.id === b.dataset.settle);
        cuSettleModal(c, render);
      });
      // 登记预付 / 预收
      root.querySelectorAll('[data-prepay]').forEach((b) => b.onclick = () => {
        const c = stats.find((x) => x.id === b.dataset.prepay);
        cuPrepayModal(c, render);
      });
      // 用预付余额抵扣该客户未结清单据
      root.querySelectorAll('[data-draw]').forEach((b) => b.onclick = () => {
        const c = stats.find((x) => x.id === b.dataset.draw);
        if (!(c.advance > 0.009)) return;
        confirmDialog('预付抵扣', `确定将「<b>${c.name}</b>」的预付余额 <b>${fmt.money(c.advance)}</b> 元按时间从早到晚抵扣其所有未结清单据吗？（抵扣不产生新的现金流水，已计入打预付时）`, async () => {
          try {
            const r = await api.customerDrawAdvance(c.id, `预付抵扣·${c.name}`);
            toast(`已用预付抵扣 ${r.applied.length} 单，消耗 ${fmt.money(r.usedAdvance)} 元，剩余预付 ${fmt.money(r.advance)} 元`, 'ok');
            render();
          } catch (e) { toast('抵扣失败：' + e.message, 'err'); }
        }, '确认抵扣');
      });
    }

    /* ---------- 按客户结账 ---------- */
    function cuSettleModal(cu, onDone) {
      const m = modal({
        title: `按客户结账 · ${cu.name}`, icon: 'money',
        body: `<div class="form-grid">
          <div class="form-item full"><label>客户</label><input value="${cu.name}（${cu.type === 'seller' ? '售粮人·我方付款' : '购粮单位·对方付款'}）" disabled></div>
          <div class="form-item"><label>当前预付余额(元)</label><input value="${fmt.money(cu.advance || 0)}" disabled></div>
          <div class="form-item"><label>当前待支付(元)</label><input value="${fmt.money(cu.unpaid || 0)}" disabled></div>
          <div class="form-item full"><label>本次结账金额(元)<span class="req">*</span></label><input name="amount" type="number" step="0.01" min="0.01" placeholder="输入一笔总款，系统自动分摊到各未结清单据"></div>
          <div class="form-item full"><label>备注</label><input name="note" placeholder="选填，如 一起付两车 / 部分付款"></div>
        </div>
        <div style="margin-top:8px;font-size:12px;color:var(--text-3)">规则：按单据时间从早到晚逐笔抵扣；若结账金额大于所有欠款，<b>余款自动转为预付余额</b>，后续到车可继续抵扣。</div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">确认结账</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          let busy = false;   // 防重复提交
          f.querySelector('[data-a="s"]').onclick = async () => {
            if (busy) return;
            const okBtn = f.querySelector('[data-a="s"]');
            const oldTxt = okBtn ? okBtn.textContent : '';
            busy = true;
            if (okBtn) { okBtn.disabled = true; okBtn.textContent = '结账中…'; }
            const d = formData(m.body);
            try {
              const amt = +d.amount;
              if (!amt || amt <= 0) throw new Error('请填写有效的结账金额');
              const r = await api.customerSettle(cu.id, amt, d.note);
              const parts = [`已分摊 ${r.applied.length} 张单据，合计 ${fmt.money(r.appliedSum)} 元`];
              if (r.toAdvance > 0.009) parts.push(`余款 ${fmt.money(r.toAdvance)} 元已转预付`);
              m.close(); toast(parts.join('；'), 'ok'); onDone && onDone();
            } catch (e) {
              busy = false;
              if (okBtn) { okBtn.disabled = false; okBtn.textContent = oldTxt; }
              toast('结账失败：' + e.message, 'err');
            }
          };
          return f;
        })()
      });
      return m;
    }

    /* ---------- 登记预付 / 预收 ---------- */
    function cuPrepayModal(cu, onDone) {
      const isSeller = cu.type === 'seller';
      const m = modal({
        title: `登记预付 · ${cu.name}`, icon: 'money',
        body: `<div class="form-grid">
          <div class="form-item full"><label>客户</label><input value="${cu.name}（${isSeller ? '售粮人 · 我方打预付给TA' : '购粮单位 · 对方打预收给我方'}）" disabled></div>
          <div class="form-item full"><label>当前预付余额(元)</label><input value="${fmt.money(cu.advance || 0)}" disabled></div>
          <div class="form-item full"><label>${isSeller ? '本次预付金额(元)' : '本次预收金额(元)'}<span class="req">*</span></label><input name="amount" type="number" step="0.01" placeholder="正数=打预付；负数=退回预付（最低退到0）"></div>
          <div class="form-item full"><label>备注</label><input name="note" placeholder="选填，如 一个库先打款 / 订金"></div>
        </div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">确认登记</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          let busy = false;   // 防重复提交
          f.querySelector('[data-a="s"]').onclick = async () => {
            if (busy) return;
            const okBtn = f.querySelector('[data-a="s"]');
            const oldTxt = okBtn ? okBtn.textContent : '';
            busy = true;
            if (okBtn) { okBtn.disabled = true; okBtn.textContent = '处理中…'; }
            const d = formData(m.body);
            try {
              const amt = +d.amount;
              if (!amt) throw new Error('请填写有效的预付金额');
              const r = await api.customerPrepay(cu.id, amt, d.note);
              m.close(); toast(`预付余额已更新为 ${fmt.money(r.advance)} 元`, 'ok'); onDone && onDone();
            } catch (e) {
              busy = false;
              if (okBtn) { okBtn.disabled = false; okBtn.textContent = oldTxt; }
              toast('登记失败：' + e.message, 'err');
            }
          };
          return f;
        })()
      });
      return m;
    }

    /* ---------- 新增 / 编辑客户 ---------- */
    function cuModal(cu, onDone) {
      const editing = !!cu;
      // 建档日期：新建默认今天，编辑回显原建档日期（补录老客户档案在此修正）
      const cdstr = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const regVal = editing ? (cu.regDate || '') : cdstr(new Date());
      const m = modal({
        title: editing ? `编辑客户 · ${cu.name}` : '新增客户', icon: 'users',
        body: `<div class="form-grid">
          <div class="form-item"><label>客户名称<span class="req">*</span></label><input name="name" value="${editing ? cu.name : ''}" placeholder="售粮人姓名或单位名称"></div>
          <div class="form-item"><label>客户类型</label>
            <select name="type">
              <option value="seller" ${editing && cu.type === 'seller' ? 'selected' : ''}>售粮人（收购对象）</option>
              <option value="buyer" ${editing && cu.type === 'buyer' ? 'selected' : ''}>购粮单位（销售对象）</option>
            </select></div>
          <div class="form-item"><label>联系电话</label><input name="phone" value="${editing ? (cu.phone || '') : ''}" placeholder="选填"></div>
          <div class="form-item"><label>建档日期</label><input name="regDate" type="date" value="${regVal}"></div>
          <div class="form-item full"><label>备注</label><input name="remark" value="${editing ? (cu.remark || '') : ''}" placeholder="选填，如 常来东区 / 月结"></div>
        </div>
        <div style="margin-top:10px;font-size:12px;color:var(--text-3)">「建档日期」默认今天，补录老客户档案在此修改。</div>`,
        foot: (() => {
          const f = document.createElement('div');
          f.innerHTML = `<button class="btn btn-ghost" data-a="c">取消</button><button class="btn btn-primary" data-a="s">${editing ? '保存修改' : '创建客户'}</button>`;
          f.querySelector('[data-a="c"]').onclick = () => m.close();
          f.querySelector('[data-a="s"]').onclick = async () => {
            const d = formData(m.body);
            const newName = (d.name || '').trim();
            try {
              await api.customerSave({ id: editing ? cu.id : '', ...d });
              m.close(); toast(editing ? '客户已更新' : '客户已创建'); onDone && onDone();
            } catch (e) {
              // 编辑时改名落到已存在同名客户 → 提示是否同一人，是则合并数据
              if (editing && e.message === '已存在同名客户' && newName) {
                const target = (await api.customers()).find((x) => x.name === newName && x.id !== cu.id);
                if (target) {
                  confirmDialog('是否为同一人？',
                    `客户「<b>${newName}</b>」已存在。若「<b>${cu.name}</b>」与其为同一人，可将其全部历史单据（收购 / 销售 / 预付往来）并入「${newName}」，并删除「${cu.name}」。`,
                    async () => {
                      try {
                        const r = await api.customerMerge(cu.id, target.id);
                        m.close();
                        toast(`已合并：${r.movedInbound} 笔收购、${r.movedOutbound} 笔销售、${r.movedPrepay} 笔预付并入「${newName}」`, 'ok');
                        onDone && onDone();
                      } catch (err) { toast('合并失败：' + err.message, 'err'); }
                    }, '确认合并');
                  return;
                }
              }
              toast('保存失败：' + e.message, 'err');
            }
          };
          return f;
        })()
      });
      return m;
    }

    root.querySelector('#btnAddCu').onclick = () => cuModal(null, render);
    root.querySelector('#cuKw').oninput = render;
    render();
  }

  window.pages = window.pages || {};
  window.pages.inbound = pageInbound;
  window.pages.outbound = pageOutbound;
  window.pages.warehouse = pageWarehouse;
  window.pages.customer = pageCustomer;
})(window);
