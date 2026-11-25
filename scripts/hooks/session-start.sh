#!/bin/sh
# SessionStart hook entry point. Finds a Node >= 22 (PATH, then nvm) and runs
# session-context.ts. Always exits 0 so a problem never blocks a session.
DIR="$(cd "$(dirname "$0")/../.." && pwd)"
NODE="$(command -v node 2>/dev/null)"
if [ -z "$NODE" ]; then
  NODE="$(ls -d "$HOME"/.nvm/versions/node/v2*/bin/node 2>/dev/null | sort -V | tail -1)"
fi
[ -x "$NODE" ] || exit 0
"$NODE" --no-warnings "$DIR/scripts/session-context.ts" 2>/dev/null
exit 0
