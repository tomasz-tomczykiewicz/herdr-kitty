// Which agent a notification is about, and what the toast says. Pure: tested with Node.
// `agents` is what kitty-agents publishes: address → { label, space, where, tab, pane, status, cat }
// (where: the folder it runs in now).

const NEEDS = /\bneeds?\b|\bwaiting\b|\binput\b/i;
const FINISHED = /\bfinished\b|\bdone\b/i;

function find(p, agents) {
  const args = p.action?.args ?? {};
  if (typeof args.terminal === "string" && Object.prototype.hasOwnProperty.call(agents, args.terminal)) return [args.terminal, agents[args.terminal]];
  if (typeof args.pane === "string") {
    const hit = Object.entries(agents).find(([, a]) => a.pane === args.pane);
    if (hit) return hit;
  }
  // Fallback: the body names "<space> / <tab>"; use it only when one agent matches.
  const m = /^(.+) \/ (.+)$/.exec(p.body ?? "");
  if (!m) return null;
  const hits = Object.entries(agents).filter(([, a]) => a.space === m[1] && String(a.tab) === m[2]);
  return hits.length === 1 ? hits[0] : null;
}

// → { title, subtitle, cat, address } or null when this isn't about an agent we know.
export function pick(p, agents) {
  if (!p || !agents || typeof agents !== "object") return null;
  const hit = find(p, agents);
  if (!hit) return null;
  const [address, a] = hit;
  const t = p.title ?? "";
  const waiting = NEEDS.test(t) || (!FINISHED.test(t) && a.status === "blocked");
  const name = a.label || t.replace(/\s+(finished|needs you|is done)\b.*$/i, "").trim() || t;
  // Under the task: the folder it runs in (when known), then its state.
  const subtitle = [a.where, waiting ? "🙋 waiting" : "✅ done"].filter(Boolean).join(" · ");
  return { title: name, subtitle, cat: a.cat ?? null, address };
}

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

// The shell command a click on the system notification runs: Herdr's own action,
// else focus the agent. Command names are checked; arguments are quoted.
export function focusCommand(herdrApp, action, address) {
  if (action?.name) {
    if (!/^[a-z][a-z_.]*$/.test(action.name)) return null;
    return `${q(herdrApp)} do ${action.name} ${q(JSON.stringify(action.args ?? {}))}`;
  }
  if (!address) return null;
  return `${q(herdrApp)} do agent.focus ${q(JSON.stringify({ terminal: address }))}`;
}

// The kitten's PNG (for macOS notifications) from its SVG path in the app home.
export function pngFor(home, cat) {
  const m = /^mods\/kitty-agents\/cats\/([a-z+-]+)\.svg$/.exec(cat ?? "");
  return m ? `${home}/mods/kitty-agents/cats/png/${m[1]}.png` : null;
}
