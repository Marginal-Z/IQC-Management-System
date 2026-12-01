#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -x .tools/node/bin/node ]; then export PATH="$PWD/.tools/node/bin:$PATH"; fi
if ! command -v node >/dev/null; then printf 'Run bash scripts/bootstrap-node.sh first.\n'; exit 1; fi
if [ ! -f dist/web/index.html ]; then npm run build; fi
exec npm start
