#!/bin/zsh
# Backfill the cockpit week by week: scripts/run_backfill.sh <days> [<until ISO>]
# Default: the last 30 days up to the first sync (or now). One headless Claude run per week,
# oldest first, so newer weeks win on project status. Read-only on every source.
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
DAYS="${1:-30}"
CLAUDE_BIN="${CLAUDE_BIN:-$(command -v claude || echo "$HOME/.local/bin/claude")}"
# Connector tools this run may call, one per line: the known calendar, meeting-notes and chat
# connectors of every source that is not switched off ("sources" in cockpit.config.json), plus the
# user's own ("syncTools"). See lib/sources.ts and the README, "Sources".
if ! SOURCE_TOOLS_OUT="$(node --no-warnings -e "
  process.env.COCKPIT_HOME = process.cwd();
  const { headlessTools, BACKFILL_SOURCES } = await import('./lib/sources.ts');
  console.log(headlessTools({ only: BACKFILL_SOURCES }).join('\\n'));
")"; then
  echo "cockpit: could not work out which connector tools this run may use (lib/sources.ts, cockpit.config.json); see the error above. Not starting." >&2
  exit 1
fi
SOURCE_TOOLS=(${(f)SOURCE_TOOLS_OUT})
NODE="$(command -v node)"
UNTIL="${2:-$("$NODE" --no-warnings -e "
  process.env.COCKPIT_HOME = process.cwd();
  const db = await import('./lib/db.ts');
  const first = db.getDb().prepare('SELECT MIN(window_start) AS s FROM sync_runs').get();
  console.log(first?.s || new Date().toISOString());
")}"

windows=$("$NODE" -e "
  const until = new Date('$UNTIL'); const days = $DAYS; const out = [];
  for (let end = until; end > new Date(until - days * 864e5); ) {
    const start = new Date(Math.max(end - 7 * 864e5, until - days * 864e5));
    out.unshift(start.toISOString() + ' ' + end.toISOString()); end = start;
  }
  console.log(out.join('\n'));
")

log="logs/backfill_$(date +%Y-%m-%d_%H%M).log"
echo "backfill $DAYS days until $UNTIL" | tee -a "$log"
echo "$windows" | while read -r since until; do
  echo "=== $since -> $until $(date +%H:%M)" | tee -a "$log"
  COCKPIT_ACTOR=sync "$CLAUDE_BIN" -p "/backfill $since $until" \
    --mcp-config .mcp.json \
    --allowedTools \
      "Bash(node --no-warnings scripts/collect.ts:*)" Read ToolSearch \
      mcp__cockpit \
      "${SOURCE_TOOLS[@]}" \
    < /dev/null >> "$log" 2>&1
  echo "exit $? $(date +%H:%M)" | tee -a "$log"
  tail -2 "$log" | head -1
done
