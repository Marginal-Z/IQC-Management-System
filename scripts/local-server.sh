#!/usr/bin/env bash
set -euo pipefail
project_dir="$(cd -- "$(dirname -- "$0")/.." && pwd -P)"
cd "$project_dir"
state_dir="$project_dir/.tools/local-server"
mkdir -p "$state_dir"
pid_file="$state_dir/supervisor.pid"
if [[ -x "$project_dir/.tools/node/bin/node" ]]; then node_bin="$project_dir/.tools/node/bin/node"; else node_bin="$(command -v node)"; fi
managed_pid() {
  [[ -f "$pid_file" ]] || return 1
  read -r server_pid < "$pid_file"
  [[ "$server_pid" =~ ^[0-9]+$ && -r "/proc/$server_pid/cmdline" ]] || return 1
  [[ "$(readlink -f "/proc/$server_pid/cwd")" == "$project_dir" ]] || return 1
  local -a args
  mapfile -d '' -t args < "/proc/$server_pid/cmdline"
  [[ "${args[1]:-}" == "$project_dir/scripts/local-server.sh" && "${args[2]:-}" == run ]]
}
case "${1:-status}" in
  config) exec "$node_bin" dist/server/server/config.js --print-runtime-config ;;
  health) exec "$node_bin" dist/server/scripts/health.js "${2:-http://127.0.0.1:3001}" ;;
  apk-resource) exec "$node_bin" scripts/apk-resource-path.mjs "${2:?}" "${3:?}" ;;
  status)
    if managed_pid; then printf 'RUNNING %s\n' "$server_pid"; else printf 'STOPPED\n'; fi
    ;;
  stop)
    if ! managed_pid; then printf 'STOPPED\n'; exit 0; fi
    kill -TERM "$server_pid"
    for ((attempt=0; attempt<100; attempt++)); do
      if ! managed_pid; then printf 'STOPPED\n'; exit 0; fi
      sleep 0.1
    done
    printf 'Server has not stopped yet; inspect .tools/local-server/server.log.\n' >&2
    exit 1
    ;;
  run)
    exec 9>"$state_dir/run.lock"
    flock -n 9 || { printf 'IQC server is already managed.\n' >&2; exit 1; }
    [[ -f dist/server/server/main.js && -f dist/web/index.html && -f .env ]] || {
      printf 'A production build and .env are required; see docs/本机服务器.md.\n' >&2; exit 1;
    }
    printf '%s\n' "$$" > "$pid_file"
    child_pid=''
    cleanup() {
      trap - EXIT TERM INT
      if [[ -n "$child_pid" ]] && kill -0 "$child_pid" 2>/dev/null; then
        kill -TERM "$child_pid" 2>/dev/null || true
        wait "$child_pid" 2>/dev/null || true
      fi
      rm -f -- "$pid_file" "$state_dir/server.pid"
    }
    trap cleanup EXIT
    trap 'exit 0' TERM INT
    while true; do
      printf '\n[%s] Starting IQC server\n' "$(date --iso-8601=seconds)" >> "$state_dir/server.log"
      "$node_bin" --env-file-if-exists=.env dist/server/server/main.js >> "$state_dir/server.log" 2>&1 &
      child_pid=$!
      printf '%s\n' "$child_pid" > "$state_dir/server.pid"
      result=0
      wait "$child_pid" || result=$?
      child_pid=''
      [[ "$result" == 0 ]] && break
      printf '[%s] Server exited with %s; retrying in 3 seconds\n' "$(date --iso-8601=seconds)" "$result" >> "$state_dir/server.log"
      sleep 3
    done
    ;;
  *) printf 'Usage: bash scripts/local-server.sh run|stop|status\n' >&2; exit 2 ;;
esac
