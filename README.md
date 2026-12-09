# 兰台 · Lantera

本地优先的多 Agent 桌面协作应用：把不同的 AI 助手当成联系人与团队成员，在桌面端与手机/局域网/节点小宝多设备间协同工作。

- **多平台客户端**：macOS（Apple Silicon `arm64` + Intel `x64`）、Windows（`x64`）
- **本地优先数据**：配置、会话记录、本地应用与工作区均保存在 `~/.lantera`
- **内置能力**：多 Bot 房间与部门分组、本地 AI 引擎与 API 模型、MCP / Skills、统一 E2B 云端桌面（阿里云 Agent Sandbox / PPIO / 自定义 E2B）与本机控制、内置浏览器、日程/Webhook 触发器、节点小宝（JDXB）私有网络互联与小团子视觉体系

## 下载安装包

- **GitHub Releases（三端汇总）**：https://github.com/xingkongyj2/Lantera/releases/latest
- **Bitiful 自动更新源**：https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json

客户端内置自动更新器，发布新版本后打开应用会自动检测并提示升级。

---

## 环境要求

- **Node.js**：`>= 24`（推荐 24 LTS）
- **pnpm**：`10.33.0`（项目 `packageManager` 已声明）
- **操作系统**：
  - 开发运行：macOS / Windows / Linux
  - 本地打包 macOS 双架构：macOS（需 Xcode Command Line Tools）
  - 本地打包 Windows：Windows x64（或直接通过下文的一键发布脚本交由 GitHub Actions 云端并行打包三端）

---

## 本地运行（开发模式）

### 1. 安装依赖

```bash
git clone https://github.com/xingkongyj2/Lantera.git
cd Lantera
pnpm install
```

### 2. 启动开发服务

需要同时启动后端与前端，按需启动 Electron 桌面壳（在 3 个终端窗口中分别执行）：

```bash
# 终端 1：启动本地 Harness 后端（默认监听 127.0.0.1:8799）
pnpm dev:server

# 终端 2：启动前端 Vite 开发服务器（默认 http://127.0.0.1:5199）
pnpm dev

# 终端 3：启动 Electron 桌面端（依赖上面两个服务）
pnpm dev:desktop
```

如果只需要在浏览器里调试前端界面，仅运行 `pnpm dev:server` 和 `pnpm dev`，访问 `http://127.0.0.1:5199` 即可。

### 3. 常用开发检查命令

```bash
pnpm typecheck       # 全量 TypeScript 类型检查（前端 + 后端 + phone-protocol）
pnpm lint            # oxlint 代码检查（零警告要求）
pnpm test            # 运行单测、Electron 测试与打包后服务端冒烟测试
pnpm check:electron  # Electron 主进程/预加载脚本语法检查
pnpm build           # 仅编译前端与后端静态产物（不打桌面安装包）
```

---

## 本地打包

打包产物默认输出在项目根目录的 `release/` 文件夹下。

### macOS（一步产出 Apple Silicon + Intel 双架构）

在 macOS 上执行：

```bash
pnpm package:mac
```

会在 `release/` 生成：
- `Lantera-<version>-arm64.dmg` / `Lantera-<version>-arm64.zip`（Apple Silicon）
- `Lantera-<version>-x64.dmg` / `Lantera-<version>-x64.zip`（Intel）
- `latest.json`（本地清单预览）

### Windows（x64）

在 Windows x64 上执行：

```bash
pnpm package:win
```

会在 `release/` 生成：
- `Lantera-<version>-setup.exe`（NSIS 一键安装包，同时用于自动更新）
- `Lantera-<version>-win-x64.zip`（便携压缩包）

### Linux（x64）

```bash
pnpm package:linux
```

> 说明：打包内置 Chromium 时默认优先走国内 `npmmirror` 镜像加速；在海外网络或 CI 环境可设置 `OMB_DISABLE_CHROME_MIRROR=1` 直连官方源。

---

## 一键发布三端（macOS arm64 + macOS x64 + Windows x64）

仓库已配置好 GitHub Actions 全自动发布流水线（[.github/workflows/release.yml](.github/workflows/release.yml)）与一键发布脚本（[release.sh](release.sh)）。

### 日常发版（只需一条命令）

```bash
# 1. 自动版本号 +0.0.1（如 0.0.3 -> 0.0.4），提交当前改动并推送触发三端打包发布
./release.sh

# 2. 带更新说明发版（自动写入 Bitiful latest.json 与 GitHub Release）
./release.sh "修复若干问题，新增 xxx 功能"

# 3. 推送后在终端实时跟踪 GitHub Actions 构建进度
./release.sh "修复若干问题" -w

# 4. 手动指定目标版本号（覆盖默认的 +0.0.1）
./release.sh -v 0.1.0 -m "首个 0.1 版本"

# 5. 预演模式（仅打印计划，不改文件、不提交、不推送）
./release.sh --dry-run
```

等价的 npm 命令：`pnpm release`（参数相同，如 `pnpm release -m "更新说明" -w`）。

### 执行 `./release.sh` 后会自动发生什么？

1. 自动读取 `package.json` 的 `version` 并 `+0.0.1`，先校验本地与远端不存在同名 `v<version>` 标签；
2. 更新 `package.json` 版本号，将当前工作区改动一起 `git add -A` 并提交；
3. 创建 `v<version>` 标签并推送分支与标签到 `origin`；
4. 自动触发 GitHub Actions 并行构建（全程约 10 分钟）：
   - `macos-15` Runner：打包 macOS `arm64` + `x64`（`.dmg` + `.zip`）
   - `windows-latest` Runner：原生打包 Windows `x64`（`-setup.exe` + `-win-x64.zip`）
   - `ubuntu-latest` Runner：合并三端产物，一次性原子上传至 Bitiful S4 并更新 `latest.json`，同时自动创建/更新同版本 GitHub Release。

也可以在 GitHub 仓库的 **Actions → Release (macOS arm64 + x64 & Windows x64) → Run workflow** 页面手动点击触发。

### 发布密钥与存储配置

- **Bitiful S4 存储桶**：`mayjfiles`，目录前缀 `lantera/releases`
- **客户端更新地址**：`https://mayjfiles.s3.bitiful.net/lantera/releases/latest.json`
- **GitHub Actions 加密 Secrets**（在仓库 `Settings → Secrets and variables → Actions` 管理，**切勿写入代码**）：
  - `BITIFUL_ACCESS_KEY_ID`：缤纷云 S4 子账户 AccessKey（需对 `mayjfiles` 具备读、写权限）
  - `BITIFUL_SECRET_ACCESS_KEY`：缤纷云 S4 子账户 SecretKey
  - `CSC_LINK` / `CSC_KEY_PASSWORD`（可选）：macOS Apple Developer 签名证书与密码；未配置时自动以无证书模式打包
- **本地手动上传到 Bitiful（可选）**：
  复制 `.env.bitiful.example` 为 `.env.bitiful`（已加入 `.gitignore`）并填入子账户 AK/SK 后运行：
  ```bash
  pnpm publish:bitiful:dry  # 预演校验本地 release/ 产物与 latest.json
  pnpm publish:bitiful      # 上传本地 release/ 产物并合并更新线上 latest.json
  ```

---

## 开源许可

本项目基于 [Apache License 2.0](LICENSE) 发布，相关第三方组件声明见 [NOTICE](NOTICE) 与 `third_party/` 目录。
