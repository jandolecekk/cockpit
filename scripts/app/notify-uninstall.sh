#!/bin/zsh
# Turns macOS notifications off: removes the launchd agent and the Cockpit Notifier helper app,
# and sets "notifications": {"enabled": false} in cockpit.config.json.
set -u
cd "${0:A:h}/../.."
LABEL="local.cockpit.notify"
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
rm -rf "$HOME/Applications/Cockpit Notifier.app"
node --no-warnings scripts/notify.ts --disable
echo "removed $LABEL and Cockpit Notifier.app"
