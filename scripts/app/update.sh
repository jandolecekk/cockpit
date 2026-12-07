#!/bin/zsh
# Rebuilds the cockpit after code changes and restarts the always-on app, and the notification
# agent when it is installed (it is one long-running process, so it loads new code only on restart).
set -eu
cd "${0:A:h}/../.."
npm run build
launchctl kickstart -k "gui/$UID/local.cockpit.app"
echo "rebuilt and restarted: http://localhost:3333"
if launchctl print "gui/$UID/local.cockpit.notify" >/dev/null 2>&1; then
  launchctl kickstart -k "gui/$UID/local.cockpit.notify"
  echo "notifications restarted (log: logs/notify.log)"
fi
