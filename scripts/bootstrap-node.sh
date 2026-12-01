#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p .tools
if [ ! -x .tools/node/bin/node ]; then
  curl -fsSL https://nodejs.org/dist/latest-v24.x/SHASUMS256.txt -o .tools/SHASUMS256.txt
  archive=$(awk '$2 ~ /linux-x64.tar.xz$/ {print $2}' .tools/SHASUMS256.txt)
  curl -fsSL "https://nodejs.org/dist/latest-v24.x/$archive" -o ".tools/$archive"
  (cd .tools && sha256sum -c --ignore-missing SHASUMS256.txt)
  mkdir -p .tools/node
  tar -xJf ".tools/$archive" -C .tools/node --strip-components=1
fi
export PATH="$PWD/.tools/node/bin:$PATH"
node --version
npm install --cache .tools/npm-cache --no-audit --no-fund
