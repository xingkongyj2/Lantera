#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT_REAL="$(cd -- "$ROOT_DIR" && pwd -P)"
STATE_DIR="$ROOT_DIR/.lantera-scratch/dev"

BACKEND_PORT="${OMB_PORT:-${OGB_PORT:-8799}}"
WEBHOOK_PORT="${OMB_WEBHOOK_PORT:-$((BACKEND_PORT + 1))}"
FRONTEND_PORT="${OMB_UI_PORT:-5199}"

BACKEND_PID_FILE="$STATE_DIR/backend.pid"
FRONTEND_PID_FILE="$STATE_DIR/frontend.pid"
DESKTOP_PID_FILE="$STATE_DIR/desktop.pid"

BACKEND_LOG="$STATE_DIR/backend.log"
FRONTEND_LOG="$STATE_DIR/frontend.log"
DESKTOP_LOG="$STATE_DIR/desktop.log"

STOP_ONLY=0
WITH_DESKTOP=1

usage() {
  cat <<'EOF'
用法: ./start.sh [--no-desktop] [--stop] [--help]

  (默认)        先终止正在运行的前后端与 Electron 桌面端，再重新启动全部服务与桌面端。
  --no-desktop  仅重启后端与前端服务，不启动 Electron 桌面端。
  --stop        仅停止正在运行的前后端及 Electron 桌面端进程。
EOF
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --desktop) WITH_DESKTOP=1 ;;
    --no-desktop) WITH_DESKTOP=0 ;;
    --stop) STOP_ONLY=1 ;;
    -h|--help) usage; exit 0 ;;
    *)
      echo "未知参数: $1" >&2
      usage >&2
      exit 2
      ;;
  esac
  shift
done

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
  # macOS BSD sort lacks -V; sort numerically across major.minor.patch.
  printf '%s' "$candidates" | sort -t. -k1,1n -k2,2n -k3,3n | tail -n 1 | cut -d' ' -f2-
}

ancestor_pids() {
  local cur="$$"
  local seen=" "
  local ppid
  while [ -n "$cur" ] && [ "$cur" -gt 1 ] 2>/dev/null; do
    case "$seen" in
      *" $cur "*) break ;;
    esac
    seen="${seen}${cur} "
    echo "$cur"
    ppid="$(ps -o ppid= -p "$cur" 2>/dev/null | tr -d '[:space:]' || true)"
    cur="$ppid"
  done
}

read_pid_file() {
  local file="$1"
  [ -f "$file" ] || return 0
  local pid
  pid="$(tr -d '[:space:]' < "$file" 2>/dev/null || true)"
  case "$pid" in
    ''|*[!0-9]*) return 0 ;;
  esac
  if kill -0 "$pid" 2>/dev/null; then
    echo "$pid"
  fi
}

listening_pids() {
  local port="$1"
  lsof -nP -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true
}

pid_in_repo() {
  local pid="$1"
  local cmd="$2"
  case "$cmd" in
    *"$ROOT_DIR"*|*"$ROOT_REAL"*) return 0 ;;
  esac
  local cwd
  cwd="$(lsof -a -d cwd -p "$pid" -Fn 2>/dev/null | sed -n 's/^n//p' | head -n 1 || true)"
  [ "$cwd" = "$ROOT_DIR" ] || [ "$cwd" = "$ROOT_REAL" ]
}

collect_target_pids() {
  local ancestors
  ancestors="$(ancestor_pids | tr '\n' ' ')"
  local raw=""

  raw="${raw}$(read_pid_file "$BACKEND_PID_FILE")
"
  raw="${raw}$(read_pid_file "$FRONTEND_PID_FILE")
"
  if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
    raw="${raw}$(read_pid_file "$DESKTOP_PID_FILE")
"
  fi

  local port
  for port in "$BACKEND_PORT" "$WEBHOOK_PORT" "$FRONTEND_PORT"; do
    raw="${raw}$(listening_pids "$port")
"
  done

  local ps_out line pid cmd matched
  ps_out="$(ps -axo pid=,command= 2>/dev/null || true)"
  while IFS= read -r line; do
    line="$(printf '%s' "$line" | sed 's/^[[:space:]]*//')"
    [ -n "$line" ] || continue
    pid="${line%% *}"
    cmd="${line#* }"
    case "$pid" in
      ''|*[!0-9]*) continue ;;
    esac
    [ "$pid" -gt 1 ] || continue
    case " $ancestors " in
      *" $pid "*) continue ;;
    esac

    matched=0
    case "$cmd" in
      node\ *|*/node\ *|pnpm\ *|*/pnpm\ *)
        case "$cmd" in
          *"server/dev-server.ts"*|*"server/index.ts"*|*"node_modules/vite/bin/vite.js"*|*"pnpm dev:server"*|*"pnpm dev"*)
            case "$cmd" in
              *"pnpm dev:desktop"*)
                if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
                  matched=1
                fi
                ;;
              *) matched=1 ;;
            esac
            ;;
          *"node_modules/.bin/electron"*|*"node_modules/electron/cli.js"*)
            if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
              matched=1
            fi
            ;;
        esac
        ;;
      *"Electron.app/Contents/MacOS/Electron"*)
        if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
          matched=1
        fi
        ;;
    esac

    if [ "$matched" -eq 1 ] && pid_in_repo "$pid" "$cmd"; then
      raw="${raw}${pid}
"
    fi
  done <<EOF
$ps_out
EOF

  printf '%s' "$raw" | awk -v anc=" $ancestors " '/^[0-9]+$/ && $1 > 1 && index(anc, " " $1 " ") == 0 && !seen[$1]++ { print $1 }'
}

ports_busy() {
  local port pids
  for port in "$BACKEND_PORT" "$WEBHOOK_PORT" "$FRONTEND_PORT"; do
    pids="$(listening_pids "$port")"
    if [ -n "$pids" ]; then
      return 0
    fi
  done
  return 1
}

stop_existing() {
  local pids pid alive
  pids="$(collect_target_pids)"

  if [ -n "$pids" ]; then
    echo "正在停止已有进程: $(printf '%s' "$pids" | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
    while IFS= read -r pid; do
      [ -n "$pid" ] || continue
      kill -TERM "$pid" 2>/dev/null || true
    done <<EOF
$pids
EOF

    local i=0
    while [ "$i" -lt 25 ]; do
      alive=0
      while IFS= read -r pid; do
        [ -n "$pid" ] || continue
        if kill -0 "$pid" 2>/dev/null; then
          alive=1
          break
        fi
      done <<EOF
$pids
EOF
      if [ "$alive" -eq 0 ] && ! ports_busy; then
        break
      fi
      sleep 0.2
      i=$((i + 1))
    done

    local remaining=""
    while IFS= read -r pid; do
      [ -n "$pid" ] || continue
      if kill -0 "$pid" 2>/dev/null; then
        remaining="${remaining}${pid}
"
      fi
    done <<EOF
$pids
EOF
    local port
    for port in "$BACKEND_PORT" "$WEBHOOK_PORT" "$FRONTEND_PORT"; do
      remaining="${remaining}$(listening_pids "$port")
"
    done
    if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
      local ancestors ps_rem rline rpid rcmd
      ancestors="$(ancestor_pids | tr '\n' ' ')"
      ps_rem="$(ps -axo pid=,command= 2>/dev/null || true)"
      while IFS= read -r rline; do
        rline="$(printf '%s' "$rline" | sed 's/^[[:space:]]*//')"
        [ -n "$rline" ] || continue
        rpid="${rline%% *}"
        rcmd="${rline#* }"
        case "$rpid" in
          ''|*[!0-9]*) continue ;;
        esac
        [ "$rpid" -gt 1 ] || continue
        case " $ancestors " in
          *" $rpid "*) continue ;;
        esac
        case "$rcmd" in
          *"Electron.app/Contents/"*)
            if pid_in_repo "$rpid" "$rcmd"; then
              remaining="${remaining}${rpid}
"
            fi
            ;;
        esac
      done <<EOF
$ps_rem
EOF
    fi
    remaining="$(printf '%s' "$remaining" | awk '/^[0-9]+$/ && !seen[$1]++ { print $1 }')"

    if [ -n "$remaining" ]; then
      echo "部分进程未在 5s 内退出，强制结束: $(printf '%s' "$remaining" | tr '\n' ' ' | sed 's/[[:space:]]*$//')"
      while IFS= read -r pid; do
        [ -n "$pid" ] || continue
        kill -KILL "$pid" 2>/dev/null || true
      done <<EOF
$remaining
EOF
      local j=0
      while [ "$j" -lt 10 ]; do
        if ! ports_busy; then
          break
        fi
        sleep 0.2
        j=$((j + 1))
      done
    fi
  fi

  if ports_busy; then
    echo "[错误] 端口仍被占用，无法继续重启:" >&2
    local port p
    for port in "$BACKEND_PORT" "$WEBHOOK_PORT" "$FRONTEND_PORT"; do
      p="$(listening_pids "$port")"
      if [ -n "$p" ]; then
        echo "  端口 $port -> PID $(printf '%s' "$p" | tr '\n' ' ')" >&2
      fi
    done
    exit 1
  fi

  rm -f "$BACKEND_PID_FILE" "$FRONTEND_PID_FILE"
  if [ "$WITH_DESKTOP" -eq 1 ] || [ "$STOP_ONLY" -eq 1 ]; then
    rm -f "$DESKTOP_PID_FILE"
  fi
}

wait_for_http() {
  local label="$1"
  local pid="$2"
  local url="$3"
  local log_file="$4"
  local i=0

  while [ "$i" -lt 150 ]; do
    if ! kill -0 "$pid" 2>/dev/null; then
      echo "[错误] ${label} 启动失败并提前退出（PID ${pid}）。最近日志:" >&2
      tail -n 40 "$log_file" >&2 || true
      return 1
    fi
    if curl --noproxy '*' -fsS --max-time 1 -o /dev/null "$url" 2>/dev/null; then
      return 0
    fi
    sleep 0.2
    i=$((i + 1))
  done

  echo "[错误] 等待 ${label} 就绪超时（${url}）。最近日志:" >&2
  tail -n 40 "$log_file" >&2 || true
  return 1
}

spawn_detached() {
  local log_file="$1"
  shift
  "$NODE_BIN" -e '
    const fs = require("node:fs");
    const { spawn } = require("node:child_process");
    const [logPath, cmd, ...args] = process.argv.slice(1);
    const out = fs.openSync(logPath, "w");
    const child = spawn(cmd, args, {
      cwd: process.cwd(),
      detached: true,
      stdio: ["ignore", out, out],
    });
    child.unref();
    fs.closeSync(out);
    process.stdout.write(String(child.pid) + "\n");
  ' "$log_file" "$@"
}

mkdir -p "$STATE_DIR"
stop_existing

if [ "$STOP_ONLY" -eq 1 ]; then
  echo "已停止项目相关进程。"
  exit 0
fi

if [ ! -f "$ROOT_DIR/node_modules/vite/bin/vite.js" ]; then
  echo "[错误] 未找到 node_modules/vite/bin/vite.js，请先在项目根目录执行 pnpm install。" >&2
  exit 1
fi

NODE_BIN="$(find_node24 || true)"
if [ -z "$NODE_BIN" ]; then
  echo "[错误] 未找到 Node.js >= 24（package.json 要求 engines.node >= 24）。" >&2
  exit 1
fi
export PATH="$(dirname "$NODE_BIN"):$PATH"

echo "使用 Node: $("$NODE_BIN" -v) ($NODE_BIN)"

cd "$ROOT_DIR"

echo "正在启动后端服务 (端口 ${BACKEND_PORT}, Webhook ${WEBHOOK_PORT})..."
BACKEND_PID="$(spawn_detached "$BACKEND_LOG" "$NODE_BIN" --experimental-strip-types "$ROOT_DIR/server/dev-server.ts")"
echo "$BACKEND_PID" > "$BACKEND_PID_FILE"
wait_for_http "后端服务" "$BACKEND_PID" "http://127.0.0.1:${BACKEND_PORT}/api/health" "$BACKEND_LOG"

echo "正在启动前端服务 (端口 ${FRONTEND_PORT})..."
FRONTEND_PID="$(spawn_detached "$FRONTEND_LOG" "$NODE_BIN" "$ROOT_DIR/node_modules/vite/bin/vite.js")"
echo "$FRONTEND_PID" > "$FRONTEND_PID_FILE"
wait_for_http "前端 Vite 与 /api 代理" "$FRONTEND_PID" "http://127.0.0.1:${FRONTEND_PORT}/api/health" "$FRONTEND_LOG"

if [ "$WITH_DESKTOP" -eq 1 ]; then
  echo "正在准备并启动 Electron 桌面端..."
  "$NODE_BIN" "$ROOT_DIR/scripts/prepare-cloudflared.mjs" --current
  DESKTOP_PID="$(spawn_detached "$DESKTOP_LOG" "$NODE_BIN" "$ROOT_DIR/node_modules/electron/cli.js" "$ROOT_DIR")"
  echo "$DESKTOP_PID" > "$DESKTOP_PID_FILE"
  sleep 1
  if ! kill -0 "$DESKTOP_PID" 2>/dev/null; then
    echo "[错误] Electron 桌面端启动失败并提前退出（PID ${DESKTOP_PID}）。最近日志:" >&2
    tail -n 40 "$DESKTOP_LOG" >&2 || true
    exit 1
  fi
fi

echo ""
echo "项目重启完成："
echo "  前端地址: http://127.0.0.1:${FRONTEND_PORT}/  (PID ${FRONTEND_PID})"
echo "  后端地址: http://127.0.0.1:${BACKEND_PORT}   (PID ${BACKEND_PID})"
if [ "$WITH_DESKTOP" -eq 1 ]; then
  echo "  桌面端 PID: ${DESKTOP_PID}"
  echo "  桌面端日志: $DESKTOP_LOG"
fi
echo "  后端日志: $BACKEND_LOG"
echo "  前端日志: $FRONTEND_LOG"
echo "  停止服务: ./start.sh --stop"
