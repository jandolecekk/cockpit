#!/bin/zsh
# Rebuilds the cockpit after code changes and restarts the always-on app.
set -eu
cd "${0:A:h}/../.."
npm run build
launchctl kickstart -k "gui/$UID/local.cockpit.app"
echo "rebuilt and restarted: http://localhost:3333"
