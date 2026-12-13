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
# Extra tools from cockpit.config.json ("syncTools"), one per line.
EXTRA_TOOLS=(${(f)"$(node --no-warnings -e "
  process.env.COCKPIT_HOME = process.cwd();
  const { getConfig } = await import('./lib/config.ts');
  console.log(getConfig().syncTools.join('\\n'));
" 2>/dev/null)"})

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
    mcp__claude_ai_Fyxer__search_meetings mcp__claude_ai_Fyxer__get_meeting \
    mcp__claude_ai_Meetings__list_meetings mcp__claude_ai_Meetings__get_meeting mcp__claude_ai_Meetings__get_meeting_action_items \
    mcp__claude_ai_Google_Calendar__list_events \
    mcp__claude_ai_Slack__slack_search_public_and_private mcp__claude_ai_Slack__slack_read_thread \
    "${EXTRA_TOOLS[@]}" \
  < /dev/null >> "$log" 2>&1
rc=$?
echo "exit $rc" >> "$log"
tail -3 "$log"
exit $rc
