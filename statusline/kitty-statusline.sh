#!/bin/bash
# Herdr "Sesja" panel feed: saves Claude Code's status line JSON for the Herdr agent
# (~/.cache/kitty-herdr/sessions/<terminal>.json). Prints nothing, so no status bar shows.
input=$(cat)
[ -n "$HC_TERMINAL_ID" ] || exit 0
dir="$HOME/.cache/kitty-herdr/sessions"
mkdir -p "$dir" || exit 0
f="$dir/${HC_TERMINAL_ID//\//_}.json"
tmp="$f.$$.tmp"
printf '{"input":%s,"at":%s}\n' "${input:-null}" "$(date +%s)" > "$tmp" && mv -f "$tmp" "$f"
exit 0
