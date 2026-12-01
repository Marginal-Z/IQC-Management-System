# GitHub Pages 网页端

网页地址：https://marginal-z.github.io/IQC-Management-System/

GitHub Pages 发布 Vue 网页资源。独立账号、检验单、照片和消息数据由 IQC API 服务提供；本次先发布网页，后端仍在本地，尚未提供在线 API 地址。

## 当前入口

未设置后端地址时，页面显示「尚未连接服务器」，支持中文、英文、泰文切换和 HTTPS 后端地址配置。配置服务并成功连接后启用登录。账号由所连接的 IQC 后端验证。

服务器地址是后端的 HTTPS 源地址，例如 `https://iqc-api.example.com`，不包含 `/api/v1`、用户账号、查询参数或其他路径。地址保存在当前浏览器，也可在仓库 Variables 设置 `IQC_API_ORIGIN` 后重新发布，作为默认值。该变量会进入网页构建，因此只填写公开服务器地址。

当前本地 HTTP 服务没有对外部署。接入在线后端时，需为实际前端源 `https://marginal-z.github.io` 配置严格的 CORS 允许列表及跨站登录/刷新策略；现有后端默认采用同源部署，这部分随后端部署统一配置。

## 自动发布

1. 通过分支与 PR 修改源码。
2. CI 检查普通网页、接口、Android 和 Pages 构建；Pages 浏览器测试覆盖仓库子路径、三语、未配置服务时的状态以及 HTTPS API 路由。
3. 合并 `main` 后，等待该提交 CI 全部通过。
4. `Deploy web to GitHub Pages` 检出通过检查的精确提交，构建 `dist/pages/` 并发布。

发布工作流支持在 Actions 手动运行。发布入口以 GitHub Pages 返回的 URL 为准；工作流不部署 Node.js 服务或数据库。

## 本地复现

在 **WSL Ubuntu** 中执行：

```bash
npm run build:pages
npm run test:pages
node scripts/serve-pages.mjs
```

预览地址是 `http://127.0.0.1:3118/IQC-Management-System/`。Pages 输出与原有 `dist/web/` 分开，本地同源服务与 Android 内置页面继续使用普通构建。
