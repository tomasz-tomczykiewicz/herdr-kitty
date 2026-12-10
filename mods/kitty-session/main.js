// "Session" panel: the focused agent's Claude Code session (what its status line
// shows) and the PRs the session talked about, with their state. Click a PR to
// open it in the browser.
//
// Data: ~/.claude/statusline-command.sh writes ~/.cache/kitty-herdr/sessions/<terminal>.json
// on every refresh; the transcript it points at lists the PRs; `gh` gives their state.

import { View, div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { focused, agents, terminals, shared, setShared, theme, exec, checking, layout, home, appHome } from "herdr";

// agents() plus Claude sessions that report no status, which kitty-agents finds (its
// silent.js) and shares as "kitty.silent": terminal → { status, since, own }.
function allAgents() {
  const real = agents();
  const silent = shared("kitty.silent");
  if (!silent) return real;
  const f = focused()?.terminal;
  const extra = Object.entries(silent).filter(([a]) => !real.some((x) => x.address === a)).map(([address, t]) => ({
    address, app: "claude-code", focused: f === address, status: t.status === "done" && f === address ? "idle" : t.status,
  }));
  return extra.length ? [...real, ...extra] : real;
}
import { createAttachResolver } from "./attach.js";
import * as fs from "fs/promises";
import { createScanner, prStatus, ciProgress, ciLabel, THREADS_QUERY, unresolvedThreads } from "./prs.js";
import { newSession } from "./limits.js";

const HOME = home();
const SESSIONS = `${HOME}/.cache/kitty-herdr/sessions`;
const PR_TTL = 60000;
const PR_TTL_DONE = 30 * 60000; // merged/closed PRs rarely change
// Transcripts can be tens of MB: node scans them outside the UI thread, resuming where it
// stopped (state per transcript), and hands back only the PR-related bits.
const SCAN_CLI = `${appHome()}/mods/kitty-session/scan-cli.mjs`;
const SCAN_STATE = `${HOME}/.cache/kitty-herdr/scan`;
// Bump when prs.js reads a transcript differently: saved scans of the old rules are not reused.
const SCAN_V = 2;

function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

// Only work while the Session panel is shown: hidden copies keep their timers.
function shown() {
  const root = layout();
  const panel = find(root, "panel"), body = find(root, "panel-body");
  return Boolean(panel && !panel.hidden && body?.active === "session");
}
const MAX_PRS = 15;

// Pills: [label, color]. Colors read on light and dark themes (tinted background + colored text).
const STATE = { open: ["Open", "#3fb950"], draft: ["Draft", "#8b949e"], merged: ["Merged", "#a371f7"], closed: ["Closed", "#f85149"] };
const CI = { pass: ["CI ✓", "#3fb950"], fail: ["CI ✗", "#f85149"], pending: ["CI …", "#d29922"] };
const REVIEW = { approved: ["✔ approved", "#3fb950"], changes: ["✏️ changes", "#d29922"], required: ["👀 review", "#58a6ff"] };
// A Notion status's pill color, from common workflow words (English or Polish); grey otherwise.
function statusColor(status) {
  const s = String(status).toLowerCase();
  if (/done|deployed|released|closed|zrobion|gotow|wdrożon/.test(s)) return "#3fb950";
  if (/block|reject|cancel|odrzuc|anulow/.test(s)) return "#f85149";
  if (/test|review|qa|weryfik/.test(s)) return "#d29922";
  if (/deploy|merge|wdroż/.test(s)) return "#a371f7";
  if (/progress|doing|w trakcie|todo|to do/.test(s)) return "#58a6ff";
  return "#8b949e";
}
const AGENT = { working: ["working", "working"], blocked: ["needs you", "blocked"], done: ["done", "done"], idle: ["idle", "dim"] };

function readJSON(key) {
  try {
    const v = JSON.parse(localStorage.getItem(key) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch {}
}

function ago(ms) {
  if (!Number.isFinite(ms)) return "";
  const m = Math.floor((Date.now() - ms) / 60000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  return h < 24 ? `${h} h ago` : `${Math.floor(h / 24)} d ago`;
}

export default class Session extends View {
  init(_props, cx) {
    this.terminal = null; // the agent shown; stays when focus moves to a non-agent pane
    this.loadedFor = null;
    this.session = null;
    this.missing = false;
    this.prs = [];
    this.status = readJSON("prStatus"); // url → { title, state, ci, review, at } | { error, at }
    // What each agent's conversation turned up (PRs, artifacts, Notion, recap), kept across
    // restarts: a switch shows it at once and the scan only adds what's new.
    this.found = readJSON("found"); // address → { prs, artifacts, notion, recap }
    this.scanned = {}; // transcript path → status line `at` it was scanned for
    this.scanners = {}; // transcript path → scanner
    this.dirRepos = {}; // folder the session cd'd into → "owner/repo" | null
    this.loading = false;
    this.attachedTo = createAttachResolver(exec, terminals);
    if (checking()) return;
    cx.timer.every(5000, (cx) => this.load(cx));
  }

  target() {
    const f = focused();
    const list = allAgents();
    const isAgent = (t) => Boolean(t) && list.some((a) => a.address === t);
    // The focused pane first: Herdr's focused agent stays on the last one it knows, which a
    // silent Claude session isn't.
    const t = isAgent(f?.terminal) ? f.terminal : isAgent(f?.agent) ? f.agent : null;
    if (t) this.terminal = t;
    if (!isAgent(this.terminal)) this.terminal = list.find((a) => a.focused)?.address ?? list[0]?.address ?? null;
    return this.terminal;
  }

  async load(cx) {
    const t = this.loadedFor;
    if (!t || this.loading || !shown()) return;
    this.loading = true;
    try {
      let s = null;
      const read = async (a) => { try { return JSON.parse(await fs.readFile(`${SESSIONS}/${a.replace(/\//g, "_")}.json`, "utf8")); } catch { return null; } };
      s = await read(t);
      // An `hc attach` pane shows another terminal: its session is that one's.
      if (!s) { const own = await this.attachedTo(t); if (own !== t) s = await read(own); }
      if (t !== this.loadedFor) return;
      if (!s?.input) {
        // New agent, no status line yet: show the account's limits from the freshest other session.
        let other = null;
        try {
          const r = await exec("sh", ["-c", 'cd "$1" 2>/dev/null && ls -t -- *.json 2>/dev/null | head -1', "latest", SESSIONS], { timeout: 5000 });
          const f = r.stdout.trim();
          if (f) other = JSON.parse(await fs.readFile(`${SESSIONS}/${f}`, "utf8"));
        } catch { other = null; }
        if (t !== this.loadedFor) return;
        this.session = newSession(other, Date.now() / 1000); this.missing = false; this.prs = []; this.prsReady = true;
        return;
      }
      this.session = s; this.missing = false;
      cx.notify(); // stats now; PRs and their state follow
      await this.readPRs(s);
      if (t !== this.loadedFor) return;
      this.prsReady = true;
      this.remember(t);
      await this.fetchStatuses();
      this.saveStatuses();
    } finally {
      this.loading = false;
      if (t === this.loadedFor) cx.notify();
    }
  }

  async readPRs(s) {
    const cwd = s.input.cwd ?? s.input.workspace?.current_dir ?? null;
    const path = s.input.transcript_path;
    if (!path) { this.prs = []; return; }
    if (this.scanned[path] !== s.at || !this.scanners[path]) {
      try {
        const state = `${SCAN_STATE}/v${SCAN_V}-${path.split("/").pop().replace(/[^\w.-]/g, "_")}.json`;
        const r = await exec("node", [SCAN_CLI, path, state], { timeout: 60000 });
        if (r.code !== 0) throw new Error(r.stderr);
        this.scanners[path] = createScanner(JSON.parse(r.stdout).state);
        this.scanned[path] = s.at;
      } catch { if (!this.scanners[path]) { this.prs = []; return; } }
    }
    const scan = { scanner: this.scanners[path] };
    this.recap = scan.scanner.recap();
    this.artifacts = scan.scanner.artifacts().slice(0, 8);
    this.notion = scan.scanner.notion().slice(0, 8);
    // The session's own repo and the folders it worked in, from their git remotes (local, no network).
    await this.resolveDirs([...(cwd ? [cwd] : []), ...scan.scanner.dirs()]);
    this.prs = scan.scanner.prs(cwd ? this.dirRepos[cwd] ?? null : null, this.dirRepos).slice(0, MAX_PRS);
  }

  // Each folder's GitHub repo, from its origin remote (once per folder).
  async resolveDirs(dirs) {
    await Promise.all(dirs.filter((d) => !(d in this.dirRepos)).map(async (d) => {
      const path = d === "~" ? HOME : d.startsWith("~/") ? HOME + d.slice(1) : d;
      try {
        const r = await exec("git", ["-C", path, "remote", "get-url", "origin"], { timeout: 5000 });
        const m = /github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(r.stdout.trim());
        this.dirRepos[d] = r.code === 0 && m ? m[1] : null;
      } catch { this.dirRepos[d] = null; }
    }));
  }

  // Keeps what this agent's scan found; drops agents that are gone.
  remember(address) {
    const live = new Set(allAgents().map((a) => a.address));
    for (const k of Object.keys(this.found)) if (!live.has(k)) delete this.found[k];
    this.found[address] = { prs: this.prs, artifacts: this.artifacts, notion: this.notion, recap: this.recap };
    writeJSON("found", this.found);
  }

  // PR states of the PRs still listed somewhere, so a restart shows them before gh answers.
  saveStatuses() {
    const urls = new Set(Object.values(this.found).flatMap((f) => (f?.prs ?? []).map((p) => p.url)));
    writeJSON("prStatus", Object.fromEntries(Object.entries(this.status).filter(([u]) => urls.has(u))));
  }

  async fetchStatuses() {
    const now = Date.now();
    const ttl = (st) => (st?.state === "merged" || st?.state === "closed" || st?.missing ? PR_TTL_DONE : PR_TTL);
    const stale = this.prs.filter((p) => !this.status[p.url] || now - this.status[p.url].at > ttl(this.status[p.url]));
    await Promise.all(stale.map(async (p) => {
      try {
        const r = await exec("gh", ["pr", "view", p.url, "--json", "title,state,isDraft,reviewDecision,statusCheckRollup"], { timeout: 20000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().split("\n")[0] || "gh failed");
        const pr = JSON.parse(r.stdout);
        const st = { title: pr.title, ...prStatus(pr), checks: ciProgress(pr), threads: null, at: now };
        // Unresolved review comments matter only while the PR is still open.
        const [owner, name] = p.repo.split("/");
        if ((st.state === "open" || st.state === "draft") && owner && name) {
          try {
            const g = await exec("gh", ["api", "graphql", "-f", `query=${THREADS_QUERY}`, "-F", `o=${owner}`, "-F", `r=${name}`, "-F", `n=${p.number}`], { timeout: 20000 });
            if (g.code === 0) st.threads = unresolvedThreads(JSON.parse(g.stdout));
          } catch { st.threads = null; }
        }
        this.status[p.url] = st;
      } catch (e) {
        const error = String(e?.message ?? e);
        // No such PR in that repo: a guessed one (bare number) is then not shown at all.
        this.status[p.url] = /could not resolve to a pullrequest|not found/i.test(error) ? { error, missing: true, at: now } : { error, at: now };
      }
    }));
  }

  // --- look -------------------------------------------------------------

  pill(text, color) {
    return div().flex_none().px(8).h(20).rounded(10).flex().items_center().bg(color + "24")
      .text_size(11).font_medium().text_color(color).child(text);
  }

  card(t) {
    return v_flex().p(12).rounded(12).bg(t.raised).border_1().border_color(t.border);
  }

  heading(t, text) {
    return div().px(2).text_size(10.5).font_semibold().text_color(t.dim).child(text.toUpperCase());
  }

  hero(t, info, name, s, address) {
    const i = s?.input ?? {};
    const effort = i.effort?.level ?? (typeof i.effort === "string" ? i.effort : null);
    const status = allAgents().find((a) => a.address === address)?.status ?? null;
    const st = AGENT[status];
    return h_flex().gap(12).items_center().px(2)
      .when(Boolean(info?.cat), (el) => el.child(div().size(52).flex_none().rounded(14).bg(t.raised).border_1().border_color(t.border)
        .flex().items_center().justify_center().child(image(info.cat).size(36))))
      .child(v_flex().flex_1().min_w(0).gap(6)
        .child(div().truncate().text_size(15).font_semibold().child(name))
        .child(h_flex().gap(5).flex_wrap()
          .when(Boolean(i.model?.display_name), (el) => el.child(this.pill(i.model.display_name, t.accent ?? "#58a6ff")))
          .when(Boolean(effort), (el) => el.child(this.pill(effort, "#8b949e")))
          .when(Boolean(st), (el) => el.child(this.pill(`● ${st[0]}`, t[st[1]] ?? "#8b949e")))));
  }

  tiles(t, s) {
    const c = s.input.cost ?? {};
    const tiles = [];
    if (c.total_lines_added != null) {
      tiles.push(v_flex().flex_1().min_w(0).p(12).rounded(12).bg(t.raised).border_1().border_color(t.border).gap(2)
        .child(h_flex().gap(8).text_size(17).font_semibold()
          .child(div().text_color("#3fb950").child(`+${c.total_lines_added}`))
          .child(div().text_color("#f85149").child(`−${c.total_lines_removed ?? 0}`)))
        .child(div().text_size(11).text_color(t.dim).child("lines changed")));
    }
    return tiles.length ? h_flex().gap(8).children(tiles) : null;
  }

  recapCard(t) {
    const r = this.recap;
    if (!r?.text) return null;
    return this.card(t).gap(6)
      .child(h_flex().items_center().gap(8)
        .child(div().flex_1().child(this.heading(t, "Where we left off")))
        .child(div().flex_none().text_size(10.5).text_color(t.dim).child(ago(r.at))))
      .child(div().text_size(12.5).line_height(1.45).text_color(t.foreground).child(r.text));
  }

  artifactCard(t, a) {
    return h_flex().id(`art-${a.url}`).gap(10).p(10).rounded(10).bg(t.raised).border_1().border_color(t.border).items_center()
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => { exec("open", [a.url]).catch(() => {}); })
      .child(div().size(28).flex_none().rounded(8).bg("#a371f724").flex().items_center().justify_center()
        .text_size(14).text_color("#a371f7").child("◆"))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().truncate().text_size(12.5).font_medium().child(a.title || "Artifact"))
        .child(div().truncate().text_size(11).text_color(t.dim).child(
          [a.updated ? `updated ${ago(a.updated)}` : null, "claude.ai"].filter(Boolean).join(" · "))));
  }

  // A Notion page the session created, edited or opened; a click opens it. Under its name: its status, then when.
  notionCard(t, n) {
    const when = n.created != null && n.created === n.updated ? `created ${ago(n.created)}`
      : n.updated && n.updated >= (n.opened ?? 0) ? `edited ${ago(n.updated)}`
      : n.opened ? `opened ${ago(n.opened)}` : null;
    return h_flex().id(`notion-${n.id}`).gap(10).p(10).rounded(10).bg(t.raised).border_1().border_color(t.border).items_center()
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => { exec("open", [n.url]).catch(() => {}); })
      .child(div().size(28).flex_none().rounded(8).bg(t.hover).border_1().border_color(t.border).flex().items_center().justify_center()
        .text_size(14).font_bold().text_color(t.foreground).child("N"))
      .child(v_flex().flex_1().min_w(0).gap(4)
        .child(div().truncate().text_size(12.5).font_medium().child(n.title || "Notion page"))
        .child(h_flex().gap(6).items_center().min_w(0)
          .when(Boolean(n.status), (el) => el.child(this.pill(n.status, statusColor(n.status))))
          .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.dim).child([when, "Notion"].filter(Boolean).join(" · ")))));
  }

  prCard(t, p) {
    const st = this.status[p.url];
    const pills = [];
    if (st?.error) pills.push(this.pill("no status", "#8b949e"));
    else if (!st) pills.push(this.pill("…", "#8b949e"));
    else {
      if (STATE[st.state]) pills.push(this.pill(...STATE[st.state]));
      if (CI[st.ci]) pills.push(this.pill(ciLabel(st.ci, st.checks), CI[st.ci][1]));
      if (REVIEW[st.review]) pills.push(this.pill(...REVIEW[st.review]));
      if (st.threads > 0) pills.push(this.pill(`💬 ${st.threads}`, "#d29922").tooltip(`${st.threads} unresolved review ${st.threads === 1 ? "comment" : "comments"}`));
    }
    return v_flex().id(`pr-${p.url}`).gap(8).p(10).rounded(10).bg(t.raised).border_1().border_color(t.border)
      .cursor_pointer().hover((s) => s.bg(t.hover))
      .on_click(() => { exec("open", [p.url]).catch(() => {}); })
      .child(h_flex().gap(6).min_w(0).items_center()
        .child(div().flex_none().text_size(12.5).font_semibold().text_color(t.dim).child(`#${p.number}`))
        .child(div().flex_1().min_w(0).truncate().text_size(12.5).font_medium().child(st?.title ?? p.repo)))
      .child(h_flex().gap(5).items_center().min_w(0)
        .children(pills)
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(11).text_color(t.dim).tooltip(p.repo).child(p.repo.split("/")[1])));
  }

  // The subagent picked in the Agents list, if it belongs to the agent shown here.
  // Its live state comes from kitty-agents; the last known one stays after it leaves the list.
  subagent(t, address) {
    const pick = shared("kitty.subagent");
    if (!pick || pick.parent !== address) return null;
    const live = (shared("kitty.subagents") ?? {})[address]?.find((x) => x.id === pick.id) ?? null;
    // Only while it's in the Agents list (running, or finished/stopped < 10 min ago).
    const sub = live;
    if (!sub) return null;
    const now = Date.now() / 1000;
    const mins = (sec) => (sec < 60 ? "<1 min" : sec < 3600 ? `${Math.floor(sec / 60)} min` : `${Math.floor(sec / 3600)} h ${Math.floor(sec / 60) % 60} min`);
    const state = sub.running ? `🔄 running${sub.started ? ` ${mins(now - sub.started)}` : ""}`
      : sub.killed ? `✗ stopped ${mins(now - sub.finishedAt)} ago`
      : `✅ finished ${mins(now - sub.finishedAt)} ago`;
    return this.card(t).gap(6).border_color(t.accent ?? t.border)
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().child(this.heading(t, "Subagent")))
        .child(div().id("subagent-close").px(4).rounded(4).cursor_pointer().text_color(t.dim).hover((s) => s.bg(t.hover).text_color(t.foreground))
          .on_click(() => setShared("kitty.subagent", null)).child("×")))
      .child(div().font_semibold().child(sub?.description ?? "subagent"))
      .child(div().text_size(12).text_color(t.dim).child([sub?.type, sub?.model, state].filter(Boolean).join(" · ")))
      .when(Boolean(sub?.last), (el) => el.child(div().pt(4).text_size(12).text_color(t.muted).child(`„${sub.last}”`)));
  }

  render(cx) {
    const t = theme();
    const address = this.target();
    if (address !== this.loadedFor) {
      this.loadedFor = address;
      // What the last scan found shows at once; the scan below only adds what's new.
      const known = address ? this.found[address] : null;
      this.session = null; this.missing = false;
      this.prs = known?.prs ?? []; this.prsReady = Boolean(known);
      this.recap = known?.recap ?? null; this.artifacts = known?.artifacts ?? []; this.notion = known?.notion ?? [];
      cx.spawn(async (cx) => this.load(cx));
    }
    const info = (shared("kitty.agents") ?? {})[address] ?? null;
    const app = allAgents().find((a) => a.address === address)?.app ?? null;
    const unsupported = !address ? null
      : address.includes("/") ? "Sessions on other machines are not supported yet."
      : app && app !== "claude-code" ? "This is not a Claude Code session." : null;
    // Opened again after being hidden: refresh now, not on the next tick.
    const isShown = shown();
    if (isShown && !this.wasShown && address) cx.spawn(async (cx) => this.load(cx));
    this.wasShown = isShown;
    const s = this.session;
    const name = info?.label ?? s?.input?.session_name ?? address ?? "";
    const sub = address ? this.subagent(t, address) : null;
    const note = (text) => div().px(8).py(6).text_size(12).text_color(t.dim).child(text);

    // A bare number whose repo is only a guess shows once GitHub has that PR there.
    const confirmed = (p) => { const st = this.status[p.url]; return Boolean(st) && !st.error; };
    const prs = this.prs.filter((p) => !p.guessed || confirmed(p));
    const prSections = [["Created in this session", prs.filter((p) => p.created)], ["Mentioned in the conversation", prs.filter((p) => !p.created)]]
      .filter(([, list]) => list.length);
    const tiles = s && !s.fresh ? this.tiles(t, s) : null;

    return v_flex().id("kitty-session").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().font_semibold().child("Session"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(info?.space ?? "")))
      .child(div().flex_1().min_h(0).relative()
        .child(v_flex().id("kitty-session-body").absolute().inset_0().overflow_y_scroll().p(12).gap(12)
          .when(!address, (el) => el.child(note("No agents.")))
          .when(Boolean(address), (el) => el
            .child(this.hero(t, info, name, s, address))
            .when(Boolean(sub), (el) => el.child(sub))
            .when(Boolean(unsupported), (el) => el.child(note(unsupported)))
            .when(!unsupported && this.missing, (el) => el.child(note("No session data yet. It shows up after Claude Code's first reply in this agent (status line).")))
            .when(!unsupported && !s && !this.missing, (el) => el.child(note("Loading…")))
            .when(!unsupported && Boolean(s?.fresh), (el) => el.child(note("No session data yet. It shows up after Claude Code's first reply in this agent (status line).")))
            .when(!unsupported && Boolean(s) && !s.fresh, (el) => el
              .when(Boolean(this.recapCard(t)), (el) => el.child(this.recapCard(t)))
              .when(Boolean(tiles), (el) => el.child(tiles))
              .when(this.artifacts?.length > 0, (el) => el.child(v_flex().gap(8).pt(4)
                .child(this.heading(t, `Artifacts · ${this.artifacts.length}`))
                .children(this.artifacts.map((a) => this.artifactCard(t, a)))))
              .when(this.notion?.length > 0, (el) => el.child(v_flex().gap(8).pt(4)
                .child(this.heading(t, `Notion · ${this.notion.length}`))
                .children(this.notion.map((n) => this.notionCard(t, n)))))
              .child(v_flex().gap(8).pt(4)
                .child(this.heading(t, `Pull requests${prs.length ? ` · ${prs.length}` : ""}`))
                .when(!prs.length, (el) => el.child(note(this.prsReady ? "No PRs mentioned." : "Looking for PRs in the conversation…")))
                .children(prSections.map(([title, list]) => v_flex().gap(6)
                  .child(div().px(2).text_size(11).text_color(t.muted).child(`${title} · ${list.length}`))
                  .children(list.map((p) => this.prCard(t, p))))))))));
  }
}
