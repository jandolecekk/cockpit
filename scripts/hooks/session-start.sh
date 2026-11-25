#!/bin/sh
# SessionStart hook entry point. Finds a Node that can run .ts directly (>= 22.18)
# on PATH or in nvm, and runs session-context.ts. Always exits 0 so a problem
# never blocks a session.
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
ok() { [ -x "$1" ] && "$1" -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||(a===22&&b>=18)?0:1)' 2>/dev/null; }
NODE="$(command -v node 2>/dev/null)"
if ! ok "$NODE"; then
  NODE="$(ls -d "$HOME"/.nvm/versions/node/v2*/bin/node 2>/dev/null | sort -V | tail -1)"
fi
ok "$NODE" || exit 0
"$NODE" --no-warnings "$DIR/scripts/session-context.ts" 2>/dev/null
exit 0
