#!/bin/sh
cd "$(dirname "$0")" || exit 1
if ! command -v node >/dev/null; then echo "需要 Node.js 22 或以上：https://nodejs.org/zh-cn/download"; read -r dummy; exit 1; fi
exec node server.mjs

