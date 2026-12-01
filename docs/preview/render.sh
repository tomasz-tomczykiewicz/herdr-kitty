#!/bin/sh
# Renders preview.html (a mock with made-up data) to the README images. macOS + Google Chrome.
set -e
cd "$(dirname "$0")"
C="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
shot() { "$C" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=2 --window-size="$3" --allow-file-access-from-files --screenshot="$PWD/$1" "file://$PWD/preview.html$2" 2>/dev/null; }
shot preview.png "" 1440,880
# ?menu: the Agents list with the right-click menu open (the page scrolls itself to it).
shot flags.png "?menu" 460,580
echo "wrote preview.png flags.png"
