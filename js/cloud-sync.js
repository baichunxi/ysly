/* ============================================================
 * cloud-sync.js — 云端数据同步（Supabase 版 · 免登录单人）
 * ------------------------------------------------------------
 * 目标：单据 / 货位 / 库存 / 客户 / 合同数据存到 Supabase，
 *       换设备、换浏览器、清缓存都不丢；数据库完全归你所有。
 * 实现：登录后每个实例一行 JSONB 快照（表 workbench_state，
 *       RLS 保证只允许读写这一行；免登录单人版用固定 id）。
 * 未配置 / 网络不通 / 表不存在时退回本地模式，页面照常可用。
 *
 * 配置见 js/config.js；建表见 supabase-schema.sql。
 * 对外接口与旧版 WorkBuddy 云服务版完全一致，store.js / app.js
 * 无需改动即可对接。
 * ============================================================ */
(function (window) {
  'use strict';

  /* 配置：优先读取 js/config.js 中的 window.SUPABASE_CONFIG */
  const CONFIG = Object.assign(
    { url: '', anonKey: '', table: 'workbench_state', rowId: 'grain-main' },
    window.SUPABASE_CONFIG || {}
  );

  let sb = null;
  let hooks = { snapshot: () => null, applySnapshot: () => {}, onState: () => {} };
  let pushTimer = null;

  const state = {
    sdkLoaded: false,   // Supabase SDK 是否可用
    ready: false,       // 启动流程是否结束
    signedIn: false,    // 复用：表示"云端已连接"
    phone: '',
    name: '',           // 免登录下固定为 '云端同步'
    mode: 'local',      // cloud 已连 / offline 连不上 / local 未配置
    syncing: false,
    lastSyncAt: null,
    error: '',
    pulled: false,      // 是否已完成"首次拉取云端"，未完成前禁止上传（防止空白/演示账套覆盖云端）
    remoteCount: 0,     // 云端快照里的业务记录总数（配合空账套保护）
    pendingDirty: false,// 拉取期间发生的本地改动，等拉取结束后再决定推不推
    forceOnce: false    // 用户显式清空后，允许一次空快照上传
  };

  /* 业务记录总数：用于判断"这份快照是不是空账套" */
  const bizCount = (p) => {
    if (!p) return 0;
    return (p.inbound || []).length + (p.outbound || []).length
      + (p.settlements || []).length + (p.customers || []).length
      + (p.positions || []).length;
  };

  const emit = () => { try { hooks.onState(getState()); } catch (e) { /* 忽略 UI 回调异常 */ } };
  const tip = (msg, kind) => { if (window.ui && window.ui.toast) window.ui.toast(msg, kind || 'ok'); };
  const getState = () => Object.assign({}, state);

  const fmtWhen = (t) => {
    if (!t) return '刚刚';
    const d = new Date(t);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  };

  /* ---------- 读取云端快照 ---------- */
  async function pull() {
    if (!sb) return { ok: false, payload: null, updatedAt: null };
    const { data, error } = await sb.from(CONFIG.table)
      .select('payload, updated_at')
      .eq('id', CONFIG.rowId)
      .maybeSingle();
    if (error) { console.warn('云端读取失败', error); return { ok: false, payload: null, updatedAt: null }; }
    return {
      ok: true,
      payload: data && data.payload ? data.payload : null,
      updatedAt: data ? data.updated_at : null
    };
  }

  /* ---------- 上传本地快照 ---------- */
  async function pushNow(opts) {
    const force = !!(opts && opts.force) || state.forceOnce;
    if (!sb) return false;
    // ① 首次拉取云端尚未完成：先自己拉一次确认云端状态，绝不盲推
    if (!state.pulled && !force) {
      const chk = await pull();
      if (!chk.ok) return false;                 // 读不到就不推
      state.pulled = true;
      state.remoteCount = bizCount(chk.payload);
      const lT = (() => { const s = hooks.snapshot(); return s && s.meta && s.meta.savedAt ? new Date(s.meta.savedAt).getTime() : 0; })();
      const rT = chk.updatedAt ? new Date(chk.updatedAt).getTime() : 0;
      if (chk.payload && rT > lT) {              // 云端更新 → 不覆盖，提示刷新
        state.error = '云端有更新的数据，已停止上传以保护云端';
        tip('云端有更新的数据，请刷新页面拉取', 'warn');
        return false;
      }
    }
    const snap = hooks.snapshot();
    if (!snap) return false;
    // ③ 演示数据保护：带 demo 标记的账套永不覆盖云端
    if (!force && snap.meta && snap.meta.demo) {
      state.error = '当前是演示数据，不会上传云端';
      emit();
      return false;
    }
    // ② 空账套保护：本地没有任何业务记录、而云端有 → 拒绝覆盖
    if (!force && bizCount(snap) === 0 && state.remoteCount > 0) {
      state.error = '已阻止空账套覆盖云端数据';
      state.mode = 'cloud';
      emit();
      return false;
    }
    if (state.forceOnce) state.forceOnce = false;
    state.syncing = true; emit();
    let error = null;
    try {
      const res = await sb.from(CONFIG.table).upsert({
        id: CONFIG.rowId,
        payload: snap,
        owner_name: '云端同步',
        updated_at: new Date().toISOString()
      }, { onConflict: 'id' });
      error = res.error;
    } catch (e) { error = e; }
    state.syncing = false;
    if (error) {
      const msg = error.message || error.code || '网络异常';
      const denied = /JWT|401|403|permission|policy|denied/i.test(msg);
      state.error = denied
        ? '云端写入被拒：请确认已在 Supabase 执行 supabase-schema.sql（含 RLS 策略）'
        : '云端保存失败：' + msg;
      state.mode = 'offline';
    } else {
      state.error = '';
      state.mode = 'cloud';
      state.lastSyncAt = new Date();
    }
    emit();
    return !error;
  }

  /* ---------- 数据变更后防抖上传 ---------- */
  function markDirty() {
    if (!sb) return;
    // 首次拉取还没结束：先记下来，等 enterCloud 决定以哪边为准，避免覆盖云端
    if (!state.pulled) { state.pendingDirty = true; return; }
    if (pushTimer) clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { pushTimer = null; pushNow(); }, 900);
  }

  /* 用户显式清空数据时调用：允许一次空快照上传 */
  function allowEmptyPush() { state.forceOnce = true; }

  /* ---------- 连接后：决定以哪边数据为准 ---------- */
  async function enterCloud() {
    state.signedIn = true;
    state.name = '云端同步';
    state.mode = 'cloud';
    emit();

    const res = await pull();
    // 只有"确实读到了云端状态"（含确认没有这一行）才允许后续上传，
    // 网络/权限异常时保持只读，绝不覆盖云端
    if (res.ok) {
      state.pulled = true;
      state.remoteCount = bizCount(res.payload);
    }

    const local = hooks.snapshot();
    const localT = local && local.meta && local.meta.savedAt ? new Date(local.meta.savedAt).getTime() : 0;
    const remoteT = res.ok && res.updatedAt ? new Date(res.updatedAt).getTime() : 0;
    // 本机是演示/空白账套时，无条件让云端数据胜出（哪怕时间戳看起来更新）
    const localIsTemp = !!(local && local.meta && (local.meta.demo || local.meta.blank));

    if (res.ok && res.payload && (remoteT >= localT || localIsTemp)) {
      hooks.applySnapshot(res.payload);
      state.pendingDirty = false;           // 本地已被云端覆盖，丢弃拉取期间的改动
      state.lastSyncAt = new Date();
      tip('已同步云端数据（' + fmtWhen(res.updatedAt) + '）', 'ok');
    } else if (res.ok) {
      // 云端没有数据，或本地较新 → 以本地为准上传
      state.pendingDirty = false;
      const ok = await pushNow();
      if (ok) tip(res.payload ? '本机数据较新，已覆盖云端' : '本机数据已上传到云端', 'ok');
    } else {
      state.error = '云端读取失败：本次不上传，避免覆盖云端数据';
      tip('云端读取失败，本次不上传（保护云端数据）', 'warn');
    }
    emit();
  }

  /* ---------- 启动 ---------- */
  async function start(opts) {
    hooks = Object.assign({ snapshot: () => null, applySnapshot: () => {}, onState: () => {} }, opts || {});
    state.sdkLoaded = !!(window.supabase && window.supabase.createClient);
    if (!state.sdkLoaded) {
      state.mode = 'local'; state.ready = true;
      state.error = 'Supabase SDK 未加载，当前为本地存储模式';
      emit();
      return getState();
    }
    if (!CONFIG.url || !CONFIG.anonKey || /^YOUR-/.test(CONFIG.url) || /^YOUR-/.test(CONFIG.anonKey)) {
      state.mode = 'local'; state.ready = true;
      state.error = '未配置 Supabase：请在 js/config.js 填写 url 与 anonKey';
      emit();
      return getState();
    }
    try {
      sb = window.supabase.createClient(CONFIG.url, CONFIG.anonKey, {
        auth: { persistSession: false, autoRefreshToken: false }
      });
    } catch (e) {
      sb = null; state.mode = 'local'; state.ready = true;
      state.error = 'Supabase 初始化失败：' + e.message;
      emit();
      return getState();
    }

    // 探测表是否存在 / 是否可访问
    try {
      const probe = await sb.from(CONFIG.table).select('id').eq('id', CONFIG.rowId).maybeSingle();
      const err = probe.error;
      if (err && /does not exist|42P01|relation/i.test(err.message || String(err.code || ''))) {
        state.mode = 'local'; state.ready = true;
        state.error = '云端表不存在：请在 Supabase 执行 supabase-schema.sql';
        emit();
        return getState();
      }
      // 其他情况（含 0 行 / RLS 拒绝读到 0 行）都进入云端流程，上传时再校验权限
      await enterCloud();
    } catch (e) {
      state.mode = 'local'; state.ready = true;
      state.error = '云端连接异常：' + (e.message || '网络不可达');
      emit();
      return getState();
    }
    state.ready = true;
    emit();
    return getState();
  }

  /* ---------- 退出（免登录：做一次上传并标记离线，保留本机数据） ---------- */
  async function signOut() {
    if (sb && state.mode === 'cloud') { try { await pushNow(); } catch (e) { /* 忽略 */ } }
    state.signedIn = false; state.phone = ''; state.name = ''; state.mode = 'local'; state.lastSyncAt = null;
    emit();
  }

  function openLogin() { tip('当前为免登录模式，数据自动同步到云端（无需登录）', 'info'); }

  window.cloudSync = {
    start, signOut, openLogin, markDirty, pushNow, pull, getState, allowEmptyPush,
    isCloud: () => state.signedIn && state.mode === 'cloud',
    maskPhone: () => '',
    lastSyncText: () => (state.lastSyncAt ? fmtWhen(state.lastSyncAt) : '')
  };
})(window);
