# 永盛粮业系统（corn-trading-workbench）

粮食贸易管理系统：收购、销售、回款、欠款、发票、对账一体化工作台。
纯静态网站 + Supabase 云端同步，无需自己的后端服务器。

## 技术栈

- 原生 HTML / CSS / JavaScript（无构建步骤）
- Supabase（云端数据快照同步，配置见 `js/config.js`）
- GitHub Pages 自动部署（推送即上线）

## 本地结构

```
index.html            入口页（原 app.html）
CNAME                 自定义域名（ysly.site）
.nojekyll             跳过 Jekyll 处理
assets/               图标等静态资源
css/app.css           样式
js/                   业务脚本（store/ui/pages-*/cloud-sync/app 等）
js/vendor/            Supabase SDK（本地化）
.github/workflows/    GitHub Pages 自动部署
```

## 部署

推送到 `main` 分支即自动部署到 GitHub Pages：

```bash
git add .
git commit -m "update"
git push
```

## 自定义域名

`CNAME` 文件已包含 `ysly.site`。
DNS 需在域名服务商处配置：

- 根域名 `@`：A 记录 → `185.199.108.153` / `185.199.109.153` / `185.199.110.153` / `185.199.111.153`
- `www`：CNAME → `<你的GitHub用户名>.github.io`

然后在仓库 Settings → Pages 勾选 Enforce HTTPS。

## 修改版本号

更新 `index.html` 与 `version.txt` 中的 BUILD 版本号（格式如 `20261104b`），
并同步所有 `?v=` 缓存参数，用户浏览器会自动刷新到新版本。
