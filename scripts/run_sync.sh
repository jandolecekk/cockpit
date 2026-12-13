#!/bin/zsh
# Headless /sync run: fills the cockpit with context since the last sync.
# Run by hand (`scripts/run_sync.sh`) or later from launchd / a scheduled task.
# Read-only on every source: the only tools that write are the cockpit's own.
set -u
cd "${0:A:h}/.." || exit 1
mkdir -p logs
# One sync/backfill at a time (they write the same projects and tasks).
LOCK="data/.run.lock"
if ! mkdir "$LOCK" 2>/dev/null; then
  echo "another sync/backfill is running ($LOCK); exiting"
  exit 0
fi
trap 'rmdir "$LOCK"' EXIT
log="logs/sync_$(date +%Y-%m-%d_%H%M).log"
CLAUDE_BIN="${CLAUDE_BIN:-$(command -v claude || echo "$HOME/.local/bin/claude")}"
# Connector tools this run may call, one per line: the known calendar, meeting-notes and chat
# connectors of every source that is not switched off ("sources" in cockpit.config.json), plus the
# user's own ("syncTools"). See lib/sources.ts and the README, "Sources".
if ! SOURCE_TOOLS_OUT="$(node --no-warnings -e "
  process.env.COCKPIT_HOME = process.cwd();
  const { headlessTools } = await import('./lib/sources.ts');
  console.log(headlessTools().join('\\n'));
")"; then
  echo "cockpit: could not work out which connector tools this run may use (lib/sources.ts, cockpit.config.json); see the error above. Not starting." >&2
  exit 1
fi
SOURCE_TOOLS=(${(f)SOURCE_TOOLS_OUT})

# Wait up to 10 min for the network (a Mac waking from sleep).
for i in {1..10}; do
  curl -s -o /dev/null --max-time 10 https://api.anthropic.com && break
  sleep 60
done

# COCKPIT_ACTOR reaches the cockpit MCP server: task history then says "sync", not "Claude".
COCKPIT_ACTOR=sync "$CLAUDE_BIN" -p "/sync" \
  --mcp-config .mcp.json \
  --allowedTools \
    "Bash(node --no-warnings scripts/collect.ts:*)" Read ToolSearch \
    mcp__cockpit \
    "${SOURCE_TOOLS[@]}" \
  < /dev/null >> "$log" 2>&1
rc=$?
echo "exit $rc" >> "$log"
tail -3 "$log"
exit $rc
