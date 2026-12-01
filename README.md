# IQC 来料检验管理系统

独立账号、独立基础数据的来料检验系统。依据 `docs/references/` 中的需求规范和三个 HTML 原型实现，不与 QMS 连接。

实现包括 Vue 3 + TypeScript 管理后台、PDA 收料界面、QC 平板界面、Fastify REST/WebSocket 服务、SQLite 关系数据库，以及 Kotlin Android 应用。界面提供简体中文、英文、泰文。业务数据默认为空，测试使用独立数据库。

## GitHub 开发与构建

源码仓库：[Marginal-Z/IQC-Management-System](https://github.com/Marginal-Z/IQC-Management-System)。后续开发以 GitHub 分支与 PR 为准，GitHub Actions 自动运行检查、浏览器测试并生成网页、服务端运行包和 Android 调试 APK。参见 [GitHub 开发与构建](docs/GitHub开发与构建.md)。

## 本机服务器

网页、接口、数据库和照片均由用户电脑上的 WSL Ubuntu 提供，数据保存在 D 盘。GitHub 仅保留源码、测试和构建；GitHub Pages 托管及自动发布已取消。正式候选模式的局域网设备使用启动脚本显示的 `https://<电脑局域网 IPv4>:3443/`，详见 [本机服务器](docs/本机服务器.md)及[正式版发布](docs/正式版发布.md)。

## 本机访问

本地地址是 **http://localhost:3001**。首次运行使用 `npm run setup` 创建自己的管理员账号和密码；仓库不提供固定密码。本机已初始化的账号保持不变。登录后通过「设置 → 用户与角色」创建仓库、检验员和主管账号。管理员默认可查看业务、报表及维护配置；检验操作权限在角色页单独配置。

手动启动、检查状态与停止，**PowerShell 7**：

```powershell
Set-Location -LiteralPath 'D:\IQC Management System'
.\Start-IQC.ps1
.\Status-IQC.ps1
.\Stop-IQC.ps1
```

启动后在后台运行，关闭终端不会停止服务；停止使用 `Stop-IQC.ps1`。首次局域网配置及网络地址变化后，Windows 会要求管理员授权以刷新 TCP 3001 转发及仅限本地子网的防火墙规则。仅本机运行可用 `Start-IQC.ps1 -LocalOnly`。没有添加 Windows 或 WSL 开机启动。

## 从源码安装

下列命令在 **WSL Ubuntu** 中执行。Node.js 24 是必需的，项目内安装工具不会写入 C 盘。

```bash
cd '/mnt/d/IQC Management System'
bash scripts/bootstrap-node.sh
export PATH="$PWD/.tools/node/bin:$PATH"
npm run setup
npm run build
npm start
```

已有 Node.js 24 时，直接 `npm ci` 即可。`setup` 只允许在没有用户的空数据库中执行。账号密码通过交互输入；自动初始化可使用 `IQC_ADMIN_USERNAME`、`IQC_ADMIN_PASSWORD` 环境变量。

开发模式，**WSL Ubuntu**：

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
npm run dev
```

前端 http://localhost:5173 ，API http://localhost:3001 。生产构建由同一个 3001 端口提供页面与 API。

## 业务操作顺序

1. 管理员维护供应商、检验模板、物料；物料直接关联模板，或按物料类别匹配启用模板。
2. 管理员创建不同角色账号。需要扫码复合标签时，设置 JSON 或分隔符解析规则。
3. 仓库登录后扫码或手动收料，提交生成 `IQC-YYYYMMDD-序号` 待检单。
4. 检验员登录 QC 工作空间，领单并逐项检验。定量项自动按上下限判定；必拍照项必须上传照片。
5. 合格、不合格通知仓库；特采申请进入主管审批，驳回必须填写意见。
6. 仓库按结果放行、隔离或退货，确认后关闭。主管可追加更正说明，或为已关闭单据生成关联复检单。
7. 管理后台可按批次、料号、供应商、送货单、PO 和日期查询完整事件链，打印追溯报告，导出检验记录 CSV。

## Android

正式候选版采用稳定的本机签名、递增版本和局域网 HTTPS。GitHub 构建未签名 release，签名私钥保存在本机受限目录。候选分发、旧调试包迁移和现场验收见 [正式版发布](docs/正式版发布.md)。

调试安装包：`android/app/build/outputs/apk/debug/app-debug.apk`。Android 工程最低版本暂定 Android 8.0（API 26），target/compile SDK 36，等待实际 PDA 型号后核定。

应用由 Kotlin 原生容器与 APK 内置的 Vue 终端界面组成。原生层处理扫码广播、相机扫码、照片选择、加密令牌存储、WebSocket 通知、前台服务和 WorkManager。界面资源随 APK 离线安装，不依赖在线加载网页；API 通过受限原生桥接访问所配置的服务器。

构建网页和 Android 资源，**WSL Ubuntu**：

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
npm run build
npm run android:assets
```

本机已有 Windows Android SDK/JDK，Android 编译在 **PowerShell 7**：

```powershell
Set-Location -LiteralPath 'D:\IQC Management System\android'
$env:JAVA_HOME = 'D:\Android Studio\jbr'
$env:GRADLE_USER_HOME = 'D:\IQC Management System\.tools\gradle'
.\gradlew.bat --no-daemon :app:assembleDebug
```

其他机器使用 Android Studio 打开 `android/`，配置自己的 SDK 路径和 JDK 17+。首次先生成内置页面资源。调试包允许局域网 HTTP；release 构建只允许 HTTPS。正式签名由部署方配置，仓库不保存签名密钥。

首次打开填写服务器地址；登录页和顶部「系统参数」按钮可再次打开设备设置。模拟器可通过 ADB reverse 访问主机，实体 PDA 必须访问局域网 IP 或域名，不能使用 PDA 自身的 localhost。

详细说明见 [部署与设备配置](docs/部署与设备配置.md)。

## 检查与测试

以下命令在 **WSL Ubuntu** 执行：

```bash
export PATH="$PWD/.tools/node/bin:$PATH"
npm run check
npm test
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" npx playwright install chromium
PLAYWRIGHT_BROWSERS_PATH="$PWD/.tools/browsers" npm run test:ui
```

集成测试覆盖权限、令牌刷新、幂等、竞争领单、状态机、模板快照、强制拍照校验、审批、更正、复检、审计不可删改、通知去重、标签解析、Excel 原子导入、追溯与 CSV。浏览器测试覆盖真实跨角色流程、三种语言、桌面/PDA/平板和断网补传。测试库在临时目录或 `test-results/`，与 `data/` 分离。

## 数据、部署与边界

- 数据保存在 `data/iqc.sqlite` 和 `data/uploads/`，时间统一为 UTC，界面默认 `Asia/Bangkok`，可修改。
- `npm run backup` 在 **WSL Ubuntu** 执行，使用 SQLite 在线备份并复制附件；还原步骤见部署文档。
- 本地为单进程、单 SQLite 数据库方案。Docker 文件已提供；未部署到云，也未配置外网访问。
- 供应商和物料支持 `.xlsx` 模板下载及事务导入，单次最多 5000 行；重复编码拒绝整批，不静默覆盖。
- AQL、目标值公差和物料标签生产日期字段入库未启用，等待业务确认。当前支持全检、固定数量、按比例，以及定量上下限。
- 保留天数仅保存策略参数，当前不自动删除记录或附件。正式数据保留政策尚未确认。
- Android 15+ 不允许承诺无限常驻 dataSync 服务。达到系统时限或重启后，使用周期同步和打开应用重连兜底；详见设备配置文档。
- 真实 PDA 广播字段、扫码性能、相机及小米后台策略仍需实际设备验收；模拟器与浏览器验证不能替代真机验收。

接口说明见 [API](docs/API.md)，需求映射和验收边界见 [开发与验收](docs/开发与验收.md)。
