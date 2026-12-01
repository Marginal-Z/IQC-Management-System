# 项目开发约定

- Windows 路径、设备和系统操作使用 PowerShell 7；Node.js、Git、服务和测试优先使用 WSL2 Ubuntu。给用户的命令标明执行环境。
- 项目位于 D 盘，不添加开机启动。当前使用用户的 Windows 电脑与 WSL Ubuntu 作为服务器，前端、API、SQLite 和附件同机运行，提供本机及局域网访问。用户已取消 GitHub Pages 部署，未经再次要求不恢复网页托管或公网发布。
- GitHub 源码仓库为 `https://github.com/Marginal-Z/IQC-Management-System`。用户已要求以后以该仓库开发和构建：开始修改前同步远端，功能修改使用分支和 PR；推送后跟踪对应提交的 GitHub Actions，交付以云端检查和构建产物为准。本地用于服务器运行、必要复现、调试与真机验证。首次空仓库初始化可直接推送 main。
- 依据 `docs/references/` 的规范；原文暂定事项不擅自当成已确认需求。当前确认三语为简体中文、英文、泰文，PDA 厂商未知，扫码广播必须可配置。
- 共享状态和权限点在 `shared/domain.ts`。角色权限从数据库读取，接口端校验。新状态修改需同步数据库迁移、流程、三语和文档。
- 新数据库变更新增迁移；不改已应用的迁移。不删改审计、判定结果或关闭单据，使用更正或关联复检。
- 所有界面文案使用 i18n key。保留原型的浅灰/白/蓝色、线性图标和明确层级，不引入 Material 3、紫色、渐变或 emoji 图标。
- `data/`、`.env`、`.tools/`、构建产物和测试库不提交。测试不写真实业务库。
- 正式版采用 GitHub 构建未签名 release、本机离线签名；`.secrets/` 中的 Android 签名身份与 TLS 私钥不得上传。公有 CA 与签名证书保存在 `config/`。版本维护 `android/version.properties`，每次分发新包递增 versionCode；已分发版本不覆盖为其他内容。候选版必须注明真实设备验收状态。
- 变更后运行相关类型检查、业务测试及构建；涉及终端布局或交互时检查真实渲染。Android UI 资源通过 `npm run android:assets` 从当前网页构建生成，不手工编辑生成目录。
- 真机适配、正式签名、后台策略和部署网络需用实际设备验收。不能用模拟器结果宣称 PDA/小米真机已验证。
