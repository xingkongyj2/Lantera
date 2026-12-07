# 兰台内置浏览器自动化卡顿诊断与通用架构优化方案

> **适用范围**：通用网页自动化（不针对任何特定站点硬编码），覆盖复杂联想下拉框、模态遮罩弹窗、超大 DOM 列表、中文输入法事件、以及长链路表单/下单流程。
> **状态**：规划方案（待分阶段实施）

---

## 一、问题复盘与实测数据诊断

基于真实对话日志（12306 买票流程）的毫秒级拆解，本次体验“在选站点徘徊 + 点击极慢”并不是某一个单点故障，而是**交互失灵**与**调度架构延迟**叠加造成的。

### 1.1 毫秒级耗时真相：浏览器并不慢，95% 时间耗在大模型串行往返

| 阶段 | 总耗时 | 工具调用数 | 浏览器实际执行时间 | **大模型思考 + 网络往返** |
| :--- | :---: | :---: | :---: | :---: |
| **第 1 轮**（打开 12306 → 选站查票 → 弹出登录框） | **243.2 秒** | 28 次 | **7.8 秒（3.2%）** | **235.4 秒（96.8%）** |
| **第 2 轮**（登录后 → 选乘车人 → 提交 → 支付排查） | **538.9 秒** | 60 次 | 48.4 秒*（剔除 1 次 30.1s 等待超时后仅 **18.3 秒 / 3.4%**） | **~480 秒（约 90%）** |

* 单次 `click` 实际平均执行只需 **0.12–0.34 秒**，`snapshot` 只需 **0.08 秒**。
* 每执行一个小动作，平均要等待大模型思考 **8.07 秒**（中位数 **7.15 秒**）。
* 88 次工具调用中 **82 次严格串行**；同时 28 次 `snapshot`/`open` 在历史上下文中累计沉淀了 **294 KB** 过期页面 DOM 树（总工具响应 368 KB），导致**上下文雪崩**：前 15 步平均思考 **5.88 秒**，后 15 步翻倍涨至 **11.12 秒**（单步最慢 **19.55 秒**）。

### 1.2 暴露出的 5 大通用框架短板（对应当前代码定位）

1. **默认仍跑在外部黑盒引擎 `agent-browser` 上**
   * [config.ts](../server/browser/config.ts#L48-L50) 当前默认返回 `"agent-browser"`，而非兰台自研直连 CDP 的 `"chrome"` 引擎（[engines.ts](../server/browser/engines.ts#L1-L3)）。
   * 外部 `agent-browser 0.37.0` 存在明显缺陷：传 `selector: "#toolbar_Div"` 局部快照时依然吐出 39 KB 全页；每次 `snapshot` 会把全部 `@eN` 编号重排。
2. **中文 / 非 ASCII 输入缺失键盘与输入法事件链，且无下拉候选反馈**
   * 即使在自研 CDP 引擎中，[keyboard.ts](../server/browser/cdp/keyboard.ts#L465-L480) 的 `type()` 遇到非美式键盘字符（所有中文）与 [actions.ts](../server/browser/cdp/actions.ts#L275-L288) 的 `fill()` 一样，都只发 `Input.insertText`，**不会触发 `keydown` / `keyup` / `compositionend`**。
   * 国内网站（12306、携程、OA、政企、老组件库）的联想输入框大量依赖 `keyup` 或 `compositionend` 触发候选筛选；不触发时，输入“潜江”下拉框纹丝不动，AI 只能被迫去点“下一页”翻页盲找。
3. **快照缺乏「弹窗优先」与「局部/视口裁剪」，大页面截断致盲**
   * [snapshot.ts](../server/browser/cdp/snapshot.ts#L96-L107) 每次都拉整页 `Accessibility.getFullAXTree`，[shape.ts](../server/browser/shape.ts#L16) 限制 20 KB（`agent-browser` 通道由 [browser-tool-shape.ts](../server/browser-tool-shape.ts#L15) 限制 32 KB）。
   * 当页面弹出登录遮罩或模态框时，背景大表格瞬间吃光字符预算，前景弹窗里的按钮反而被截断，导致 AI 反复盲拍。
4. **缺少防空转机制与历史快照折叠**
   * 本次日志中 AI 在页面毫无变化时连续拍了 **3 次完全相同的快照**（每次 8 KB），并在站点面板连续翻页；现有 [loop-guard.ts](../server/host/loop-guard.ts) 只针对连续失败的 shell 命令，不拦截浏览器的“成功但无效空转”。
   * 已失效的历史快照长期留在上下文中，持续拖慢后续每一轮推理并浪费大量 Token。
5. **“一动一问”串行调度 + 重型主脑亲手点按钮**
   * 填写一个简单表单需要 6–10 轮完整大模型请求；用 `ultra` 高推理旗舰模型去决定“点哪个输入框、点哪个确认按钮”，相当于拿架构师去做流水线点击工。

---

## 二、目标架构：System-1 / System-1.5 / System-2 三层协同操控

兰台代码库中**已经内置了亚秒级决策引擎** `server/decider/`（支持 **Jev**、**Cloudflare Workers AI Clef**、**Gemini Decisions**、**OpenRouter** 与 **Custom**，[decider/index.ts](../server/decider/index.ts)、[decider/jev.ts](../server/decider/jev.ts)）。

Jev / Clef 单次支持最多 **255 个离散选项**（`JEV_MAX_OPTIONS = 255`），返回经过校准的概率分布 `{ choice, pTop, margin }`，耗时仅 **150–400 ms**。而 **80% 的浏览器交互本质上就是“从当前视口/弹窗的 20–150 个可见交互元素里选出最匹配的一个”以及“判断这一步是否成功/是否被弹窗拦住”**——这与 Jev 类决策模型的能力完美契合。

```mermaid
flowchart TD
    User["用户下达任务"] --> Sys2["System-2 主对话强模型 (Codex / Claude 等)"]
    Sys2 -->|"高层语义步骤 / 批量计划"| Dispatch["兰台浏览器编排层 (dispatch + batch + act)"]

    Dispatch -->|"确定性批量动作 (batch)"| CDP["自研 Chrome CDP 引擎 (中文事件链 / 弹窗优先快照 / 去重)"]
    Dispatch -->|"元素选择 / 下拉匹配 / 状态判断 (act)"| Sys1["System-1 快速决策层 (Jev / Clef / Gemini Decisions · 200ms)"]

    Sys1 -->|"置信度高 (pTop >= 0.80 且 margin >= 0.25)"| CDP
    Sys1 -->|"置信度低 / 验证码 / 复杂页面"| Fallback{"是否配置快模型执行器?"}

    Fallback -->|"是"| Sys15["System-1.5 浏览器专用快模型 / VLM (Flash / 非思考模型 · 1s)"]
    Fallback -->|"否"| Return2["携带顶层弹窗精简树/截图回交 System-2"]

    Sys15 -->|"独立滑动窗口闭环操作"| CDP
    Sys15 -->|"仅返回任务结果摘要"| Sys2
    CDP -->|"状态变化 / 下拉候选 / 遮挡浮层"| Dispatch
```

### 三层职责分工

| 层级 | 对应模型 / 模块 | 典型延迟 | 负责工作 | 什么时候交权 |
| :--- | :--- | :---: | :--- | :--- |
| **System 2（主脑）** | 用户当前主模型（Codex / Claude 等） | 5–15 秒 | 理解业务目标、多步规划、信息汇总、敏感操作确认 | 下发批量动作或语义步骤后交由下层跑完 |
| **System 1（快速选择）** | 现有 `Decider`（Jev / Cloudflare Clef / Gemini Decisions / Custom） | **0.15–0.4 秒** | 在 ≤255 个可见元素中选目标 `ref`、从弹出下拉列表中匹配候选项、判断操作是否被遮罩/登录框阻断 | `pTop` 或 `margin` 低于阈值、遇到验证码/报错时自动升级 |
| **System 1.5（可选快执行器）** | 轻量快模型 / VLM（Gemini Flash / Qwen-VL-Flash / DeepSeek 非思考 / 低推理档位） | **0.8–1.5 秒** | 自主跑完多步视觉/DOM 混合子任务（独立隔离上下文 + 滑动窗口快照） | 完成子任务或需要人工登录/付款时向主脑汇报 |

---

## 三、分阶段详细改造方案

### Phase 1：自研 Chrome CDP 底座扶正 + 交互原语自愈（无外部模型依赖，通用提速与防卡死）

> **目标**：先彻底消除“选站卡死、弹窗截断、空拍死循环”等硬伤，即便不配置任何额外快速模型也能稳定提速 2–3 倍。

#### 1.1 推进自研 Chrome CDP 引擎为默认（保留回退开关）
* **涉及文件**：[server/browser/config.ts](../server/browser/config.ts)、[server/browser/engines.ts](../server/browser/engines.ts)、[server/host/browser.ts](../server/host/browser.ts)
* **改法**：
  * 对自研 `"chrome"` 引擎补齐稳定度验证后，将默认引擎切至 `"chrome"`（同时保留 `config.json` 中 `browserEngine.engine: "agent-browser"` 的应急回退能力），避免继续受制于外部 `agent-browser` 黑盒限制。

#### 1.2 中文 / 非 ASCII 输入完整事件链 + 下拉候选项自动回报
* **涉及文件**：[server/browser/cdp/keyboard.ts](../server/browser/cdp/keyboard.ts)、[server/browser/cdp/actions.ts](../server/browser/cdp/actions.ts)、[server/browser/dispatch.ts](../server/browser/dispatch.ts)
* **改法**：
  * **输入法事件补全**：在 `keyboard.type()` 处理非 US 键盘字符，以及 `actions.fill()` 调用 `insertText()` 后，在当前焦点元素上补发规范的组合/键盘语义事件（`compositionstart` → `insertText` → `compositionend` + 末尾 `KeyboardEvent("keyup")` 兜底），让监听 `keyup`/`compositionend` 的旧式联想组件自动触发筛选。
  * **联想下拉自动探针**：`fill` / `type` 执行完成后等待一个极短帧（~120ms），自动探测焦点附近或高 `z-index` 新出现/变化的可见浮层（`[role="listbox"]`、`[role="option"]`、`.dropdown`/`.suggest`/浮层 `<li>`），将前 8–12 个匹配候选项及其 `ref`/文本直接附带在动作结果中（例如：`Popup options visible: [e412] 潜江(QJN), [e413] 潜江北...`），若未筛选出输入词则明确提示“下拉框未按输入筛选，建议尝试拼音首字母或点击列表项”。

#### 1.3 弹窗优先（Overlay-First）+ 真正的局部/视口/交互快照
* **涉及文件**：[server/browser/cdp/snapshot.ts](../server/browser/cdp/snapshot.ts)、[server/browser/shape.ts](../server/browser/shape.ts)、[server/browser/tools.ts](../server/browser/tools.ts)、[server/browser/dispatch.ts](../server/browser/dispatch.ts)
* **改法**：
  * 扩展 `agent_browser_snapshot` 入参：
    * `selector?: string` / `ref?: string`：只快照目标 DOM 子树（在 CDP 中按 `backendDOMNodeId` 定位子树根，避免全页拉取后截断）。
    * `scope?: "auto" | "viewport" | "overlay" | "full"`（默认 `"auto"`）：
      * 自动探测当前页面是否存在激活态模态弹窗 / 高 `z-index` 遮罩浮层（`aria-modal="true"`、`dialog[open]`、或覆盖视口中心的大遮罩之上最顶层可见容器）；
      * 存在时自动置顶输出**前景弹窗完整交互树**，背景页面仅保留一行提示，确保 20 KB 预算 100% 给到真正能点的按钮。
    * `interactiveOnly?: boolean`：过滤非交互纯展示文本，进一步将大页面快照体积压缩 70%–85%。

#### 1.4 点击遮挡自动附带顶层浮层 + 空拍去重 & 翻页死循环熔断
* **涉及文件**：[server/browser/cdp/actions.ts](../server/browser/cdp/actions.ts)、[server/browser/dispatch.ts](../server/browser/dispatch.ts)
* **改法**：
  * **遮挡即回报**：当 `receivesClick` 检测到目标被 `<div.mask>` 等元素挡住时，不再只报一句错误，而是自动定位该遮挡层上方最顶层的可见容器，顺带返回其中前 15 个可点击元素的精简列表（如登录/关闭/确认按钮），省掉 AI 瞎猜 `selector` 重拍快照的 2–3 轮。
  * **快照去重（No-op Snapshot Guard）**：在 Tab 会话态缓存上一次快照的 `(url, scope, treeHash)`；如果页面没有发生变更且模型再次调用相同参数 `snapshot`，直接返回极短文本（`Unchanged since last snapshot (refs e1..eN still valid). Do not re-snapshot; act directly, take a screenshot, or use eval.`）。
  * **翻页/重复点击熔断**：记录最近 5 次动作签名；同一按钮/“下一页”类控件连续点击 ≥3 次且目标未出现时，在动作结果尾部注入纠偏提示（建议改用输入筛选、快捷键或 `eval` 读取控件数据）。

#### 1.5 通用浏览器操控策略提示词升级
* **涉及文件**：[server/browser/prompt.ts](../server/browser/prompt.ts)、[server/browser-engine.ts](../server/browser-engine.ts#L710-L711)
* **改法**：精简加入 4 条跨网站通用规则：
  1. 填表单/连贯操作优先合并使用批量工具（Phase 2 引入），减少单步往返；
  2. 遇到地址/日期/联想选择器时，优先输入关键字（必要时用拼音/缩写）+ 选中候选或 `Enter`，禁止机械点击“下一页”翻找超过 2 次；
  3. 快照截断或报错被遮挡时，优先拉取局部/弹窗快照或带图观察（`includeImage: true`），禁止重复空拍全页树；
  4. `wait` 超时尽量控制在 5–10 秒，及时根据页面报错或网络状态调整，不做 30 秒死等。

---

### Phase 2：动作批处理（Action Batching）+ 历史快照滑动窗口折叠

> **目标**：把 20–30 轮串行往返压到 5–8 轮，同时彻底消除后半程的上下文雪崩变慢。

#### 2.1 新增通用批量微动作工具 `agent_browser_batch`
* **涉及文件**：[server/browser/tools.ts](../server/browser/tools.ts)、[server/browser/dispatch.ts](../server/browser/dispatch.ts)
* **工具契约**：
  ```ts
  agent_browser_batch: {
    steps: Array<
      | { action: "click"; ref?: string; selector?: string; x?: number; y?: number }
      | { action: "fill"; ref?: string; selector?: string; text: string; submit?: boolean; pickOption?: string }
      | { action: "type"; ref?: string; selector?: string; text: string; clear?: boolean }
      | { action: "press"; key: string }
      | { action: "select"; ref?: string; selector?: string; values: string[] }
      | { action: "check"; ref?: string; selector?: string; checked?: boolean }
      | { action: "wait"; ms?: number; text?: string; selector?: string; load?: "domcontentloaded" | "load" | "networkidle"; timeoutMs?: number }
      | { action: "scroll"; dx?: number; dy?: number }
    >; // 上限 12 步
    snapshotAtEnd?: boolean; // 跑完或中断后是否直接附带精简快照，省一轮 snapshot 调用
    tab?: string;
  }
  ```
* **关键安全与中断语义**：
  * 本地 CDP 引擎顺序极速执行（整批表单通常 0.3–0.8 秒跑完）；
  * 支持 `fill` 的可选 `pickOption`：填完后若弹出下拉列表，自动按文本匹配点击候选项，彻底一气呵成解决“出发地/目的地选择”；
  * 任何一步遇到**元素缺失、被遮挡、JS Dialog、意外页面跳转（后续 `ref` 失效）或报错**，立即中止后续步骤，精准回报“第 `k/N` 步成功，第 `k+1` 步因何中断”以及当前最新页面摘要/快照。

#### 2.2 浏览器历史快照滑动窗口折叠
* **涉及文件**：驱动层消息构造（OpenAI-compat / API 引擎会话组装处，以及 Phase 4 独立浏览器子循环；对于 Codex / Claude CLI 原生会话则通过 Phase 1 缩小单次快照 + Phase 3/4 隔离上下文实现同等收益）
* **改法**：
  * 仅保留最近 **1–2 份**完整 `agent_browser_snapshot` / `agent_browser_open` 树；
  * 更早的历史快照自动替换为单行摘要（`[Earlier snapshot collapsed: "中国铁路12306" at https://www.12306.cn/index/]`），杜绝 294 KB 过期 DOM 长期滞留上下文。

---

### Phase 3：接入 Jev / Clef 极速决策层（System-1 快速元素选择与语义执行）

> **目标**：把兰台现有的 `server/decider/`（Jev / Cloudflare Workers AI Clef / Gemini Decisions / OpenRouter / Custom）深度融入浏览器操控，实现 **200ms 级元素定位与候选匹配**。

#### 3.1 扩展 `DeciderJob` 支持浏览器快速选择
* **涉及文件**：
  * [server/decider/types.ts](../server/decider/types.ts)（`DeciderJob` 新增 `"browserSelect"`）
  * [server/decider/index.ts](../server/decider/index.ts)（支持该 job 的开关与配额统计）
  * [src/components/DecisionModelSettings.tsx](../src/components/DecisionModelSettings.tsx) + [zh.json](../src/locales/zh.json) / [en.json](../src/locales/en.json)（在「设置 → 判断与提取」下增加“浏览器快速元素选择”开关）

#### 3.2 新增语义动作原语 `agent_browser_act`（由 Jev/Clef 驱动的亚秒级执行器）
* **新增模块**：`server/browser/fast-select.ts`，接入 [server/browser/dispatch.ts](../server/browser/dispatch.ts) 与 [server/browser/tools.ts](../server/browser/tools.ts)
* **工作流**：
  1. 主模型下发语义意图，例如：
     * 单个意图：`agent_browser_act({ goal: "点击立即预订按钮" })`
     * 组合表单意图：`agent_browser_act({ steps: [{ intent: "出发地输入框", text: "武汉", pick: "武汉" }, { intent: "目的地输入框", text: "潜江", pick: "潜江" }, { intent: "查询按钮" }] })`
  2. 本地 CDP 抽取当前前景弹窗或视口内的**紧凑候选表**（按可见性、可点击性排序，截断至 `≤ 250` 项，加上兜底选项 `NONE: "页面上没有匹配目标的元素或被弹窗/验证码阻挡"`），格式如：
     ```json
     {
       "e12": "[textbox] 出发地 (placeholder: 简拼/全拼/汉字)",
       "e15": "[textbox] 目的地 (value: 空)",
       "e20": "[button] 查询",
       "NONE": "当前页面无可匹配元素 / 被登录框或验证码阻挡"
     }
     ```
  3. 调用 `decider.ask("browserSelect", { state, questions: { target: { type: "choice", instructions, options } } })`：
     * **命中且高置信**（`choice !== "NONE" && pTop >= 0.80 && margin >= 0.25`）：本地立即执行点击/填表；若填表后弹出候选项且需要 `pick`，再在 ~200ms 内用 `decider` 从弹出列表里选出最匹配项并点击！
     * **低置信 / 选到 `NONE` / 遇到登录框或验证码**：不胡乱盲点，立刻把 Top-5 候选 + 当前弹窗精简树交回主模型处理（安全降级）。
  4. **无配置时的优雅降级**：若用户未开启 Jev / Workers AI / Custom Decider，自动使用本地确定性文本/aria-label 精确匹配；匹配不到时明确提示主模型改用 `ref` / `batch`。

> **为什么这一步性价比极高？**
> 1. 复用兰台**已写好且测通的** `Jev` / `Cloudflare Workers AI（免费额度 Clef）` / `Gemini Decisions` / `Custom` 全部后端，无需再造一套鉴权与设置体系；
> 2. 带概率阈值门控（`pTop` + `margin`），**高置信快进、低置信退回主脑**，既快又不会乱点出错；
> 3. 对用户现成的 Codex / Claude 订阅完全透明，主模型只需发一条语义指令，省掉十几轮 8 秒级往返。

---

### Phase 4（进阶）：可选「浏览器专用快模型子执行器」（System-1.5）

> **目标**：解决 Jev/Clef 不擅长的场景（需要看截图视觉定位、多步探索、读动态表格筛选最优项如“找 10 点左右有票的 G/D 车次”）。

* **设计思路**：
  * 在设置中增加可选的「浏览器执行模型」配置（可选择用户已配置的任意快模型，例如 `Gemini Flash`、`Qwen-VL-Flash`、`DeepSeek` 非思考、或主引擎的低推理快速档位）。
  * 暴露高层工具 `agent_browser_task({ goal, maxSteps, returnFormat })`：
    * 主模型只需把整段网页操作外包给子执行器；
    * 子执行器运行在**独立的轻量 ReAct 循环**中，天然叠加 **Phase 1（原语自愈）+ Phase 2（批处理 + 滑动窗口快照折叠）+ Phase 3（Jev 极速点选）+ 按需带标注截图视觉定位**；
    * 遇到需人工登录/验证码/付款时透传现有的 `request_sign_in` 卡片；完成后只把结构化结果（如筛选出的车次与当前停驻状态）交回主对话，主对话上下文零污染。

---

## 四、预期提速效果对比（以本次 12306 买票第 1 轮为例）

| 方案阶段 | 预计主模型往返次数 | 单步平均耗时 | 预计总耗时 | 相对现状提速 |
| :--- | :---: | :---: | :---: | :---: |
| **现状（agent-browser + 单步串行 + ultra 主脑）** | 28 轮 | ~8.4 秒 | **~243 秒（4 分钟）** | 1× |
| **Phase 1 完成后**（自研 CDP + 中文事件链 + 弹窗优先 + 去重） | ~12–15 轮 | ~6.0 秒 | **~75–90 秒** | ~3× |
| **Phase 1 + 2 完成后**（+ 批量动作 `batch` + 快照折叠） | ~5–7 轮 | ~5.5 秒 | **~30–40 秒** | ~6–8× |
| **Phase 1 + 2 + 3 完成后**（+ Jev/Clef System-1 极速语义点选） | ~2–3 轮（+ 5–8 次 0.2s Jev） | 主脑 5s / Jev 0.25s | **~15–20 秒** | **~12–16×** |
| **Phase 1–4 全部完成后**（+ 浏览器专用快模型/VLM 子执行器） | 主脑 1 轮（子执行器 4–6 轮 × 1.2s） | ~1.2 秒 | **~10–15 秒** | **~16–24×** |

---

## 五、隔离验证计划（实施时按 [verification/README.md](verification/README.md) 执行）

后续动手改造时，为每个 Phase 配套自动化单测与隔离 HTML 夹具验证（不触碰 `~/.lantera` 真实数据）：

1. **中文联想下拉夹具测试**：页面仅监听 `keyup` / `compositionend` 触发过滤弹窗，验证 `fill` / `type` 能正确筛出中文候选项并在返回结果中携带候选列表；
2. **大 DOM + 模态遮罩夹具测试**：页面包含 500 行长表格（>50 KB）+ 顶层登录模态框与半透明 mask，验证 `snapshot(scope: "auto")` 将弹窗按钮置顶输出，且 `click` 被遮挡时自动附带顶层浮层交互项；
3. **空拍去重与死循环熔断测试**：连续 2 次无变化 `snapshot` 返回短提示；连续 3 次点击分页按钮触发策略纠偏提示；
4. **`agent_browser_batch` 中断语义测试**：验证 5 步表单批处理正常在 <1 秒内一次跑完，且在第 3 步遇到 JS Dialog / 页面跳转 / 元素遮挡时立即中止并准确回报现场；
5. **Jev / Clef 集成测试（Mock Decider）**：验证高置信（`pTop >= 0.80`）自动点击成功，低置信（`pTop < 0.80`）或 `NONE` 严格降级回交主模型，绝不误点。

---

## 六、动手前待确认的设计决策

1. **实施节奏**：先一次性落地 **Phase 1 + Phase 2 + Phase 3**（自研 CDP 底座优化 + 批量动作 + 接入现有 Jev/Clef 快速选择），还是把 **Phase 4（浏览器专用快模型/VLM 子执行器）** 也纳入同一轮？
2. **默认引擎切换**：是否直接将 `browserEngine.engine` 默认从 `agent-browser` 切到自研 Chrome CDP 引擎（保留配置项可随时切回）？
3. **快速选择模型默认后端**：优先适配哪家快模型（Cloudflare Workers AI 免费 Clef / Jev / Gemini / 国内快模型 API 如 DeepSeek、Qwen Flash）？
