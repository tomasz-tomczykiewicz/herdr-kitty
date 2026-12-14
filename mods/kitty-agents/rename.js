// Claude Code's /rename names the session (a custom-title line in its transcript) and titles
// the terminal with it, but a named Herdr tab keeps its own name, and the row shows the tab's.
// This carries a /rename over to the tab, once. Pure: tested with Node.

// For transcript $1: the "customTitle":"…" pieces, the latest last.
export const CUSTOM_TITLE_SCRIPT = `grep -o '"customTitle":"\\([^"\\\\]\\|\\\\.\\)*"' "$1" 2>/dev/null | tail -1`;

// The latest /rename in that output, or null.
export function customTitle(out) {
  const last = String(out ?? "").trim().split("\n").pop();
  if (!last) return null;
  try { return JSON.parse(`{${last}}`).customTitle || null; } catch { return null; }
}

// The name to give the tab, or null. live: the terminal's title (glyph stripped); custom: the
// session's latest /rename; applied: the /rename already carried over (a later hand rename wins).
export function renameTo({ tab, live, custom, applied }) {
  if (!tab?.named || !custom || custom === applied) return null;
  if (live !== custom || tab.name === custom) return null;
  return custom;
}
