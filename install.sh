#!/bin/bash
# Installs the kitty customization into Herdr.app (macOS). Safe to re-run.
set -euo pipefail
REPO="$(cd "$(dirname "$0")" && pwd)"
APP="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
[ -d "$APP" ] || { echo "No Herdr home at $APP: open Herdr.app once first." >&2; exit 1; }

echo "1/5 Mods, layout and themes"
mkdir -p "$APP/mods" "$APP/layouts" "$APP/themes"
for m in kitty-agents kitty-bar kitty-mines kitty-session kitty-simulator kitty-tabs kitty-toast; do
  rsync -a --exclude 'gpui-kit.d.ts' --exclude 'jsconfig.json' "$REPO/mods/$m/" "$APP/mods/$m/"
done
cp "$REPO/layouts/kitty.json" "$APP/layouts/kitty.json"
cp "$REPO"/themes/*.json "$APP/themes/" # picked in Settings → Theme

echo "2/5 Shortcuts (Cmd+1…9, Cmd+Shift+T) in keys.json"
[ -f "$APP/keys.json" ] && cp "$APP/keys.json" "$APP/keys.json.bak-kitty"
python3 - "$APP/keys.json" "$REPO/keys/kitty.json" <<'PY'
import json, os, sys
path, section = sys.argv[1], json.load(open(sys.argv[2]))
keys = json.load(open(path)) if os.path.exists(path) else {}
keys.setdefault("layout:kitty", {}).update(section)
json.dump(keys, open(path, "w"), indent=2)
open(path, "a").write("\n")
PY

echo "3/5 Claude Code feed for the Session panel"
mkdir -p "$HOME/.claude"
cp "$REPO/statusline/kitty-statusline.sh" "$HOME/.claude/kitty-statusline.sh"
chmod +x "$HOME/.claude/kitty-statusline.sh"
python3 - "$HOME/.claude/settings.json" <<'PY'
import json, os, sys
path = sys.argv[1]
s = json.load(open(path)) if os.path.exists(path) else {}
want = {"type": "command", "command": "bash " + os.path.expanduser("~/.claude/kitty-statusline.sh")}
cur = s.get("statusLine")
if cur and cur != want:
    print("   statusLine already set to something else; left alone. The Session panel needs:", json.dumps(want))
else:
    s["statusLine"] = want
    json.dump(s, open(path, "w"), indent=2, ensure_ascii=False)
    open(path, "a").write("\n")
PY

echo "4/5 System notifications with the Herdr icon"
TN="$(brew --prefix terminal-notifier 2>/dev/null || true)"
if [ -n "$TN" ] && [ -d "$TN/terminal-notifier.app" ] && [ -f /Applications/Herdr.app/Contents/Resources/Herdr.icns ]; then
  DEST="$HOME/Applications/Herdr Notifier.app"
  mkdir -p "$HOME/Applications"
  rm -rf "$DEST"
  cp -R "$TN/terminal-notifier.app" "$DEST"
  chmod -R u+w "$DEST"
  cp /Applications/Herdr.app/Contents/Resources/Herdr.icns "$DEST/Contents/Resources/Terminal.icns"
  /usr/libexec/PlistBuddy -c "Set :CFBundleIdentifier local.kitty.herdr-notifier" "$DEST/Contents/Info.plist"
  codesign --force --deep -s - "$DEST" 2>/dev/null
  echo "   Done. Allow notifications for \"Herdr Notifier\" when macOS asks."
else
  echo "   Skipped: run 'brew install terminal-notifier' and re-run for system notifications."
fi

echo "5/5 Switching Herdr to the kitty layout"
if command -v herdr-app >/dev/null && herdr-app do layout.switch '{"name":"kitty"}' >/dev/null 2>&1; then
  echo "   Done."
else
  echo "   Herdr isn't running: open it and pick the kitty layout (Cmd+Shift+P → layout)."
fi
echo "Optional: your own sound → settings.json \"sounds\": {\"enabled\": true, \"done\": \"/path.mp3\", \"blocked\": \"/path.mp3\"}"
