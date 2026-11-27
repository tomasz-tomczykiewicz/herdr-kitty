#!/bin/bash
# Copies the live Herdr customization into this repo (run before committing).
set -euo pipefail
REPO="$(cd "$(dirname "$0")" && pwd)"
APP="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"

for m in kitty-agents kitty-session kitty-tabs kitty-toast; do
  rsync -a --delete --exclude 'gpui-kit.d.ts' --exclude 'jsconfig.json' "$APP/mods/$m/" "$REPO/mods/$m/"
done
mkdir -p "$REPO/layouts" "$REPO/keys" "$REPO/statusline"
cp "$APP/layouts/kitty.json" "$REPO/layouts/kitty.json"
python3 - "$APP/keys.json" "$REPO/keys/kitty.json" <<'PY'
import json, sys
keys = json.load(open(sys.argv[1]))
json.dump(keys.get("layout:kitty", {}), open(sys.argv[2], "w"), indent=2)
open(sys.argv[2], "a").write("\n")
PY
cp "$HOME/.claude/kitty-statusline.sh" "$REPO/statusline/kitty-statusline.sh"

# Nothing personal goes public: stop if a home path slipped in.
# Only files git would commit (tracked or new, not ignored).
if (cd "$REPO" && git ls-files -co --exclude-standard -z | xargs -0 grep -Il -e "$HOME" -e "$(whoami)" --); then
  echo "sync.sh: the files above contain your home path or user name; fix them before committing." >&2
  exit 1
fi
echo "Synced. Review with: git -C \"$REPO\" status"
