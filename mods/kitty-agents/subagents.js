// Claude Code subagents (the Agent tool) run inside the session, so Herdr has no terminal
// for them. Claude Code keeps each one in <transcript>/subagents/agent-<id>.{meta.json,jsonl};
// this lists them. Pure: tested with Node.

// For folder $1, one line per subagent: id, meta mtime, jsonl mtime, first timestamp, rest, meta JSON.
// rest: "rest" when its newest message is its own finished turn (end_turn). A teammate
// (taskKind in_process_teammate) never gets meta.finished: it waits for mail after each turn.
// "stop" when it is "[Request interrupted by user]": stopped (TaskStop, Esc), meta not finished.
// With the parent transcript as $2, first a "KILLED <iso>" line: Claude Code's latest
// agents_killed (it names no agents: it stops every one running then).
export const LIST_SCRIPT = `d="$1"; [ -d "$d" ] || exit 0
if [ -n "$2" ] && [ -f "$2" ]; then
  k=$(tail -c 5000000 "$2" | grep -o '"subtype":"agents_killed","timestamp":"[^"]*"' | tail -1 | cut -d'"' -f8)
  [ -n "$k" ] && printf 'KILLED\\t%s\\n' "$k"
fi
for m in "$d"/agent-*.meta.json; do
  [ -f "$m" ] || continue
  id=\${m##*/agent-}; id=\${id%.meta.json}; j="$d/agent-$id.jsonl"
  mm=$(stat -f %m "$m" 2>/dev/null || echo 0); jm=$(stat -f %m "$j" 2>/dev/null || echo 0)
  st=$(head -c 4000 "$j" 2>/dev/null | grep -o '"timestamp":"[^"]*"' | head -1 | cut -d'"' -f4)
  l=$(tail -c 400000 "$j" 2>/dev/null | grep -E '"type":"(user|assistant)"' | tail -1); r=
  case "$l" in *'"type":"assistant"'*) case "$l" in *'"stop_reason":"end_turn"'*) r=rest;; esac;;
    *'"type":"user"'*) case "$l" in *'[Request interrupted by user'*) r=stop;; esac;; esac
  printf '%s\\t%s\\t%s\\t%s\\t%s\\t' "$id" "$mm" "$jm" "$st" "$r"; tr -d '\\n' < "$m"; echo
done`;

const DONE_FOR = 600; // a finished one stays this long (s)
const STALE = 1800; // a running one with no activity this long is presumed dead (s)

// → [{id, description, type, model, running, started, activity, finishedAt}]
// running first, then most recently active.
export function parseSubagents(stdout, nowSec) {
  const out = [];
  const lines = String(stdout ?? "").split("\n");
  const kill = lines.find((l) => l.startsWith("KILLED\t"));
  const killedAt = kill ? Date.parse(kill.slice(7)) / 1000 : NaN;
  for (const raw of lines) {
    const parts = raw.split("\t");
    if (parts.length < 6) continue;
    const [id, metaM, jsonlM, start, rest] = parts;
    let meta;
    try { meta = JSON.parse(parts.slice(5).join("\t")); } catch { continue; }
    if (!meta || typeof meta !== "object") continue;
    const activity = Math.max(Number(jsonlM) || 0, Number(metaM) || 0);
    // Not finished, but interrupted, or quiet since a later agents_killed: it was stopped then.
    const stopped = meta.finished !== true && rest === "stop";
    const killed = stopped || (meta.finished !== true && Number.isFinite(killedAt) && activity <= killedAt);
    // Its turn ended and no new message came: done (a teammate waiting), since its last write.
    const resting = meta.finished !== true && !killed && rest === "rest";
    const running = meta.finished !== true && !killed && !resting;
    const finishedAt = running ? null : stopped ? activity : killed ? killedAt : resting ? activity : Number(metaM) || 0;
    if (!running && nowSec - finishedAt > DONE_FOR) continue;
    if (running && nowSec - activity > STALE) continue;
    const started = start ? Date.parse(start) / 1000 : null;
    out.push({
      id,
      description: typeof meta.description === "string" && meta.description ? meta.description : "subagent",
      type: meta.agentType ?? null,
      model: meta.model ?? null,
      running,
      killed,
      started: Number.isFinite(started) ? started : null,
      activity,
      finishedAt,
    });
  }
  return out.sort((a, b) => (b.running - a.running) || (b.activity - a.activity));
}

// What the subagent said last (its hand-back report, or text), else what it is doing
// (its latest tool), from a jsonl tail whose first line may be cut.
export function lastText(tail) {
  const clip = (t) => {
    const flat = String(t).replace(/\s+/g, " ").trim();
    return flat.length > 240 ? flat.slice(0, 240) + "…" : flat;
  };
  const lines = String(tail ?? "").split("\n");
  for (let i = lines.length - 1; i >= 0; i--) {
    let e;
    try { e = JSON.parse(lines[i]); } catch { continue; }
    if (e?.type !== "assistant" || !Array.isArray(e.message?.content)) continue;
    const blocks = e.message.content;
    const handback = blocks.find((b) => b?.type === "tool_use" && b.name === "SubagentHandback" && b.input?.message);
    if (handback) return clip(handback.input.message);
    const text = blocks.filter((b) => b?.type === "text" && b.text).map((b) => b.text).join(" ");
    if (text.trim()) return clip(text);
    const tool = blocks.find((b) => b?.type === "tool_use" && b.name);
    if (tool) {
      const i = tool.input ?? {};
      const what = i.description ?? i.file_path ?? i.pattern ?? i.command ?? i.url ?? "";
      return clip(what ? `${tool.name}: ${what}` : tool.name);
    }
  }
  return null;
}

// The rows under an agent, in order: each Herdr sub-agent (kids: [{t, lines}], depth first)
// followed by its own Claude Code subagents, then the agent's own subagents last.
// A subagent row's `lead` is the tree lines in front of its connector.
export function treeRows(addr, kids, subsOf) {
  const claude = (owner, lead) => (subsOf?.[owner] ?? []).map((sub, k, all) => ({ kind: "claude", sub, lead, last: k === all.length - 1 }));
  return [
    ...kids.flatMap((s) => [{ kind: "kid", s }, ...claude(s.t.address, [...s.lines.slice(0, -1), s.lines.at(-1) === "└" ? "" : "│"])]),
    ...claude(addr, []),
  ];
}
