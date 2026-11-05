/* ============================================================
 * charts.js — 纯 SVG 图表（无外部依赖，国内网络可直接访问）
 *  lineChart / barChart / donutChart / progressBar
 * ============================================================ */
(function (window) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  let tooltipEl = null;
  function tip() {
    if (!tooltipEl) {
      tooltipEl = document.createElement('div');
      tooltipEl.className = 'tooltip-box';
      document.body.appendChild(tooltipEl);
    }
    return tooltipEl;
  }
  function showTip(html, x, y) {
    const t = tip();
    t.innerHTML = html;
    t.style.left = x + 'px';
    t.style.top = y + 'px';
    t.classList.add('show');
  }
  function hideTip() { tip().classList.remove('show'); }

  function el(tag, attrs) {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    return n;
  }
  // 数值友好刻度
  function niceTicks(min, max, count) {
    if (min === max) { min -= 1; max += 1; }
    const span = max - min;
    const step0 = span / (count - 1);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const norm = step0 / mag;
    const step = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    const start = Math.floor(min / step) * step;
    const ticks = [];
    for (let v = start; v <= max + step * 0.5; v += step) ticks.push(Math.round(v * 1000) / 1000);
    return ticks;
  }

  /* ------------------------------------------------------------
   * 折线图：{ labels, series:[{name,color,data}], unit, height }
   * ------------------------------------------------------------ */
  function lineChart(container, cfg) {
    container.innerHTML = '';
    const W = container.clientWidth || 640;
    const H = cfg.height || 240;
    const P = { l: 46, r: 14, t: 14, b: 30 };
    const iw = W - P.l - P.r, ih = H - P.t - P.b;
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });

    // 只按「可见」序列的有效值计算量程，避免被隐藏项/空值拉偏
    const vis = cfg.series.filter((s) => !s.hidden);
    const all = vis.flatMap((s) => s.data).filter((v) => v != null && isFinite(v));
    if (!all.length) {
      container.innerHTML = '<div style="padding:18px;text-align:center;color:var(--text-3)">暂无可绘制的数据</div>';
      return;
    }
    const min = Math.min(...all), max = Math.max(...all);
    const ticks = niceTicks(min, max, 5);
    const yMin = ticks[0], yMax = ticks[ticks.length - 1];
    const x = (i) => P.l + (cfg.labels.length === 1 ? iw / 2 : (i / (cfg.labels.length - 1)) * iw);
    const y = (v) => P.t + ih - ((v - yMin) / (yMax - yMin || 1)) * ih;

    // 网格 + Y 轴刻度
    ticks.forEach((t) => {
      svg.appendChild(el('line', { x1: P.l, x2: W - P.r, y1: y(t), y2: y(t), class: 'grid-line' }));
      const txt = el('text', { x: P.l - 8, y: y(t) + 3.5, 'text-anchor': 'end', class: 'axis-text' });
      txt.textContent = t >= 10000 ? (t / 10000).toFixed(1) + 'w' : t;
      svg.appendChild(txt);
    });
    // X 轴标签（自动稀疏）
    const step = Math.max(1, Math.ceil(cfg.labels.length / 8));
    cfg.labels.forEach((lb, i) => {
      if (i % step !== 0 && i !== cfg.labels.length - 1) return;
      const txt = el('text', { x: x(i), y: H - 8, 'text-anchor': 'middle', class: 'axis-text' });
      txt.textContent = lb;
      svg.appendChild(txt);
    });

    const many = cfg.series.length > 6;
    // 只有 1 个数据点时也能看见
    const single = cfg.labels.length <= 1;
    cfg.series.forEach((s) => {
      if (s.hidden) return;
      // 按 null 切段：缺失日期处断开，不画虚假连线
      const segs = [];
      let cur = [];
      s.data.forEach((v, i) => {
        if (v == null || !isFinite(v)) { if (cur.length) segs.push(cur); cur = []; return; }
        cur.push(`${x(i)},${y(v)}`);
      });
      if (cur.length) segs.push(cur);

      // 面积渐变：多序列时不画面积，避免互相遮挡
      if (cfg.area !== false && !many && segs.length === 1) {
        const gid = 'g_' + Math.random().toString(36).slice(2, 8);
        const defs = el('defs', {});
        const lg = el('linearGradient', { id: gid, x1: '0', y1: '0', x2: '0', y2: '1' });
        lg.appendChild(el('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': 0.28 }));
        lg.appendChild(el('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0.02 }));
        defs.appendChild(lg); svg.appendChild(defs);
        svg.appendChild(el('polygon', {
          points: `${P.l},${P.t + ih} ${segs[0].join(' ')} ${W - P.r},${P.t + ih}`,
          fill: `url(#${gid})`
        }));
      }
      segs.forEach((pts) => {
        if (pts.length > 1) {
          svg.appendChild(el('polyline', {
            points: pts.join(' '), fill: 'none', stroke: s.color, 'stroke-width': many ? 1.8 : 2.2,
            'stroke-linejoin': 'round', 'stroke-linecap': 'round'
          }));
        }
      });
      // 数据点（仅视觉，hover 由下方覆盖层统一承接）
      s.data.forEach((v, i) => {
        if (v == null || !isFinite(v)) return;
        const cx = x(i), cy = y(v);
        svg.appendChild(el('circle', { cx, cy, r: many ? 2.4 : 3.2, fill: '#fff', stroke: s.color, 'stroke-width': many ? 1.4 : 2 }));
      });
    });

    // 透明覆盖层承接 hover：按最近 x 索引显示该列所有可见序列的值。
    // （比单点透明热区更稳——部分浏览器不会对 fill:transparent 触发指针事件，导致 tooltip 不显示）
    if (cfg.series.length && cfg.labels.length) {
      const overlay = el('rect', { x: P.l, y: P.t, width: iw, height: ih, fill: 'transparent', style: 'cursor:crosshair;pointer-events:all' });
      overlay.addEventListener('mousemove', (ev) => {
        const rct = svg.getBoundingClientRect();
        if (!rct.width) return;
        const sx = (ev.clientX - rct.left) / rct.width * W; // 屏幕坐标 → viewBox 坐标（处理缩放）
        let idx = 0, best = Infinity;
        for (let i = 0; i < cfg.labels.length; i++) { const d = Math.abs(x(i) - sx); if (d < best) { best = d; idx = i; } }
        const rows = cfg.series.filter((s) => !s.hidden).map((s) => {
          const v = s.data[idx];
          if (v == null || !isFinite(v)) return `<div style="white-space:nowrap"><span style="color:${s.color}">●</span> ${s.name}：—</div>`;
          return `<div style="white-space:nowrap"><span style="color:${s.color}">●</span> ${s.name}：<b>${v}${cfg.unit || ''}</b></div>`;
        }).join('');
        showTip(`<div style="margin-bottom:3px;font-weight:600">${cfg.labels[idx]}</div>${rows}`, ev.clientX, ev.clientY);
      });
      overlay.addEventListener('mouseleave', hideTip);
      svg.appendChild(overlay);
    }

    container.appendChild(svg);

    // 图例：可点击隐藏/显示某条序列
    if (cfg.legend !== false && cfg.series.length) {
      const box = document.createElement('div');
      box.style.cssText = 'display:flex;flex-wrap:wrap;gap:4px 10px;margin-top:8px;max-height:120px;overflow-y:auto';
      cfg.series.forEach((s) => {
        const it = document.createElement('span');
        it.title = s.hidden ? '点击显示' : '点击隐藏';
        it.style.cssText = 'display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--text-2);white-space:nowrap;cursor:pointer;user-select:none'
          + (s.hidden ? ';opacity:.38;text-decoration:line-through' : '');
        const i = document.createElement('i');
        i.style.cssText = `width:11px;height:3px;border-radius:2px;background:${s.color};display:inline-block;flex-shrink:0`;
        it.appendChild(i);
        it.appendChild(document.createTextNode(s.name));
        if (cfg.onToggle) it.onclick = () => cfg.onToggle(s.name);
        box.appendChild(it);
      });
      container.appendChild(box);
    }
  }

  /* ------------------------------------------------------------
   * 水平柱状图：{ items:[{label,value,color}], unit, max }
   * ------------------------------------------------------------ */
  function barChart(container, cfg) {
    container.innerHTML = '';
    const W = container.clientWidth || 420;
    const rowH = 34, P = { l: 78, r: 56, t: 6, b: 6 };
    const H = P.t + P.b + cfg.items.length * rowH;
    const max = cfg.max || Math.max(...cfg.items.map((i) => i.value), 1);
    const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart-svg' });
    const bw = W - P.l - P.r;

    cfg.items.forEach((it, idx) => {
      const cy = P.t + idx * rowH + rowH / 2;
      const w = Math.max(2, (it.value / max) * bw);
      const label = el('text', { x: P.l - 8, y: cy + 4, 'text-anchor': 'end', class: 'axis-text', 'font-size': 11 });
      label.textContent = it.label.length > 6 ? it.label.slice(0, 6) + '…' : it.label;
      label.style.fill = '#475569';
      svg.appendChild(label);

      const track = el('rect', { x: P.l, y: cy - 8, width: bw, height: 16, rx: 8, fill: '#f1f5f9' });
      svg.appendChild(track);
      const bar = el('rect', { x: P.l, y: cy - 8, width: w, height: 16, rx: 8, fill: it.color, style: 'cursor:pointer;transition:width .4s' });
      bar.addEventListener('mouseenter', (ev) => showTip(`${it.label}<br>${cfg.tipLabel || '库存'} <b>${it.value}</b> ${cfg.unit || ''}`, ev.clientX, ev.clientY));
      bar.addEventListener('mouseleave', hideTip);
      svg.appendChild(bar);

      const val = el('text', { x: P.l + bw + 6, y: cy + 4, class: 'axis-text', 'font-size': 11 });
      val.textContent = it.value + (cfg.unit || '');
      val.style.fill = '#334155';
      val.style['font-weight'] = 600;
      svg.appendChild(val);
    });
    container.appendChild(svg);
  }

  /* ------------------------------------------------------------
   * 环形图：{ items:[{label,value,color}], unit, centerLabel }
   * ------------------------------------------------------------ */
  function donutChart(container, cfg) {
    container.innerHTML = '';
    const S = 190, cx = S / 2, cy = S / 2, r = 72, ir = 46;
    const total = cfg.items.reduce((s, i) => s + i.value, 0) || 1;
    const svg = el('svg', { viewBox: `0 0 ${S} ${S}`, class: 'chart-svg', style: 'max-width:220px;margin:0 auto;display:block' });
    let angle = -Math.PI / 2;

    cfg.items.forEach((it) => {
      const frac = it.value / total;
      const a2 = angle + frac * Math.PI * 2;
      const large = frac > 0.5 ? 1 : 0;
      const x1 = cx + r * Math.cos(angle), y1 = cy + r * Math.sin(angle);
      const x2 = cx + r * Math.cos(a2), y2 = cy + r * Math.sin(a2);
      const x3 = cx + ir * Math.cos(a2), y3 = cy + ir * Math.sin(a2);
      const x4 = cx + ir * Math.cos(angle), y4 = cy + ir * Math.sin(angle);
      const path = el('path', {
        d: `M${x1},${y1} A${r},${r} 0 ${large} 1 ${x2},${y2} L${x3},${y3} A${ir},${ir} 0 ${large} 0 ${x4},${y4} Z`,
        fill: it.color, style: 'cursor:pointer;transition:opacity .15s'
      });
      path.addEventListener('mouseenter', (ev) => showTip(`${it.label}<br>${it.value} ${cfg.unit || ''}（${(frac * 100).toFixed(1)}%）`, ev.clientX, ev.clientY));
      path.addEventListener('mouseleave', hideTip);
      path.addEventListener('mouseenter', () => path.style.opacity = 0.82);
      path.addEventListener('mouseleave', () => path.style.opacity = 1);
      svg.appendChild(path);
      angle = a2;
    });

    const t1 = el('text', { x: cx, y: cy - 2, 'text-anchor': 'middle', class: 'donut-center' });
    t1.textContent = cfg.centerLabel || total;
    const t2 = el('text', { x: cx, y: cy + 15, 'text-anchor': 'middle', class: 'axis-text' });
    t2.textContent = cfg.centerSub || (cfg.unit || '');
    svg.appendChild(t1); svg.appendChild(t2);
    container.appendChild(svg);
  }

  window.charts = { lineChart, barChart, donutChart };
})(window);
