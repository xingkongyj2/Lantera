# 项目长期记忆与魔改协作规则

## 项目定位与目标

- **项目名称**：**兰台（Lantera）**（中文名取自汉代藏书秘阁与枢要议事之地「兰台」，英文名 `Lantera` 融合 `Lan` 与 `Terra / Terrace` 之意，已全面替代上游品牌 `OpenMausBot`；界面中文显示 `兰台`，英文显示 `Lantera`，默认数据目录为 `~/.lantera`）。
- **当前仓库定位**：用户以 `OpenMausBot` 代码库作为基础底座进行深度魔改和二次开发，目标是将其改造、演进为**用户自己的独立项目**，而非向上游 `OpenMausBot` 提交 PR。
- **持久化偏好**：无需用户在每次新对话中重复强调“我是拿这个项目做魔改、要做自己的项目”。

## 魔改协作原则

- **不受上游产品形态与 PR 规范束缚**：`CONTRIBUTING.md` 中面向开源上游的限制（如小 PR 拆分、保留上游命名/品牌、禁止引入新依赖、严格保持上游回滚数据格式等）仅供参考，不作为阻碍用户魔改的硬性约束；可根据用户需求自由进行品牌替换、UI 重构、模块删减、功能新增与架构调整。
- **保留工程与安全底线**：沿用 `AGENTS.md` 中的代码注释原则与验证规范；测试和验证后端/会话变更时，优先使用隔离环境（参见 `docs/verification/README.md`），避免污染用户本地真实数据。
- **主动协同**：当魔改涉及破坏性数据结构变更、核心架构重构或外部服务解耦时，给出清晰的改造方案并直接推进落地；随着用户逐步明确新项目名称、技术方向与模块规划，及时补充更新本文件。

## 个人品牌、IP 形象与统一视觉体系

- **主 IP 形象**：**小团子（墨墨家族）**（源自用户项目 `/Users/xingkong/PycharmProjects/sheetmate`），作为用户的个人品牌与项目主形象，替代原 OpenMausBot 的 SupaMaus 鼠标指针形象。
- **代码位置**：全套小团子 React IP 组件与 90 款变体目录位于 `src/components/tuanzi/`（含渲染引擎 `TuanziMascot`、加载器 `TuanziLoader`、状态徽章 `RunStatusTuanzi`、欢迎与空态场景插画、家族选择器 `TuanziPicker` 及玻璃球头像库 `avatar-orbs.ts`），协议层形象 ID 定义位于 `packages/phone-protocol/src/tuanzi-bodies.ts`（经 `shared/tuanzi-bodies.ts` 导出）。
- **设计约定**：后续新增空状态、加载态、引导页、应用图标或自定义 Bot 外观时，优先复用 `src/components/tuanzi/` 中的小团子形象体系。
- **统一视觉体系（与 SheetMate 同系）**：本项目与 SheetMate 归属同一套个人产品家族，默认使用 `sheetmate` 主题（`src/lib/skins.ts`、`src/styles.css`、`electron/skin-overlay.cjs`）：
  - **画布与悬浮面板结构**：底层画布与左侧边栏为温润浅暖灰 `#f5f4f2`，右侧主内容区与侧边详情面板为悬浮圆角暖白面板（`#fdfdfc`、`rounded-[16px]`、无边框线、轻暖阴影），侧栏选中项为纯白浮卡（`#ffffff` + 轻阴影）。
  - **黑白简约 + 无边框轻阴影纯白卡片**：界面以黑白暖灰为主，彩色重点留给小团子 IP 与语义状态；卡片、输入框、菜单、设置组与回复气泡采用纯白 `#ffffff` + 无生硬边框线、以轻盈柔和的多层微阴影区分层次；主操作按钮、开关与用户消息气泡采用墨黑 `#0b0b0c` + 纯白字 `#ffffff`。
  - **字体排版**：默认使用 `@fontsource-variable/outfit`（`"Outfit Variable", "PingFang SC", "HarmonyOS Sans SC", "Microsoft YaHei", system-ui, sans-serif`）。

## 已彻底移除的上游模块（保持精简本地优先架构）

以下上游模块与外围子系统已按用户要求彻底清除，后续开发**不得重新引入**：

1. **MausBot Cloud / 计费订阅**：`cloud-buy/`、`cloud-welcome/`、套餐账单、Team Cloud、Cloud 主页/迁移/同步/存储、`cloudflare/control-plane/`、托管页面发布（`mausbot.page`）及云端控制平面中继。
2. **企业 / 组织与多租户舰队**：`enterprise/`、Fleet 多工作区管理、成员权限 People/RBAC/可见性隔离、组织模板库/品牌化、企业备份与许可证横幅。
3. **上游运营壳子与文档/评测杂项**：What's New 弹窗、官方公告（`announcements/`）、PostHog 埋点（`posthog-js`）、自动更新器（`electron-updater`）、官方文档站（`apps/docs/`）、`@devs` 上游缺陷上报、`docs/` 历史截图与冗长文档（仅留 `docs/verification/README.md`）、`evals/`、`.github/`、`.oss-scanner/`、`CLA.md` / `CONTRIBUTING.md` / `CODE_OF_CONDUCT.md` / `SECURITY.md` 及内部 `*-preview.html`。
4. **连接应用模块（Composio）**：`SidebarConnectApps`、`PluginsPanel`、`ConnectorCard`、`cloudflare/composio-broker/`、Composio 代理/应用触发器及托管第三方连接器卡片（Postiz/Whop/X 等）。
5. **语音朗读与实时通话**：全部 TTS 语音合成（ElevenLabs/Fish/Gemini/OpenAI/DeepSeek/Chatterbox/系统朗读、`SpeakButton`、`VoiceSettings`、`send_voice_note`、`speakReplies`）、全部实时语音通话（`live-call*`、`CallView`、`GroupCallView` 等）以及桌面听写/按住说话助手（`electron/speech*`、`TalkShortcutRow`、`push-to-talk`）。
6. **多余语言包与上游皮肤**：`src/locales/` 仅保留简体中文 `zh.json` 与英文 `en.json`（移除其余 13 种语言与 `source-hashes.json`）；皮肤仅保留默认亮色 `sheetmate` 与暗色 `midnight`（移除其余 12 套上游皮肤、`aurora-field`、`festival-dress` 与 `src/assets/mausbot-steel/`）。
7. **外围垂直模块**：Netlify 托管发布（`server/host/netlify-sites.ts`、`server/routes/published-apps.ts`、`agents-hosting-tools.ts`，保留本地保存的 Local Apps）、Grok Bot 迁移向导（`GrokMoveDialog`、`grok-move-*`、`grok-history.ts`）、X / treg 调研工具（`x-research.ts`、`research.ts`、`agents-research-tools.ts`）以及内置 IMAP/SMTP 邮件收发客户端（`server/email/`、`routes/email.ts`、`imapflow`/`mailparser`/`nodemailer`）。
8. **海外云端桌面服务 Boat（`boat.dev`）与已停止新开的无影 AgentBay**：已全面替换为**统一 E2B Desktop 协议云端桌面**（基于 `@e2b/desktop` / `e2b`，`shared/cloud-sandbox.ts` + `server/e2b-desktop.ts` 经 `server/boat.ts` 兼容层接入），内置 **阿里云 Agent Sandbox 极速版**（默认预设，支持多地域切换与首次自动构建官方 Desktop 模板 `lantera-desktop`）、**PPIO 派欧云沙箱**（`sandbox.ppio.cn`，内置现成 `desktop` 模板零构建秒开）及**自定义 E2B 兼容服务**三套预设，界面带一键切换与 3 步开通教程 `src/components/keys/CloudSandboxSetup.tsx`，填写一行 API Key 即用，支持原生 `pause/resume` 休眠停费与 `noVNC` 实时画面接管，并保留自建 VPS 备选。
9. **私有桌面（本地 Docker / Podman 容器 VM）**：已按用户要求彻底移除本地容器桌面模块（`LocalVmWorkspace`、`LocalVmSetup`、`local-vm-*`、`podman-*`、`/api/local-computer*` 路由与状态、`config.localVm` 与 `computer: "vm"` / `surface: "vm"` 选项），工作位置收敛为 **自动（`auto`）/ 云端桌面（`cloud`，含 E2B 云端沙箱与自建 VPS）/ 本机电脑（`local`）/ 内置浏览器（`browser`）/ 关闭（`off`）**；读取旧版 `bots.json` 或 `config.json` 时自动将遗留 `"vm"` 迁移为自动模式并忽略旧 `localVm` 字段以保障向后兼容。
10. **海外私有网络 Tailscale**：已按用户要求彻底移除 Tailscale（`tailscale.ts`、`tailscale-check.mjs`、`tailnet*`、`*.ts.net` 校验、`--tailscale`），全面适配为国内 **节点小宝（JDXB / `iepose.com`）** 私有网络（`electron/private-network.mjs`、`electron/jdxb-check.mjs`、`electron/private-net-share.mjs`、`server/jdxb.ts`、`server/private-net-listener.ts`、`--jdxb [IP|URL]`），支持自动检测本机节点小宝安装/运行状态与虚拟网卡 IP（自动过滤代理 Fake-IP `198.18.0.0/15`），并在「设置 → 设备 → 私有网络（节点小宝）」中支持一键点选本机检测到的虚拟/局域网 IP，或手动填写节点小宝虚拟 IP（如 `10.x` / `100.64.x`）与 HTTPS 内网穿透地址（如 `https://xxx.iepose.cn`）。
11. **外部密码管理器集成（1Password / Bitwarden / Bitwarden Secrets Manager）**：已按用户要求彻底移除全部第三方密码管理器接入（`server/onepassword.ts`、`server/host/bitwarden-*.ts`、`server/vault/providers.ts`、`BitwardenConnection`、`BitwardenSecretsConnection`、`@1password/sdk`、`/api/logins/1password*`、`/api/logins/bitwarden*`、`onePasswordToken` 凭证目标及对应 UI/多语言文案），并移除保险库页的「更多」分组，将原位于「大模型 → 其他服务」中的「电脑与浏览器」（云端桌面 API 密钥与自建 SSH 服务器）直接移入「设置 → 保险库」页面展示。
12. **大模型页「小助手与图片」平铺重构与精简**：取消「设置 → 大模型」中「其他服务」的嵌套折叠层，将「小助手与图片」直接平铺展示于 `API 调用` 下方，并收敛为 2 项（`src/components/keys/HelperPanels.tsx`、`src/components/keys/key-catalog.ts`）：① **Jev API 判断**（支持「官方 Jev」与「自定义兼容接口」双模式切换，自定义模式支持配置接口地址、模型 ID 与 OpenAI 兼容 Chat / System One / Decisions 协议）；② **图片助手（阿里云百炼）**（基于阿里云百炼 DashScope 同步生图接口 `wan2.6-t2i` / `qwen-image-plus` / `qwen-image-max` / `qwen-image` 及自定义模型 ID，自动复用已配置的千问 API 密钥并支持单独覆盖密钥与自定义地域地址），移除界面中的 OpenRouter 判断、Workers AI 与 OpenAI / Gemini / 自定义图片行。

**保留的核心本地能力**：本地多 Bot 协作房间/部门分组/团队地图、本地 MCP 服务器与 Skills、本地 AI 引擎与个人套餐用量查看、本地 HTML/Chat App（Local Apps）、本地日程/例行任务/Webhook、局域网/节点小宝手机与多电脑互联、阿里云 Agent Sandbox 极速版 / PPIO（统一 E2B Desktop）/ 自建 VPS 云端桌面、本地独立工作区（`electron/workspace-rail.mjs`）及小团子视觉体系。
