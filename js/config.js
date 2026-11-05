/* ============================================================
 * config.js — Supabase 云端配置（用户填写）
 * ------------------------------------------------------------
 * 步骤：
 *   1. 到 https://supabase.com 注册并新建一个项目
 *   2. 进入 Project Settings → API
 *   3. 把 Project URL 填到下面的 url
 *   4. 把 "anon public" key 填到下面的 anonKey
 *      （anon key 是公开设计，可放前端；安全性由数据库 RLS 保证）
 *   5. 在 Supabase 的 SQL Editor 执行 supabase-schema.sql 建表
 *   6. 重新发布应用即可生效
 * ============================================================ */
window.SUPABASE_CONFIG = {
  // Supabase 项目根域名（不要带 /rest/v1/ 尾巴）
  url: 'https://worocqelzylpaqunbcze.supabase.co',

  // 新版 publishable key（Project Settings → API，以 sb_publishable_ 开头，非 JWT，可安全放前端）
  anonKey: 'sb_publishable_iIHJLQI6XLXUQx-mP_BsoQ_w-DeOmzV',

  // 快照表名（须与 supabase-schema.sql 中建表语句一致）
  table: 'workbench_state',

  // 单行快照固定 id（免登录单人版：整个账套就这一行）
  rowId: 'grain-main'
};
