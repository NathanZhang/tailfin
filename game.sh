#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
STATE_DIR="$ROOT_DIR/.local/game"
PID_FILE="$STATE_DIR/server.pid"
META_FILE="$STATE_DIR/server.meta"
LOG_FILE="$STATE_DIR/server.log"

DEFAULT_DEV_PORT="5173"
DEFAULT_PREVIEW_PORT="4173"
DEFAULT_HOST="127.0.0.1"

usage() {
  cat <<'EOF'
Tailfin 游戏启停脚本

用法:
  ./game.sh start [选项]      启动游戏本地服务（后台运行）
  ./game.sh stop              停止游戏本地服务
  ./game.sh restart [选项]    重启游戏本地服务
  ./game.sh status            查看服务运行状态
  ./game.sh logs [-f]         查看服务日志（-f 实时跟踪）
  ./game.sh help              显示此帮助信息

start / restart 选项:
  --dev                       使用开发模式启动（默认，端口 5173）
  --preview                   使用构建产物预览模式启动（端口 4173）
  --port <端口>               指定监听端口
  --host <主机>               指定监听地址（默认 127.0.0.1）
  --open                      启动后自动用浏览器打开（macOS 优先使用 Chrome）
  --foreground                前台运行（适用于守护进程管理器，同时维护 PID/日志）

示例:
  ./game.sh start
  ./game.sh start --open
  ./game.sh start --preview --port 4173
  ./game.sh restart --port 5174
  ./game.sh logs -f
  ./game.sh stop
EOF
}

is_pid_running() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

read_pid() {
  if [[ -f "$PID_FILE" ]]; then
    tr -d '[:space:]' < "$PID_FILE"
  fi
}

load_meta() {
  MODE=""
  HOST=""
  PORT=""
  URL=""
  if [[ -f "$META_FILE" ]]; then
    # shellcheck disable=SC1090
    source "$META_FILE"
  fi
}

cleanup_state() {
  rm -f "$PID_FILE" "$META_FILE"
}

is_port_in_use() {
  local port="$1"
  if command -v lsof >/dev/null 2>&1; then
    lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1
    return $?
  fi
  return 1
}

open_browser() {
  local url="$1"
  if [[ "$(uname -s)" == "Darwin" ]]; then
    if [[ -d "/Applications/Google Chrome.app" ]]; then
      open -a "Google Chrome" "$url" >/dev/null 2>&1 || open "$url" >/dev/null 2>&1 || true
    else
      open "$url" >/dev/null 2>&1 || true
    fi
  elif command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$url" >/dev/null 2>&1 || true
  else
    echo "提示: 未检测到可自动打开浏览器的命令，请手动访问 $url"
  fi
}

ensure_dependencies() {
  if ! command -v node >/dev/null 2>&1; then
    echo "错误: 未找到 node，请先安装 Node.js (>= 22)。" >&2
    exit 1
  fi

  if [[ ! -x "$ROOT_DIR/node_modules/.bin/vite" ]]; then
    if command -v pnpm >/dev/null 2>&1; then
      echo "未检测到依赖，正在运行 pnpm install ..."
      (cd "$ROOT_DIR" && pnpm install)
    else
      echo "错误: 未找到 node_modules/.bin/vite 且未安装 pnpm，请先安装依赖。" >&2
      exit 1
    fi
  fi
}

kill_tree() {
  local pid="$1"
  local signal="${2:-TERM}"
  local children=""
  if command -v pgrep >/dev/null 2>&1; then
    children="$(pgrep -P "$pid" 2>/dev/null || true)"
  fi
  for child in $children; do
    kill_tree "$child" "$signal"
  done
  kill "-$signal" "$pid" 2>/dev/null || true
}

start_server() {
  local mode="dev"
  local host="$DEFAULT_HOST"
  local port=""
  local should_open="false"
  local foreground="false"

  while [[ $# -gt 0 ]]; do
    case "$1" in
      --dev)
        mode="dev"
        shift
        ;;
      --preview)
        mode="preview"
        shift
        ;;
      --port)
        if [[ $# -lt 2 ]]; then
          echo "错误: --port 需要指定端口号。" >&2
          exit 1
        fi
        port="$2"
        shift 2
        ;;
      --host)
        if [[ $# -lt 2 ]]; then
          echo "错误: --host 需要指定监听地址。" >&2
          exit 1
        fi
        host="$2"
        shift 2
        ;;
      --open)
        should_open="true"
        shift
        ;;
      --foreground)
        foreground="true"
        shift
        ;;
      -h|--help)
        usage
        exit 0
        ;;
      *)
        echo "错误: 未知参数 '$1'。" >&2
        usage
        exit 1
        ;;
    esac
  done

  if [[ -z "$port" ]]; then
    if [[ "$mode" == "preview" ]]; then
      port="$DEFAULT_PREVIEW_PORT"
    else
      port="$DEFAULT_DEV_PORT"
    fi
  fi

  local existing_pid
  existing_pid="$(read_pid)"
  if is_pid_running "$existing_pid"; then
    load_meta
    echo "Tailfin 已在运行中 (PID: $existing_pid, 模式: ${MODE:-unknown})"
    echo "访问地址: ${URL:-http://$DEFAULT_HOST:$DEFAULT_DEV_PORT/}"
    if [[ "$should_open" == "true" && -n "${URL:-}" ]]; then
      open_browser "$URL"
    fi
    return 0
  elif [[ -f "$PID_FILE" ]]; then
    cleanup_state
  fi

  ensure_dependencies

  if [[ "$mode" == "preview" && ! -d "$ROOT_DIR/dist" ]]; then
    echo "错误: preview 模式需要先构建 dist 目录，请先运行: pnpm build" >&2
    exit 1
  fi

  if is_port_in_use "$port"; then
    echo "错误: 端口 $port 已被其他进程占用，请使用 --port 指定其他端口或先释放该端口。" >&2
    exit 1
  fi

  mkdir -p "$STATE_DIR"
  : > "$LOG_FILE"

  local display_host="$host"
  if [[ "$host" == "0.0.0.0" || "$host" == "::" ]]; then
    display_host="localhost"
  fi
  local url="http://${display_host}:${port}/"

  local vite_bin="$ROOT_DIR/node_modules/.bin/vite"
  local -a cmd
  if [[ "$mode" == "preview" ]]; then
    cmd=("$vite_bin" "preview" "--host" "$host" "--port" "$port" "--strictPort")
  else
    cmd=("$vite_bin" "--host" "$host" "--port" "$port" "--strictPort")
  fi

  echo "正在启动 Tailfin (${mode} 模式)..."
  cd "$ROOT_DIR"
  nohup "${cmd[@]}" >> "$LOG_FILE" 2>&1 < /dev/null &
  local pid="$!"
  echo "$pid" > "$PID_FILE"

  cat > "$META_FILE" <<EOF
MODE='$mode'
HOST='$host'
PORT='$port'
URL='$url'
EOF

  local ready="false"
  local i
  for ((i = 0; i < 60; i++)); do
    if ! is_pid_running "$pid"; then
      break
    fi
    if is_port_in_use "$port"; then
      ready="true"
      break
    fi
    if command -v curl >/dev/null 2>&1 && curl -fsS --max-time 1 "$url" >/dev/null 2>&1; then
      ready="true"
      break
    fi
    sleep 0.25
  done

  if [[ "$ready" != "true" ]]; then
    echo "错误: Tailfin 启动失败。最近日志:" >&2
    tail -n 30 "$LOG_FILE" >&2 || true
    if is_pid_running "$pid"; then
      kill_tree "$pid" "TERM"
    fi
    cleanup_state
    exit 1
  fi

  echo "Tailfin 已启动!"
  echo "  PID:      $pid"
  echo "  模式:     $mode"
  echo "  访问地址: $url"
  echo "  日志文件: $LOG_FILE"

  if [[ "$should_open" == "true" ]]; then
    open_browser "$url"
  fi

  if [[ "$foreground" == "true" ]]; then
    trap 'kill_tree "$pid" "TERM"; cleanup_state; exit 0' INT TERM
    wait "$pid" || true
    cleanup_state
  fi
}

stop_server() {
  local pid
  pid="$(read_pid)"

  if [[ -z "$pid" ]]; then
    echo "Tailfin 未在运行。"
    cleanup_state
    return 0
  fi

  if ! is_pid_running "$pid"; then
    echo "Tailfin 进程 (PID: $pid) 已不存在，已清理残留状态。"
    cleanup_state
    return 0
  fi

  echo "正在停止 Tailfin (PID: $pid)..."
  kill_tree "$pid" "TERM"

  local i
  for ((i = 0; i < 40; i++)); do
    if ! is_pid_running "$pid"; then
      cleanup_state
      echo "Tailfin 已停止。"
      return 0
    fi
    sleep 0.25
  done

  echo "进程未在预期时间内退出，正在强制终止..."
  kill_tree "$pid" "KILL"
  sleep 0.2
  cleanup_state
  echo "Tailfin 已强制停止。"
}

show_status() {
  local pid
  pid="$(read_pid)"
  load_meta

  if is_pid_running "$pid"; then
    echo "Tailfin 正在运行"
    echo "  PID:      $pid"
    echo "  模式:     ${MODE:-unknown}"
    echo "  监听地址: ${HOST:-unknown}:${PORT:-unknown}"
    echo "  访问地址: ${URL:-unknown}"
    echo "  日志文件: $LOG_FILE"
    return 0
  fi

  echo "Tailfin 未运行。"
  return 1
}

show_logs() {
  if [[ ! -f "$LOG_FILE" ]]; then
    echo "暂无日志文件: $LOG_FILE"
    return 0
  fi

  if [[ "${1:-}" == "-f" || "${1:-}" == "--follow" ]]; then
    tail -n 50 -f "$LOG_FILE"
  else
    tail -n 50 "$LOG_FILE"
  fi
}

main() {
  local subcmd="${1:-help}"
  shift || true

  case "$subcmd" in
    start)
      start_server "$@"
      ;;
    stop)
      stop_server
      ;;
    restart)
      stop_server
      start_server "$@"
      ;;
    status)
      show_status
      ;;
    logs)
      show_logs "$@"
      ;;
    help|-h|--help)
      usage
      ;;
    *)
      echo "错误: 未知子命令 '$subcmd'。" >&2
      usage
      exit 1
      ;;
  esac
}

main "$@"
