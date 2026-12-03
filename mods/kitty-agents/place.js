// Where a row's terminal is now: its pane's live folder (panes() cwd). The row shows the
// folder's own name; the tooltip shows the whole path and the git branch. Pure: tested with Node.

const trim = (p) => (p.length > 1 ? p.replace(/\/+$/, "") : p);
// The path with ~ for the home folder (only a whole home, not /Users/someone-else).
const tilde = (p, home) => {
  const h = home ? trim(home) : null;
  if (h && p === h) return "~";
  if (h && p.startsWith(`${h}/`)) return `~${p.slice(h.length)}`;
  return p;
};

export function placeName(cwd, home) {
  if (!cwd) return null;
  const p = tilde(trim(cwd), home);
  if (p === "~" || p === "/") return p;
  return p.slice(p.lastIndexOf("/") + 1) || p;
}

export function placeTip(cwd, branch, home) {
  if (!cwd) return null;
  const p = tilde(trim(cwd), home);
  return branch ? `${p} · ${branch}` : p;
}
