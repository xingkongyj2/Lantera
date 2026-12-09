#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

if ! command -v node >/dev/null 2>&1; then
  if [ -d "$HOME/.nvm/versions/node" ]; then
    LATEST_NODE="$(ls "$HOME/.nvm/versions/node" | sort -V | tail -n 1)"
    export PATH="$HOME/.nvm/versions/node/${LATEST_NODE}/bin:$PATH"
  fi
  export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
fi

# Allow `./release.sh "更新说明"` as a shorthand for `./release.sh -m "更新说明"`.
if [ $# -ge 1 ] && [[ "$1" != -* ]]; then
  NOTES="$1"
  shift
  exec node "$ROOT_DIR/scripts/release.mjs" -m "$NOTES" "$@"
fi

exec node "$ROOT_DIR/scripts/release.mjs" "$@"
