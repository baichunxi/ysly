/* ============================================================
 * ui.js — 通用 UI 助手：图标 / 模态框 / 轻提示 / 格式化
 * ============================================================ */
(function (window) {
  'use strict';

  /* ---------- 内联 SVG 图标 ---------- */
  const P = {
    grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
    in: '<path d="M12 3v12m0 0l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/>',
    out: '<path d="M12 13V3m0 10l-4-4m4 4l4-4"/><path d="M4 17v2a2 2 0 002 2h12a2 2 0 002-2v-2"/>',
    card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6 15h4"/>',
    warehouse: '<path d="M3 10l9-6 9 6"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/>',
    price: '<path d="M12 2v20M17 6.5c0-1.9-2.2-3-5-3s-5 1.1-5 3 2.2 3 5 3 5 1.1 5 3-2.2 3-5 3-5-1.1-5-3"/>',
    calc: '<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path d="M8 6.5h8M8 11h2M12 11h2M16 11h.01M8 15h2M12 15h2M16 15h.01M8 19h6"/>',
    camera: '<path d="M23 7l-7 5 7 5V7z"/><rect x="1" y="5" width="15" height="14" rx="2.5"/>',
    plate: '<path d="M5 16L3 8h18l-2 8"/><path d="M3 8h18M6.5 16v2M17.5 16v2"/><circle cx="7.5" cy="12" r="1.2"/><circle cx="16.5" cy="12" r="1.2"/>',
    chart: '<path d="M3 3v18h18"/><path d="M7 14l4-4 3 3 5-6"/>',
    trend: '<path d="M3 17l5.5-5.5 3.5 3.5L21 6"/><path d="M15 6h6v6"/>',
    gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 00.33 1.82l.06.06a2 2 0 11-2.83 2.83l-.06-.06a1.65 1.65 0 00-1.82-.33 1.65 1.65 0 00-1 1.51V21a2 2 0 11-4 0v-.09a1.65 1.65 0 00-1-1.51 1.65 1.65 0 00-1.82.33l-.06.06a2 2 0 11-2.83-2.83l.06-.06a1.65 1.65 0 00.33-1.82 1.65 1.65 0 00-1.51-1H3a2 2 0 110-4h.09a1.65 1.65 0 001.51-1 1.65 1.65 0 00-.33-1.82l-.06-.06a2 2 0 112.83-2.83l.06.06a1.65 1.65 0 001.82.33h.09a1.65 1.65 0 001-1.51V3a2 2 0 114 0v.09a1.65 1.65 0 001 1.51h.09a1.65 1.65 0 001.82-.33l.06-.06a2 2 0 112.83 2.83l-.06.06a1.65 1.65 0 00-.33 1.82v.09a1.65 1.65 0 001.51 1H21a2 2 0 110 4h-.09a1.65 1.65 0 00-1.51 1z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.3-4.3"/>',
    download: '<path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><path d="M7 10l5 5 5-5M12 15V3"/>',
    check: '<path d="M20 6L9 17l-5-5"/>',
    x: '<path d="M18 6L6 18M6 6l12 12"/>',
    warn: '<path d="M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/><path d="M12 9v4M12 17h.01"/>',
    refresh: '<path d="M23 4v6h-6"/><path d="M1 20v-6h6"/><path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15"/>',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/>',
    edit: '<path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.12 2.12 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>',
    trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6"/><path d="M8 6V4a2 2 0 012-2h4a2 2 0 012 2v2"/>',
    truck: '<rect x="1" y="6" width="13" height="9" rx="1"/><path d="M14 9h4l3 3.5V15h-7"/><circle cx="5.5" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/>',
    coin: '<circle cx="12" cy="12" r="9"/><path d="M12 7v10M9.5 9.5h5M9.5 14.5h5"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    file: '<path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><path d="M14 2v6h6M9 13h6M9 17h6"/>',
    db: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/>',
    power: '<path d="M18.36 6.64a9 9 0 11-12.73 0"/><path d="M12 2v10"/>',
    flame: '<path d="M12 2c.6 3.8 3.8 5.3 3.8 9.1a3.8 3.8 0 01-7.6 0c0-1.9.9-3.3 1.9-4.7.4 1.9 1.4 2.4 1.9 2.9.3-2.4-.5-4.7 0-7.3z"/>',
    bell: '<path d="M18 8a6 6 0 10-12 0c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/>',
    door: '<rect x="5" y="3" width="14" height="18" rx="1.5"/><circle cx="15.5" cy="12" r="1"/>',
    queue: '<rect x="3" y="4" width="4.5" height="16" rx="1"/><rect x="9.75" y="4" width="4.5" height="16" rx="1"/><path d="M17.5 4v16M20.5 8v8"/>',
    users: '<path d="M17 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 00-3-3.87"/><path d="M16 3.13a4 4 0 010 7.75"/>',
    swap: '<path d="M4 8h13l-3-3M20 16H7l3 3"/>'
  };
  function icon(name, size = 16, sw = 2) {
    return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round">${P[name] || P.grid}</svg>`;
  }

  /* ---------- 轻提示 ---------- */
  function toast(msg, type = 'ok') {
    const root = document.getElementById('toastRoot');
    const marks = { ok: '✓', err: '✕', info: 'i', warn: '!' };
    const d = document.createElement('div');
    d.className = `toast ${type}`;
    d.innerHTML = `<span class="t-ico">${marks[type] || '✓'}</span><span>${msg}</span>`;
    root.appendChild(d);
    setTimeout(() => { d.classList.add('out'); setTimeout(() => d.remove(), 350); }, 2600);
  }

  /* ---------- 模态框 ---------- */
  function modal({ title, icon: ic, body, wide, foot, onClose }) {
    const root = document.getElementById('modalRoot');
    const mask = document.createElement('div');
    mask.className = 'modal-mask';
    mask.innerHTML = `
      <div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
        <div class="modal-head">
          <div class="modal-title">${ic ? icon(ic, 18) : ''}${title}</div>
          <button class="modal-close" aria-label="关闭">✕</button>
        </div>
        <div class="modal-body"></div>
        ${foot ? '<div class="modal-foot"></div>' : ''}
      </div>`;
    const bodyEl = mask.querySelector('.modal-body');
    if (typeof body === 'string') bodyEl.innerHTML = body;
    else if (body) bodyEl.appendChild(body);

    let footApi = null;
    if (foot) {
      const footEl = mask.querySelector('.modal-foot');
      footEl.appendChild(foot);
      footApi = footEl;
    }
    const close = () => { mask.remove(); onClose && onClose(); };
    mask.querySelector('.modal-close').addEventListener('click', close);
    mask.addEventListener('mousedown', (e) => { if (e.target === mask) close(); });
    document.addEventListener('keydown', function esc(e) {
      if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); }
    });
    root.appendChild(mask);
    const first = bodyEl.querySelector('input,select,textarea');
    if (first) setTimeout(() => first.focus(), 60);
    return { el: mask, body: bodyEl, foot: footApi, close };
  }

  function confirmDialog(title, text, onOk, okText = '确认', onCancel) {
    let answered = false;
    const m = modal({
      title, icon: 'warn',
      body: `<p style="font-size:13.5px;color:var(--text-2);line-height:1.7">${text}</p>`,
      foot: (() => {
        const f = document.createElement('div');
        f.style.cssText = 'display:flex;gap:10px';
        f.innerHTML = `<button class="btn btn-ghost" data-a="cancel">取消</button><button class="btn btn-primary" data-a="ok">${okText}</button>`;
        f.querySelector('[data-a="cancel"]').onclick = () => { answered = true; m.close(); onCancel && onCancel(); };
        f.querySelector('[data-a="ok"]').onclick = () => { answered = true; m.close(); onOk && onOk(); };
        return f;
      })(),
      // 点右上角关闭等同于取消
      onClose: () => { if (!answered) { answered = true; onCancel && onCancel(); } }
    });
    return m;
  }

  /* ---------- 格式化 ---------- */
  const fmt = {
    num: (v, d = 2) => (v == null || isNaN(v) ? '-' : (+v).toLocaleString('zh-CN', { minimumFractionDigits: d, maximumFractionDigits: d })),
    int: (v) => (v == null || isNaN(v) ? '-' : (+v).toLocaleString('zh-CN')),
    ton: (v) => fmt.num(v, 2) + ' 吨',
    money: (v) => '¥' + fmt.num(v, 2),
    wan: (v) => fmt.num((v || 0) / 10000, 2) + ' 万元',
    dt: (t) => t || '-'
  };

  /* ---------- 表单读取 ---------- */
  function formData(container) {
    const o = {};
    container.querySelectorAll('input,select,textarea').forEach((n) => {
      if (!n.name) return;
      o[n.name] = n.type === 'number' ? (n.value === '' ? '' : +n.value) : n.value.trim();
    });
    return o;
  }

  /* ---------- CSV 导出 ---------- */
  function exportCSV(filename, rows) {
    const csv = '\uFEFF' + rows.map((r) => r.map((c) => `"${String(c == null ? '' : c).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  window.ui = { icon, toast, modal, confirmDialog, fmt, formData, exportCSV };
})(window);
