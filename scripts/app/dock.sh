#!/bin/zsh
# Puts a Cockpit launcher in the Dock: ~/Applications/Cockpit.app opens the running
# cockpit (http://localhost:3333) in its own window of a Chromium browser (--app mode).
# Usage: scripts/app/dock.sh [browser app name]   (default: Google Chrome)
# Needs the app server from scripts/app/install.sh. Undo: remove the Dock icon and
# ~/Applications/Cockpit.app.
set -eu
BROWSER="${1:-Google Chrome}"
URL="http://localhost:3333"
APP="$HOME/Applications/Cockpit.app"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

open -Ra "$BROWSER" || { echo "browser '$BROWSER' not found"; exit 1; }
curl -sf "$URL/icon/512" -o "$TMP/icon.png" || { echo "cockpit not running on $URL (run scripts/app/install.sh)"; exit 1; }

rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Resources"

ICONSET="$TMP/AppIcon.iconset"
mkdir -p "$ICONSET"
for px in 16 32 128 256; do
  sips -z $px $px "$TMP/icon.png" --out "$ICONSET/icon_${px}x${px}.png" >/dev/null
  sips -z $((px*2)) $((px*2)) "$TMP/icon.png" --out "$ICONSET/icon_${px}x${px}@2x.png" >/dev/null
done
cp "$TMP/icon.png" "$ICONSET/icon_512x512.png"
iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns"

cat > "$APP/Contents/MacOS/Cockpit" <<EOF
#!/bin/sh
exec open -na "$BROWSER" --args --app="$URL"
EOF
chmod +x "$APP/Contents/MacOS/Cockpit"

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Cockpit</string>
  <key>CFBundleDisplayName</key><string>Cockpit</string>
  <key>CFBundleIdentifier</key><string>local.cockpit.launcher</string>
  <key>CFBundleExecutable</key><string>Cockpit</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>LSUIElement</key><true/>
</dict>
</plist>
EOF
touch "$APP"

# Add to the Dock once (skip if a Cockpit tile is already there).
if ! defaults read com.apple.dock persistent-apps | grep -q "Applications/Cockpit.app"; then
  defaults write com.apple.dock persistent-apps -array-add \
    "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://$APP/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
  killall Dock
fi
echo "Cockpit is in the Dock ($APP, opens $URL in $BROWSER)"
