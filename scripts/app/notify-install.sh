#!/bin/zsh
# Turns on macOS notifications (scripts/notify.ts, lib/notify.ts):
#   1. builds ~/Applications/Cockpit Notifier.app, a tiny helper that shows notifications under the
#      cockpit's name and icon and opens the cockpit on a click (needs Xcode Command Line Tools:
#      xcode-select --install; without it notifications still come, through osascript, without both),
#   2. installs a launchd agent that keeps scripts/notify.ts --watch running (it checks every 30 s;
#      launchd's own interval timer proved unreliable), starts it at login and restarts it if it stops,
#   3. sets "notifications": {"enabled": true} in cockpit.config.json.
# macOS asks once whether Cockpit may show notifications: allow it.
# Re-run after moving the repo or switching Node. Undo: scripts/app/notify-uninstall.sh
set -eu
cd "${0:A:h}/../.."
REPO="$PWD"
LABEL="local.cockpit.notify"
PLIST="$HOME/Library/LaunchAgents/$LABEL.plist"
APP="$HOME/Applications/Cockpit Notifier.app"
NODE="$(command -v node)" || { echo "node not found on PATH"; exit 1; }
mkdir -p logs "$HOME/Library/LaunchAgents" "$HOME/Applications"

# ---------- 1. helper app ----------
if xcrun --find swiftc >/dev/null 2>&1; then
  TMP="$(mktemp -d)"
  trap 'rm -rf "$TMP"' EXIT
  rm -rf "$APP"
  mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"
  xcrun swiftc -O -o "$APP/Contents/MacOS/cockpit-notifier" scripts/app/notifier/main.swift
  ICON=""
  # The cockpit's own icon, from the running app (same as the Dock launcher).
  if curl -sf "http://127.0.0.1:3333/icon/512" -o "$TMP/icon.png"; then
    ICONSET="$TMP/AppIcon.iconset"
    mkdir -p "$ICONSET"
    for px in 16 32 128 256; do
      sips -z $px $px "$TMP/icon.png" --out "$ICONSET/icon_${px}x${px}.png" >/dev/null
      sips -z $((px*2)) $((px*2)) "$TMP/icon.png" --out "$ICONSET/icon_${px}x${px}@2x.png" >/dev/null
    done
    cp "$TMP/icon.png" "$ICONSET/icon_512x512.png"
    iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"
    ICON="<key>CFBundleIconFile</key><string>AppIcon</string>"
  else
    echo "! cockpit is not running on :3333, so the helper has no icon; run npm run app:install, then this again"
  fi
  cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Cockpit</string>
  <key>CFBundleDisplayName</key><string>Cockpit</string>
  <key>CFBundleIdentifier</key><string>local.cockpit.notifier</string>
  <key>CFBundleExecutable</key><string>cockpit-notifier</string>
  $ICON
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>LSUIElement</key><true/>
  <key>NSUserNotificationAlertStyle</key><string>banner</string>
</dict>
</plist>
EOF
  # An ad-hoc signature is enough for a local app; macOS needs one to remember the permission.
  codesign --force --sign - "$APP" >/dev/null
  # Register it with Launch Services, so a click on a notification can launch it.
  /System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$APP" 2>/dev/null || true
  echo "built $APP"
else
  echo "! no Swift compiler (xcode-select --install): notifications will come through osascript, without the cockpit icon"
fi

# ---------- 2. launchd agent ----------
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
    <string>--no-warnings</string>
    <string>$REPO/scripts/notify.ts</string>
    <string>--watch</string>
  </array>
  <key>EnvironmentVariables</key>
  <dict>
    <key>PATH</key><string>${NODE:h}:/usr/bin:/bin</string>
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>10</integer>
  <key>StandardOutPath</key><string>$REPO/logs/notify.log</string>
  <key>StandardErrorPath</key><string>$REPO/logs/notify.log</string>
</dict>
</plist>
EOF
launchctl bootout "gui/$UID/$LABEL" 2>/dev/null || true
for _ in {1..20}; do launchctl print "gui/$UID/$LABEL" >/dev/null 2>&1 || break; sleep 0.5; done

# ---------- 3. config ----------
"$NODE" --no-warnings scripts/notify.ts --enable
launchctl bootstrap "gui/$UID" "$PLIST"
launchctl kickstart "gui/$UID/$LABEL"
echo "installed $PLIST (checks every 30 s, log: logs/notify.log)"
echo "try it: npm run notify -- --test   (all kinds: npm run notify -- --samples)"
