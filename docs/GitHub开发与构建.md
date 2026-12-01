# GitHub 开发与构建

仓库：https://github.com/Marginal-Z/IQC-Management-System

后续以 GitHub 仓库作为源码基准，功能修改进入分支和 Pull Request，由 GitHub Actions 测试、构建并提供产物。本地工作区用于必要的调试与设备验证；交付构建以对应提交的 Actions 结果为准。网页端发布到 GitHub Pages，后端暂时保持本地运行，参见 [Pages 部署](GitHubPages部署.md)。

## 开发流程

1. 开始修改前同步 `origin/main` 并查看已有分支/PR，保留本地未提交工作。
2. 在 `feature/<topic>` 或 `fix/<topic>` 分支实现，使用 `feat:`、`fix:`、`docs:` 等提交信息。
3. 将分支推送 GitHub 并创建 PR，说明修改后的行为和相关验证。
4. 查看 PR 的 CI 结果；失败时修复并推送到同一分支，等待该提交的检查完成。
5. 按用户授权合并。合并后的 `main` 自动再次构建；不能把其他提交的成功结果当作当前提交已通过。

首次空仓库初始化直接推送 `main`。未设置额外的分支保护、审核人数或自动合并规则。

## GitHub Actions

工作流位于 `.github/workflows/ci.yml`，在 `main` 推送、目标为 `main` 的 PR、以及手动运行时触发。Actions 页面可选择分支手动 Run workflow。

| 作业 | 内容 |
| --- | --- |
| Web and API | Node.js 24，锁文件安装，TypeScript 检查、生产构建、业务 API 和三语测试 |
| Browser workflows | Chromium 的跨角色流程、PDA/平板布局、三语切换和弱网补传 |
| Android APK | 前两个作业成功后构建内置页面，再使用 JDK 17、SDK 36 和 Gradle Wrapper 生成调试 APK |

第三方 Action 固定到已核对的提交 SHA；升级时同步核对官方版本和提交 SHA。

## 下载构建产物

打开仓库的 Actions，进入对应提交的 CI 运行，在 Artifacts 下载：

- `iqc-server-<SHA>`：网页、服务端、迁移和必要文档组成的运行包。
- `iqc-web-<SHA>`：网页静态构建；访问业务仍需 IQC API 服务。
- `iqc-android-debug-<SHA>`：Android 调试安装包。
- `iqc-browser-report-<SHA>`：浏览器报告、截图和失败追踪（如有）。

保留期为 14 天。构建包不含本机 `.env`、数据库、附件、访问令牌、缓存和测试数据库。调试 APK 用于功能验证，正式签名和部署在部署阶段配置。

## 运行服务器构建包

下载服务器产物并解压其中的 `iqc-server.tar.gz`，在解压目录执行。以下命令用于 **WSL Ubuntu / Linux**，需要 Node.js 24：

```bash
npm ci --omit=dev --no-audit --no-fund
cp .env.example .env
npm run setup:production
npm start
```

已有数据时跳过初始化。`setup:production` 会在空数据库中交互创建管理员，不提供固定默认密码。运行前按实际部署环境调整 `.env`。

## 本地复现

以下命令用于 **WSL Ubuntu**，从 GitHub 克隆干净源码后执行：

```bash
git clone https://github.com/Marginal-Z/IQC-Management-System.git
cd IQC-Management-System
npm ci
npm run build
npm test
npx playwright install --with-deps chromium
npm run test:ui
```

具体设备测试和既有 Windows SDK 的编译方法保留在 README。GitHub 的 APK 编译与浏览器检查不能替代 PDA 和小米平板真机验收。
