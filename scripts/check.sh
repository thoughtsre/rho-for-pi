#!/usr/bin/env bash
# Run every check of the CLI and the app, with independent ones at the same time.
set -uo pipefail
cd "$(dirname "$0")/.."
export PATH=$HOME/.cargo/bin:$PATH

fail() {
  echo "error: $*" >&2
  exit 1
}
command -v cargo >/dev/null || fail "Rust isn't installed. See docs/setup/requirements.md."
[[ -d apps/desktop/node_modules ]] || fail 'run "npm ci --prefix apps/desktop" first.'

logs=$(mktemp -d)
trap 'rm -rf "$logs"' EXIT
names=()
pids=()

# start <name> <command>...
start() {
  local name=$1
  shift
  "$@" >"$logs/${#names[@]}" 2>&1 &
  names+=("$name")
  pids+=($!)
}

# The Rust code needs the built interface, and its two checks share one folder.
app() {
  npm --prefix apps/desktop run build &&
    cd apps/desktop/src-tauri &&
    cargo fmt --check &&
    cargo clippy --locked --all-targets -- --deny warnings &&
    cargo test --locked
}

start "Lint" npm run lint
start "CLI types" npm run typecheck
start "CLI tests" npm test
start "App tests" npm --prefix apps/desktop test
start "App build, and Rust checks" app

status=0
for index in "${!names[@]}"; do
  if wait "${pids[$index]}"; then
    echo "passed: ${names[$index]}"
  else
    status=1
    echo "failed: ${names[$index]}"
    cat "$logs/$index"
  fi
done
exit $status
