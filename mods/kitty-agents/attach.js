// A pane running `hc attach <name|address>` only shows another terminal: the Claude Code
// session (and its status line file) belongs to that one. Pure: tested with Node.
// kitty-agents keeps a byte copy (mods can't import each other).

const ATTACH = /(?:^|[\s/])hc\s+attach\s+(?:-\S+\s+)*([\w.-]+)/;

const line = (argv) => (Array.isArray(argv) ? argv.join(" ") : typeof argv === "string" ? argv : "");

// The terminal whose session `address` shows: the attached one, else itself.
// `terms`: terminal records (address, name, argv; `hc get` adds the foreground program,
// which is where an attach typed in a pane's shell shows).
export function sessionAddress(terms, address) {
  const list = Array.isArray(terms) ? terms : [];
  const t = list.find((x) => x?.address === address);
  const m = ATTACH.exec(line(t?.foreground?.argv)) ?? ATTACH.exec(line(t?.argv));
  if (!m) return address;
  const target = list.find((x) => x?.address === m[1]) ?? list.find((x) => x?.name === m[1]);
  return target?.address ?? address;
}

// `hc get <terminal> --json` (one record, with its foreground program), for the mods' exec.
export const HC_GET = 'PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"; exec hc get "$1" --json';

// address → the terminal whose session it shows, from `hc get` (cached `ttl` ms; this
// computer only). Used only when the address has no session file of its own.
export function createAttachResolver(exec, terminals, now = Date.now, ttl = 30000) {
  const cache = {};
  return async (address) => {
    if (!address || address.includes("/")) return address;
    const hit = cache[address];
    if (hit && now() - hit.at < ttl) return hit.own;
    let own = address;
    try {
      const r = await exec("sh", ["-c", HC_GET, "hc", address], { timeout: 5000 });
      if (r?.code === 0) own = sessionAddress([JSON.parse(r.stdout), ...(terminals() ?? []).filter((x) => x?.address !== address)], address);
    } catch {}
    cache[address] = { own, at: now() };
    return own;
  };
}
