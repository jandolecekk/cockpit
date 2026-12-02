#!/bin/zsh
# Runs the cockpit as an always-on local app: a launchd agent that starts the
# production server at login on http://localhost:3333 (bound to 127.0.0.1 only,
# so nothing on the network can reach it) and restarts it if it crashes.
# Paths are read here, at install time; re-run after moving the repo or switching Node.
# Undo: scripts/app/uninstall.sh
set -eu
cd "${0:A:h}/../.."
REPO="$PWD"
LABEL="local.cockpit.app"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
NODE="$(command -v node)" || { echo "node not found on PATH"; exit 1; }
mkdir -p logs "$HOME/Library/LaunchAgents"

if [[ ! -f .next/BUILD_ID ]]; then
  echo "building the app (first run)..."
  npm run build
fi

cat > "$PLIST" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>$LABEL</string>
  <key>WorkingDirectory</key><string>$REPO</string>
  <key>ProgramArguments</key>
  <array>
    <string>$NODE</string>
    <string>$REPO/node_modules/next/dist/bin/next</string>
    <string>start</string>
    <string>-H</string><string>127.0.0.1</string>
    <string>-p</string><string>3333</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${NODE:h}:/usr/bin:/bin</string>
    <key>NODE_ENV</key><string>production</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$REPO/logs/app.log</string>
  <key>StandardErrorPath</key><string>$REPO/logs/app.log</string>
</dict>
</plist>
EOF

launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
# bootout finishes asynchronously; bootstrap fails with "5: Input/output error" until it has.
for _ in {1..20}; do launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1 || break; sleep 0.5; done
launchctl bootstrap "gui/$UID" "$PLIST"
# launchd may defer the RunAtLoad spawn after bootstrap; start it now.
launchctl kickstart "gui/$UID/$LABEL"
echo "installed $PLIST"
echo "cockpit runs on http://localhost:3333 (log: logs/app.log)"
