#!/bin/sh
# Shared runner for the git hooks: finds Node and runs scripts/guard.ts.
# Enabled by: git config core.hooksPath scripts/git-hooks  (npm run setup does it)
REPO="$(git rev-parse --show-toplevel)"
NODE="$(command -v node 2>/dev/null)"
for n in "$HOME/.local/bin/node" /opt/homebrew/bin/node /usr/local/bin/node; do
  [ -n "$NODE" ] && break
  [ -x "$n" ] && NODE="$n"
done
if [ -z "$NODE" ]; then
  echo "cockpit guard: node not found, so nothing was checked. Install Node 22.18+ or bypass once with --no-verify." >&2
  exit 1
fi
exec "$NODE" --no-warnings "$REPO/scripts/guard.ts" "$@"
