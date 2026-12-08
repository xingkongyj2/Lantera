#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

ARCH="all"
CLEAN_MODE="none"
INSTALL_MODE="auto"
PUBLISH=0
NO_SIGN=0
NOTES=""
PROXY_URL=""
NO_PROXY_AUTO=0

usage() {
  cat <<'EOF'
用法: ./build-mac.sh [选项]

选项:
  --arch <all|arm64|x64>  打包目标架构（默认: all，同时打 arm64 与 x64）
  --clean                 打包前清理旧的构建与 release 产物（保留原生下载缓存）
  --clean-all             打包前执行完整清理（含 dist-native，需重新准备原生组件）
  --install               强制先执行 pnpm install
  --skip-install          跳过依赖完整性检查与自动安装
  --no-sign               关闭代码签名自动查找（本地无证书快速出包）
  --publish               打包完成后自动上传到缤纷云并更新 latest.json（需配置 .env.bitiful）
  --notes <文本>          写入 release/latest.json 的更新说明
  --proxy <URL>           显式指定 HTTP/HTTPS 代理（如 http://127.0.0.1:7890）
  --no-proxy              不自动继承 macOS 系统代理
  -h, --help              显示此帮助信息
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --arch)
      [ "$#" -ge 2 ] || { echo "错误: --arch 需要参数（all|arm64|x64）" >&2; exit 2; }
      ARCH="$2"
      shift
      ;;
    --arch=*)
      ARCH="${1#--arch=}"
      ;;
    --clean) CLEAN_MODE="output" ;;
    --clean-all) CLEAN_MODE="all" ;;
    --install) INSTALL_MODE="force" ;;
    --skip-install) INSTALL_MODE="skip" ;;
    --no-sign) NO_SIGN=1 ;;
    --publish) PUBLISH=1 ;;
    --notes)
      [ "$#" -ge 2 ] || { echo "错误: --notes 需要提供说明文本" >&2; exit 2; }
      NOTES="$2"
      shift
      ;;
    --notes=*)
      NOTES="${1#--notes=}"
      ;;
    --proxy)
      [ "$#" -ge 2 ] || { echo "错误: --proxy 需要提供代理地址" >&2; exit 2; }
      PROXY_URL="$2"
      shift
      ;;
    --proxy=*)
      PROXY_URL="${1#--proxy=}"
      ;;
    --no-proxy) NO_PROXY_AUTO=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

case "$ARCH" in
  all|arm64|x64) ;;
  *)
    echo "错误: 不支持的架构 '$ARCH'，仅支持 all、arm64 或 x64。" >&2
    exit 2
    ;;
esac

if [ "$(uname -s)" != "Darwin" ]; then
  echo "错误: build-mac.sh 仅支持在 macOS 上运行。" >&2
  exit 1
fi

step_index=0
total_steps=10
START_TS="$(date +%s)"

log_info() {
  printf '\033[1;34m[Lantera macOS]\033[0m %s\n' "$*"
}

log_ok() {
  printf '\033[1;32m[Lantera macOS]\033[0m %s\n' "$*"
}

log_warn() {
  printf '\033[1;33m[Lantera macOS]\033[0m %s\n' "$*" >&2
}

log_err() {
  printf '\033[1;31m[Lantera macOS]\033[0m %s\n' "$*" >&2
}

run_step() {
  local title="$1"
  shift
  step_index=$((step_index + 1))
  local t0 t1 elapsed
  t0="$(date +%s)"
  printf '\n\033[1;36m==> [%d/%d] %s\033[0m\n' "$step_index" "$total_steps" "$title"
  "$@"
  t1="$(date +%s)"
  elapsed=$((t1 - t0))
  log_ok "完成: ${title}（耗时 ${elapsed}s）"
}

node_major() {
  local bin="$1"
  local ver
  ver="$("$bin" -p 'process.versions.node' 2>/dev/null || true)"
  case "$ver" in
    ''|*[!0-9.]*) return 1 ;;
  esac
  echo "${ver%%.*}"
}

find_node24() {
  local current major
  current="$(command -v node 2>/dev/null || true)"
  if [ -n "$current" ] && [ -x "$current" ]; then
    major="$(node_major "$current" || true)"
    if [ -n "$major" ] && [ "$major" -ge 24 ] 2>/dev/null; then
      echo "$current"
      return 0
    fi
  fi

  local candidates=""
  local p ver
  for p in \
    "${NVM_DIR:-$HOME/.nvm}"/versions/node/v*/bin/node \
    "$HOME"/.local/share/fnm/node-versions/v*/installation/bin/node \
    "$HOME/Library/Application Support/fnm"/node-versions/v*/installation/bin/node \
    /opt/homebrew/opt/node*/bin/node \
    /opt/homebrew/bin/node \
    /usr/local/bin/node; do
    [ -x "$p" ] || continue
    ver="$("$p" -p 'process.versions.node' 2>/dev/null || true)"
    [ -n "$ver" ] || continue
    major="${ver%%.*}"
    if [ "$major" -ge 24 ] 2>/dev/null; then
      candidates="${candidates}${ver} ${p}
"
    fi
  done

  if [ -z "$candidates" ]; then
    return 1
  fi
  printf '%s' "$candidates" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | cut -d' ' -f2-
}

detect_mac_proxy() {
  local scutil_out enabled host port
  scutil_out="$(scutil --proxy 2>/dev/null || true)"
  [ -n "$scutil_out" ] || return 1

  enabled="$(printf '%s\n' "$scutil_out" | awk '/HTTPSEnable[[:space:]]*:/ {print $3; exit}')"
  if [ "$enabled" = "1" ]; then
    host="$(printf '%s\n' "$scutil_out" | awk '/HTTPSProxy[[:space:]]*:/ {print $3; exit}')"
    port="$(printf '%s\n' "$scutil_out" | awk '/HTTPSPort[[:space:]]*:/ {print $3; exit}')"
    if [ -n "$host" ] && [ -n "$port" ]; then
      echo "http://${host}:${port}"
      return 0
    fi
  fi

  enabled="$(printf '%s\n' "$scutil_out" | awk '/HTTPEnable[[:space:]]*:/ {print $3; exit}')"
  if [ "$enabled" = "1" ]; then
    host="$(printf '%s\n' "$scutil_out" | awk '/HTTPProxy[[:space:]]*:/ {print $3; exit}')"
    port="$(printf '%s\n' "$scutil_out" | awk '/HTTPPort[[:space:]]*:/ {print $3; exit}')"
    if [ -n "$host" ] && [ -n "$port" ]; then
      echo "http://${host}:${port}"
      return 0
    fi
  fi
  return 1
}

NODE_BIN="$(find_node24 || true)"
if [ -z "$NODE_BIN" ]; then
  log_err "未找到 Node.js >= 24（项目要求 Node >= 24）。"
  log_err "请先通过 nvm / fnm / Homebrew 安装 Node 24+ 后再重试。"
  exit 1
fi
export PATH="$(dirname "$NODE_BIN"):$PATH"
NODE_VER="$("$NODE_BIN" -v)"

PNPM_CMD=()
if command -v pnpm >/dev/null 2>&1; then
  PNPM_CMD=(pnpm)
elif command -v corepack >/dev/null 2>&1; then
  PNPM_CMD=(corepack pnpm)
else
  log_err "未找到 pnpm 或 corepack。请先安装 pnpm（npm i -g pnpm@10.33.0 或 corepack enable）。"
  exit 1
fi
PNPM_VER="$("${PNPM_CMD[@]}" -v)"

APP_VERSION="$("$NODE_BIN" -p 'JSON.parse(require("node:fs").readFileSync("package.json","utf8")).version')"

if [ -n "$PROXY_URL" ]; then
  export HTTP_PROXY="$PROXY_URL"
  export HTTPS_PROXY="$PROXY_URL"
  export http_proxy="$PROXY_URL"
  export https_proxy="$PROXY_URL"
  export NODE_USE_ENV_PROXY=1
  log_info "使用指定代理: $PROXY_URL"
elif [ "$NO_PROXY_AUTO" -eq 0 ]; then
  if [ -n "${HTTPS_PROXY:-${https_proxy:-${HTTP_PROXY:-${http_proxy:-}}}}" ]; then
    export NODE_USE_ENV_PROXY=1
    log_info "已启用环境变量代理（NODE_USE_ENV_PROXY=1）"
  else
    SYS_PROXY="$(detect_mac_proxy || true)"
    if [ -n "$SYS_PROXY" ]; then
      export HTTP_PROXY="$SYS_PROXY"
      export HTTPS_PROXY="$SYS_PROXY"
      export http_proxy="$SYS_PROXY"
      export https_proxy="$SYS_PROXY"
      export NODE_USE_ENV_PROXY=1
      log_info "已自动继承 macOS 系统代理: $SYS_PROXY"
    fi
  fi
fi

if [ "$NO_SIGN" -eq 1 ]; then
  export CSC_IDENTITY_AUTO_DISCOVERY=false
fi

if [ "$PUBLISH" -eq 1 ]; then
  if [ ! -f "$ROOT_DIR/.env.bitiful" ] && { [ -z "${BITIFUL_ACCESS_KEY_ID:-}" ] || [ -z "${BITIFUL_SECRET_ACCESS_KEY:-}" ]; }; then
    log_err "已开启 --publish，但未检测到 .env.bitiful 或 BITIFUL_ACCESS_KEY_ID / BITIFUL_SECRET_ACCESS_KEY 环境变量。"
    log_err "请参考 .env.bitiful.example 创建 .env.bitiful，或去掉 --publish 改为生成本地 latest.json。"
    exit 1
  fi
fi

log_info "准备打包 Lantera v${APP_VERSION}（macOS / arch=${ARCH}）"
log_info "Node: ${NODE_VER} (${NODE_BIN}) | pnpm: ${PNPM_VER} | 签名跳过: $([ "$NO_SIGN" -eq 1 ] && echo 是 || echo 否)"

if [ "$CLEAN_MODE" = "all" ]; then
  log_info "执行完整清理（pnpm clean）..."
  "${PNPM_CMD[@]}" clean
elif [ "$CLEAN_MODE" = "output" ]; then
  log_info "清理旧的构建输出（保留 dist-native 缓存）..."
  rm -rf "$ROOT_DIR/dist" "$ROOT_DIR/dist-server" "$ROOT_DIR/dist-companion" "$ROOT_DIR/dist-electron" "$ROOT_DIR/release"
fi

needs_install=0
if [ "$INSTALL_MODE" = "force" ]; then
  needs_install=1
elif [ "$INSTALL_MODE" = "auto" ]; then
  if [ ! -d "$ROOT_DIR/node_modules" ] || [ ! -d "$ROOT_DIR/node_modules/electron/dist/Electron.app" ]; then
    needs_install=1
  fi
fi

if [ "$needs_install" -eq 1 ]; then
  log_info "安装项目依赖（pnpm install）..."
  "${PNPM_CMD[@]}" install
fi

run_step "编译前端与类型（pnpm build）" "${PNPM_CMD[@]}" build
run_step "构建后端服务包（pnpm build:server）" "${PNPM_CMD[@]}" build:server
run_step "构建 Companion Sidecar（pnpm build:companion）" "${PNPM_CMD[@]}" build:companion
run_step "准备 Android Platform Tools（pnpm build:android-tools）" "${PNPM_CMD[@]}" build:android-tools
run_step "准备 cloudflared（pnpm build:cloudflared）" "${PNPM_CMD[@]}" build:cloudflared

if [ "$ARCH" = "all" ]; then
  run_step "准备内置浏览器引擎（arm64 + x64）" "${PNPM_CMD[@]}" build:browser
  run_step "准备 DuckDB / resvg / 1Password 原生模块（arm64 + x64）" "${PNPM_CMD[@]}" build:duckdb
  run_step "准备 macOS CUA 驱动与 SDK（arm64 + x64）" "${PNPM_CMD[@]}" build:cua
  run_step "Electron Builder 打包 DMG / ZIP（arm64 + x64）" "${PNPM_CMD[@]}" exec electron-builder --mac --publish never
else
  export LANTERA_CUA_ARCHES="$ARCH"
  export LANTERA_CUA_ARCHES_PARTIAL=1
  run_step "准备内置浏览器引擎（darwin-${ARCH}）" "$NODE_BIN" scripts/prepare-browser.mjs --target "darwin-${ARCH}"
  run_step "准备 DuckDB / resvg / 1Password 原生模块（${ARCH}）" "${PNPM_CMD[@]}" build:duckdb
  run_step "准备 macOS CUA 驱动与 SDK（${ARCH}）" "${PNPM_CMD[@]}" build:cua
  run_step "Electron Builder 打包 DMG / ZIP（${ARCH}）" "${PNPM_CMD[@]}" exec electron-builder --mac "--${ARCH}" --publish never
fi

PUBLISH_ARGS=()
if [ "$PUBLISH" -eq 0 ]; then
  PUBLISH_ARGS+=(--manifest-only)
fi
if [ -n "$NOTES" ]; then
  PUBLISH_ARGS+=(--notes "$NOTES")
fi

if [ "$PUBLISH" -eq 1 ]; then
  run_step "上传发布包到缤纷云并更新 latest.json" "$NODE_BIN" scripts/publish-bitiful.mjs "${PUBLISH_ARGS[@]}"
else
  run_step "生成 release/latest.json 更新清单" "$NODE_BIN" scripts/publish-bitiful.mjs "${PUBLISH_ARGS[@]}"
fi

TOTAL_ELAPSED=$(( $(date +%s) - START_TS ))
printf '\n'
log_ok "macOS 打包完成！总耗时 ${TOTAL_ELAPSED}s"
log_info "输出目录: ${ROOT_DIR}/release"
for f in \
  "Lantera-${APP_VERSION}-arm64.dmg" \
  "Lantera-${APP_VERSION}-arm64.zip" \
  "Lantera-${APP_VERSION}-x64.dmg" \
  "Lantera-${APP_VERSION}-x64.zip" \
  "latest.json"; do
  if [ -f "$ROOT_DIR/release/$f" ]; then
    size_h="$(du -h "$ROOT_DIR/release/$f" | awk '{print $1}')"
    printf '  - release/%s (%s)\n' "$f" "$size_h"
  fi
done
