# 兰台（Lantera）Agent 浏览器框架优化方案（统一接口 × 引擎无关双轨定稿）

> **核心原则**：
> 1. **统一接口、引擎无关**：框架层仅依赖唯一的抽象驱动端口 `BrowserEnginePort` 与能力声明 `EngineCapabilities`，彻底与底层浏览器引擎解耦；底层由 `ChromeCdpAdapter`（自研 CDP 引擎）与 `AgentBrowserAdapter`（`agent-browser` / My Chrome）各自封装，未来可扩展 Playwright / 云端浏览器适配器。
> 2. **引擎选择权归用户**：桌面端与服务端均尊重用户的引擎配置选择（默认推荐自研 CDP，可自由切换 `agent-browser`），切引擎时上层 AI 工具协议、Prompt 与框架能力 100% 一致无感。
> 3. **四大核心目标**：**更省 Token、速度更快、更聪明、更稳定**。

---

## 一、三层解耦架构总览

```text
  大模型 (Codex / Claude / GPT / DeepSeek / Gemini / 本地模型)
                        │
                        ▼  【唯一统一的对外工具契约 + 唯一系统提示词】
  ┌─────────────────────────────────────────────────────────────────────┐
  │                 框架层  server/browser/framework/                    │
  │            完全不关心底层是什么浏览器引擎，只面向 Port 编程            │
  │                                                                     │
  │  ① 分层页面表示 (L0 状态头 / L1 去噪交互索引 / L2 增量 Delta / L3)    │
  │  ② 晚绑定微事务编排器 agent_browser_run (含 fill_and_pick 复合原语)   │
  │  ③ 结构化数据直取 agent_browser_extract (表格/列表直出紧凑 JSON)      │
  │  ④ 确定性自愈与诊断中间件 (Stale-Ref 重绑 / 防振荡 / 空拍拦截 / 归因) │
  │  ⑤ 上下文新陈代谢 (历史快照墓碑化折叠 / 截图 1 轮即焚)                │
  │  ⑥ 非对称算力分层 (T0 代码 → T1 Decider 200ms → T2 子运行时 → T3 主脑)│
  └───────────────────────────────┬─────────────────────────────────────┘
                                  │  唯一抽象接口 (Port)
                                  ▼
  ┌─────────────────────────────────────────────────────────────────────┐
  │            统一浏览器驱动接口  BrowserEnginePort                      │
  │  · capabilities: EngineCapabilities (能力协商，框架不写引擎分支)       │
  │  · 导航标签: open / navigate / tabs                                  │
  │  · 观测原语: snapshot / eval / screenshot / status                   │
  │  · 交互原语: click / fill / type / press / select / check / hover    │
  │             drag / scroll / upload / dialog / wait / close / restart │
  └──────────────────┬─────────────────────────────┬────────────────────┘
                     │    【用户设置自由选择】       │
          ┌──────────▼──────────┐       ┌──────────▼──────────┐
          │  ChromeCdpAdapter   │       │ AgentBrowserAdapter │  (+ 未来扩展)
          │  封装自研 CDP 引擎   │       │ 封装 agent-browser  │
          │  (原生面板/本地Chrome)│       │ CLI 与 My Chrome    │
          └─────────────────────┘       └─────────────────────┘
```

---

## 二、统一驱动接口与双适配器（Step 1）

### 2.1 `BrowserEnginePort` 与 `EngineCapabilities`（`server/browser/port.ts`）

* 统一所有目标定位格式 `EngineTarget = { ref } | { selector } | { x, y }`、统一标签 API、统一结构化返回类型（`EngineSnapshot`、`EngineActionResult`、`EngineStatus`、`EngineScreenshot`）。
* 适配器只声明 `EngineCapabilities`（`stableRefs`、`nativeScopedSnapshot`、`nativeImeInput`、`nativeHealthStream`、`nativeDesktopPane`），框架层依据能力位自动决定走原生路径或通过通用 `eval` 兜底，**框架代码中严禁出现引擎名称判断**。

### 2.2 双引擎适配器
* **`ChromeCdpAdapter`**（`server/browser/adapters/chrome-cdp.ts`）：薄封装现有 `BrowserService`，暴露统一 `BrowserEnginePort`。
* **`AgentBrowserAdapter`**（`server/browser/adapters/agent-browser.ts`）：薄封装现有 `BrowserRuntime`，自动抹平 `@eN` vs `eN`、`selector` vs `ref`、`agent_browser_uncheck` vs `check({ checked: false })`、`tab_new/tab_switch/tab_close` vs `tabs` 等协议差异。

### 2.3 用户自由选择引擎
* 修正 [config.ts](../server/browser/config.ts)：默认推荐 `"chrome"`（自研 CDP），当用户显式配置 `browserEngine.engine = "agent-browser"` 时（含桌面端）严格尊重用户选择；
* 在设置界面提供底层浏览器引擎切换选项，切换后新开会话即时生效，框架层与所有 AI 工具契约完全一致。

---

## 三、框架层五大核心支柱（Step 2，100% 引擎无关）

### 支柱 1：分层页面表示与增量协议（`server/browser/framework/observation.ts`）
* **L0 极简状态头（~100–250B，每次动作必带）**：URL、标题、页面形态标签（`normal` / `modal_open` / `dropdown_open` / `loading` / `auth_wall`）、当前焦点、**活跃表单字段实时值摘要**、最新页面/接口异常提示。
* **L1 去噪交互索引（~1–3 KB）**：过滤冗余布局节点，折叠重复列表尾项（提示改用 `extract`），优先置顶模态弹窗/浮层控件，标注 `combobox / disabled / selected / value`。
* **L2 增量 Delta（~0.3–1 KB）**：与上次观测基线做行集合比对，输出 `+新增 / -消失 / 字段变化 / 新浮层`，模型注意力聚焦变化点。
* **L3 结构化直取 `agent_browser_extract`**：通用 DOM 表格 / 重复列表卡片直出紧凑 JSON/Markdown，零幻觉且比啃 AXTree 省 10 倍 Token。

### 支柱 2：晚绑定微事务编排器 `agent_browser_run`（`server/browser/framework/transaction.ts`）
* 支持 1–12 步连贯执行，内置一等公民复合原语 `fill_and_pick({ target, text, pick })`（聚焦 → 清空 → 触发筛选输入 → 等待浮层 → 匹配候选点击 → 回读校验值是否落稳）；
* 支持**步间晚绑定语义定位**（如 `{ role: "option", text: "潜江" }`、`{ role: "button", text: "确定" }`），第 1 步触发动态浮层后第 2 步可实时解析命中，无需中途回传快照；
* 支持内联断言与 **Fail-fast 刹车**：中途遇到意外页面跳转、JS 弹窗、新模态遮罩、元素缺失或断言失败立即中止后续步骤，精准回报“已完成 k/N 步 + 第 k+1 步中断诊断 + 当前 L0/L2 现场”。

### 支柱 3：确定性自愈与诊断中间件（`server/browser/framework/guard.ts`）
* **Stale-Ref 静默重绑**：SPA 重绘导致旧 `ref` 失效时，按该 `ref` 缓存的语义签名（`role + name + placeholder`）尝试唯一重定位并无缝执行。
* **动作后根因诊断**：对比操作前后的控制状态签名（URL、活跃表单值、浮层状态、焦点），自动识破**静默 no-op**、**表单填值回弹**、**盲按 Enter 误选未匹配下拉默认项**，并把明确诊断注入结果。
* **状态转移图 & 防空转/振荡守卫**：忽略广告轮播与 ref 重编号，仅对核心控件集合与表单值建立最近 10 步状态转移图，拦截：
  * 连续空拍相同快照（直接返回短提示，复用现有 refs）；
  * `A → B → A` 控件/页面往返振荡；
  * 连续 ≥3 次机械翻页无进展。

### 支柱 4：上下文新陈代谢与统一 Prompt（`server/browser/framework/context-fold.ts`、`prompt.ts`）
* **历史快照墓碑化（Tombstoning）**：在 API 驱动（[openai-chat.ts](../server/drivers/openai-chat.ts)、[openai-responses.ts](../server/drivers/openai-responses.ts)）主动将较早的旧浏览器快照折叠为稳定单行摘要，仅保留最近 1–2 份完整快照；截图 1 轮后自动替换为文本占位符，防止上下文雪崩。
* **唯一统一的系统提示词**：合并两套引擎分裂的浏览器提示词，统一引导模型优先使用 `agent_browser_run` / `agent_browser_extract`、禁止空拍与盲翻页。

### 支柱 5：非对称算力编排与隔离式子运行时（后续批次）
* **T1 亚秒级定位（`agent_browser_act`）**：接入兰台现有 `server/decider/`（`browserSelect`），高置信（`pTop >= 0.80 && margin >= 0.25`）200ms 秒点，低置信退回主脑；
* **按需 Set-of-Mark（SoM）视觉升级**：遇到无障碍盲区（图标按钮、Canvas、复杂日历）时按需输出带 `[eN]` 编号的缩略视口图，1 轮即焚；
* **T2 隔离式浏览器子运行时（`agent_browser_delegate`）**：O(1) 恒定工作记忆（3–6 KB/步）+ 显式关闭思考链的快模型/VLM + 硬预算熔断 + 原生 `request_sign_in` 人工接管原地热恢复 + 轻量域名策略缓存（Site Playbook）。

---

## 四、引擎层独立演进（Step 3，不耦合框架）

引擎层仅在各自 Adapter 内部独立增强并点亮对应 `EngineCapabilities` 能力位，框架层零改动自动受益：
1. **`ChromeCdpAdapter` 增强**：原生中文 `compositionstart/end + keyup` 事件链、原生弹窗优先/局部子树 AXTree 快照、点击遮挡自动附带顶层浮层控件列表、动作关联网络/DOM 静默等待。
2. **`AgentBrowserAdapter` 增强**：协议平滑翻译、通用 `eval` 能力兜底与 My Chrome 稳定附着。
3. **未来扩展**：任意新引擎（Playwright / 云端远程桌面浏览器）只需实现 `BrowserEnginePort` 即可零成本获得全套框架能力。

---

## 五、分阶段落地清单与当前状态

* **第 1 批（已完成并真机验证）**：`BrowserEnginePort` 接口 + `ChromeCdpAdapter` / `AgentBrowserAdapter` + 用户可选引擎设置 + 框架核心（L0/L1/L2 观测、非 ARIA 遮罩检测、`selector/ref/viewport` 局部快照、微事务 `agent_browser_run` 含 `fill_and_pick`、`agent_browser_extract`、自愈与防振荡/空拍/盲按 Enter/下拉未筛选诊断守卫、历史快照墓碑化与截图即焚、统一 Prompt）。
* **第 2 批（已完成并真机验证）**：扩展 `DeciderJob` 支持 `browserSelect`（含设置页开关）+ T1 亚秒级语义点选 `agent_browser_act`（带 `pTop >= 0.80 && margin >= 0.25` 校准门控与无 Decider 严格本地匹配降级）+ 按需 Set-of-Mark（SoM）视觉标注截图 `agent_browser_screenshot({ annotate: true })`（自动叠标、清理 DOM 并注册 `ref="mN"`）。
* **第 3 批（已完成并真机验证）**：T2 隔离式浏览器任务子运行时 `agent_browser_delegate`（O(1) 恒定工作记忆、显式关闭思考链的快模型自动解析与配置覆盖、步数/Token/耗时/连续卡顿硬预算、命中 `auth_wall` 自动暂停移交 `request_sign_in`）+ 轻量持久化域名策略缓存 `SitePlaybookStore`。
* **第 4 批（框架纵深增强 · 已完成并真机验证）**：
  1. **Shadow DOM 与同源 `<iframe>` 全链路穿透**：`ROOTS_HELPER_JS` 与视口坐标转换贯通 L0 探测、晚绑定语义定位、下拉选词、`agent_browser_act` 候选采样、Set-of-Mark 视觉叠标与 `agent_browser_extract` 提取，并支持嵌套根节点内的点击/输入/选择/勾选。
  2. **L0 缓存复用 + `MutationObserver` 智能 DOM 静默等待**：5s TTL 复用 `beforeL0` 削减约 50% 冗余 IPC `eval`，动作后以 `settleAndProbeL0Expression` 单次 `eval` 自适应等待异步 DOM 渲染落稳并回传最新 L0。
  3. **不可逆高风险动作硬件闸门 + 第 3 轮振荡硬熔断**：代码层默认拦截未授权的 `立即支付 / 确认扣款 / 确认转账 / 确认退票 / 删除账号` 等高危操作（`delegate` 自动转 `needs_human`，直调需用户确认后传 `confirmConsequential: true`）；同一控制态下 `A ↔ B` 振荡或回弹到第 3 轮直接硬拒绝执行，强制切换策略。
  4. **`agent_browser_delegate` 0-Token 完成度门禁 + 设置页快模型选择器**：拒绝 `loading` 未完成、上步报错未恢复、新错误横幅未处理或请求结构化输出却空手而归的“假 `done`”，连续 2 次卡顿自动注入交互控件树升级；前端「设置 → 设备 → 浏览器」新增「浏览器执行快模型」选择器。
  5. **0-Token 参数化工作流重放（`SiteWorkflowStore`）**：按域名持久化语义级（无 `@eN` 脆弱引用）`{{slot}}` 参数化工作流模板，同类任务二次执行 **0 LLM 调用**秒级重放，页面改版连续失配自动淘汰并无缝回退快模型子循环。
  6. **多标签页并行结构化提取（`agent_browser_extract({ urls })`）**：支持单次传入 1–4 个 URL，自动并发开启临时后台标签页加载与结构化提取，`finally` 确保关闭全部临时标签并恢复原前台标签。
* **后续可选（独立引擎微调）**：`ChromeCdpAdapter` 原生 CDP 层 `nativeScopedSnapshot` / `nativeImeInput` 能力位点亮（框架层零改动自动切换）。
