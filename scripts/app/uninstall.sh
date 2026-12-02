#!/bin/zsh
# Stops the always-on cockpit app and removes its launchd agent.
set -u
LABEL="local.cockpit.app"
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"
echo "removed $LABEL"
