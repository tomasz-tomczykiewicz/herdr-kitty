// PRs a Claude Code session talked about, from its transcript (JSONL). Pure: tested with Node.
//
// Counts what the person and Claude wrote (not raw tool output, which would flood
// the list: `gh pr list` prints dozens), plus PRs the session created (`gh pr create`).

const URL_RE = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;
// "PR #12", "PR 12", "PR-a #12", "PR-ze 12", "pull request #12" — not "PR-02", not a bare "#12".
// Without "#", a one-digit number is a plan's stage ("PR 1", "PR 2/3"), not a GitHub PR.
const NUM_RE = /\b(?:PR(?:-[a-ząćęłńóśźż]+)?|pull request)(?:\s*(#)|\s+)(\d+)\b/gi;
// GitHub issues the same way: a link, or "issue #12" / "issue 12" / "ticket #12" (one digit needs "#").
const ISSUE_URL_RE = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/issues\/(\d+)/g;
const ISSUE_NUM_RE = /\b(?:issues?(?:-[a-ząćęłńóśźż]+)?|ticket(?:-[a-ząćęłńóśźż]+)?)(?:\s*(#)|\s+)(\d+)\b/gi;
// `gh issue <sub> <number|url>`: the issue it works on. create's number comes from its output.
const GH_ISSUE_RE = /\bgh\s+issue\s+(create|view|edit|comment|close|reopen|develop|pin|unpin|lock|unlock|transfer)\b([^\n;&|]*)/g;
// The issue a `gh issue` command names: its first argument that isn't a flag or a flag's value.
function ghIssueArg(args) {
  const words = args.replace(/"[^"]*"|'[^']*'/g, "''").trim().split(/\s+/).filter(Boolean);
  for (let k = 0; k < words.length; k++) {
    const w = words[k];
    if (w.startsWith("-")) { if (!w.includes("=")) k++; continue; }
    return /^#?\d+$/.test(w) ? Number(w.replace("#", "")) : null;
  }
  return null;
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (b?.type === "text" && typeof b.text === "string" ? b.text : "")).join("\n");
}

const strip = (s) => s.replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, " ");

const CD_RE = /(?:^|[;&|(]\s*)cd\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/gm;
const GIT_C_RE = /\bgit\s+-C\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|)]+))/g;
const REPO_FLAG_RE = /(?:^|\s)(?:-R|--repo)[\s=]+([\w.-]+\/[\w.-]+)/g;
const GH_RE = /(?:^|[;&|(]\s*)gh\s/m;
const absolute = (d) => d.startsWith("/") || d === "~" || d.startsWith("~/");

// Lines that can matter (case-insensitive). Everything else is skipped before JSON.parse;
// the panel also hands it to `grep -E -i` so huge transcripts never reach the UI thread.
export const PREFILTER = "github\\.com|(^|[^a-z])pr([ #-]|$)|pull request|issue|ticket|cd |git -C|--repo|-R |gh pr|away_summary|\"Artifact\"|claude\\.ai/|notion|page_id";
const PRE_RE = new RegExp(PREFILTER, "i");

// Notion (its MCP server's tools, any prefix): pages the session created or edited; a fetch only names them.
const NOTION_TOOL = /notion-(create-pages|update-page|duplicate-page|fetch)$/;
const NOTION_ID = /([0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12})(?![0-9a-f])/gi;
// A page id (dashed or not, alone or at the end of a URL) → 32 hex, else null.
export function notionId(s) {
  const all = [...String(s ?? "").matchAll(NOTION_ID)];
  return all.length ? all.at(-1)[1].replace(/-/g, "").toLowerCase() : null;
}
const notionUrl = (id) => `https://app.notion.com/p/${id}`;
// A new page's title: its title property (database pages name it as they like), else its first plain text.
// An edit (strict) renames only through a title property: its other values are statuses, people, dates.
function notionTitle(props, strict = false) {
  if (!props || typeof props !== "object") return "";
  for (const k of ["title", "Title", "Name", "Nazwa", "Task", "Tytuł"]) if (typeof props[k] === "string" && props[k].trim()) return props[k].trim();
  if (strict) return "";
  const v = Object.values(props).find((x) => typeof x === "string" && x.trim() && !/^[[{]|^(user|https?):/.test(x.trim()) && x.length < 200);
  return v ? v.trim() : "";
}
// A ticket's status property, if it has one.
function notionStatus(props) {
  if (!props || typeof props !== "object") return "";
  for (const k of ["Status", "status", "Stan"]) if (typeof props[k] === "string" && props[k].trim()) return props[k].trim();
  return "";
}
// The page properties a fetch prints: <properties>{json}</properties> in its text.
function fetchedProps(text) {
  const m = /<properties>\s*(\{[\s\S]*?\})\s*<\/properties>/.exec(String(text ?? ""));
  return m ? parsed(m[1]) : null;
}
function parsed(text) {
  try { return JSON.parse(text); } catch { return null; }
}

// Folders a command worked in (cd, git -C), absolute or ~ only, in order.
// The command without heredoc bodies (text being written, not run). Lines after a
// heredoc ends are kept: `git commit -F - <<EOF … EOF` then `gh pr create` still counts.
const HEREDOC_RE = /<<(?!<)(-?)\s*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/g;
export function withoutHeredocs(command) {
  const out = [];
  const pending = []; // terminators still to find, in order: { word, tabs }
  for (const line of command.split("\n")) {
    if (pending.length) {
      const { word, tabs } = pending[0];
      if ((tabs ? line.replace(/^\t+/, "") : line) === word) pending.shift();
      continue;
    }
    out.push(line);
    for (const m of line.matchAll(HEREDOC_RE)) pending.push({ word: m[2] ?? m[3] ?? m[4], tabs: m[1] === "-" });
  }
  return out.join("\n");
}

function dirsIn(command) {
  const out = [];
  for (const re of [CD_RE, GIT_C_RE]) {
    for (const m of command.matchAll(re)) {
      const d = m[1] ?? m[2] ?? m[3];
      if (d && absolute(d)) out.push([m.index, d]);
    }
  }
  return out.sort((a, b) => a[0] - b[0]).map(([, d]) => d);
}

// Reads a transcript in pieces (feed) and answers which PRs it mentioned (prs).
// A bare number ("PR #12") belongs to the repo the session last worked with —
// a GitHub link in what was said or in `gh` output, `gh ... -R owner/repo`, or a folder
// it cd'd into (resolved later through dirRepos: folder → owner/repo) — else defaultRepo.
// A number already mentioned keeps the repo it got the first time.
export function createScanner(state = null) {
  const st = state && typeof state === "object" ? state : {};
  const arr = (v) => (Array.isArray(v) ? v : []);
  const hints = arr(st.hints); // {repo} | {dir}, in order
  const mentions = arr(st.mentions); // {repo, n} (a link) | {hint: index into hints, n}
  const dirs = new Set(arr(st.dirs));
  const gh = new Set(arr(st.gh)); // tool_use ids running gh
  const creates = new Set(arr(st.creates)); // tool_use ids running `gh pr create`
  const issueMentions = arr(st.issueMentions); // like mentions, for GitHub issues
  // tool_use ids of `gh issue` commands whose output names the issue: "create" | "touch"
  const issueTools = st.issueTools && typeof st.issueTools === "object" ? { ...st.issueTools } : {};
  // Artifacts the session published: tool_use id → title (until its result names the URL), then the list.
  const artTools = st.artTools && typeof st.artTools === "object" ? { ...st.artTools } : {};
  const artifacts = arr(st.artifacts); // [{url, title, created, updated}]
  const obj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? { ...v } : {});
  const notionTools = obj(st.notionTools); // tool_use id → {kind, titles?, id?, title?}
  const notionTitles = obj(st.notionTitles); // page id → title, from fetches and writes
  const notion = arr(st.notion); // [{id, url, title, status, created, updated, opened}]
  const notionStatuses = obj(st.notionStatuses); // page id → its latest known status
  const touch = (id, title, when, created, status) => {
    if (title) notionTitles[id] = title;
    if (status) notionStatuses[id] = status;
    const found = notion.find((x) => x.id === id);
    const name = title || notionTitles[id] || "";
    const state = notionStatuses[id] ?? null;
    if (found) {
      found.updated = when ?? found.updated;
      if (name) found.title = name;
      found.status = state;
      if (created && found.created == null) found.created = when;
    } else notion.push({ id, url: notionUrl(id), title: name, status: state, created: created ? when : null, updated: when });
  };
  let recap = st.recap ?? null; // Claude Code's latest away summary: {text, at}

  // Links and numbers in text, in order: each link is a repo hint (hintLinks); prs / issues
  // say which kinds count as mentions; created: "pr" | "issue" marks them made here.
  const scan = (text, { prs = false, issues = false, numbers = false, hintLinks = true, created = null } = {}) => {
    const hits = [];
    for (const m of text.matchAll(URL_RE)) hits.push([m.index, m[1], Number(m[2]), "pr"]);
    for (const m of text.matchAll(ISSUE_URL_RE)) hits.push([m.index, m[1], Number(m[2]), "issue"]);
    if (numbers) {
      for (const m of text.matchAll(NUM_RE)) if (m[1] || m[2].length > 1) hits.push([m.index, null, Number(m[2]), "pr"]);
      for (const m of text.matchAll(ISSUE_NUM_RE)) if (m[1] || m[2].length > 1) hits.push([m.index, null, Number(m[2]), "issue"]);
    }
    for (const [, repo, n, kind] of hits.sort((a, b) => a[0] - b[0])) {
      const count = kind === "pr" ? prs : issues;
      const list = kind === "pr" ? mentions : issueMentions;
      if (repo) {
        if (hintLinks) hints.push({ repo });
        if (count) list.push(created === kind ? { repo, n, created: true } : { repo, n });
      } else if (count) {
        list.push({ hint: hints.length - 1, n });
      }
    }
  };

  const line = (raw) => {
    if (!raw.trim() || !PRE_RE.test(raw)) return;
    let e;
    try { e = JSON.parse(raw); } catch { return; }
    if (!e || typeof e !== "object" || e.isMeta || e.isSidechain) return;
    if (e.type === "system" && e.subtype === "away_summary" && typeof e.content === "string") {
      const at = Date.parse(e.timestamp);
      recap = { text: e.content.replace(/\s+/g, " ").trim(), at: Number.isFinite(at) ? at : null };
      return;
    }
    if (!e.message) return;
    const content = e.message.content;
    if (Array.isArray(content)) {
      for (const b of content) {
        if (b?.type === "tool_use" && typeof b.input?.command === "string") {
          const cmd = withoutHeredocs(b.input.command);
          for (const d of dirsIn(cmd)) { dirs.add(d); hints.push({ dir: d }); }
          if (GH_RE.test(cmd)) {
            gh.add(b.id);
            for (const m of cmd.matchAll(REPO_FLAG_RE)) hints.push({ repo: m[1] });
            scan(cmd, { issues: true });
            for (const m of cmd.matchAll(GH_ISSUE_RE)) {
              if (m[1] === "create") { issueTools[b.id] = "create"; continue; }
              if (["comment", "edit", "close", "reopen"].includes(m[1])) issueTools[b.id] ??= "touch";
              const n = ghIssueArg(m[2]);
              if (n != null) issueMentions.push({ hint: hints.length - 1, n });
            }
          }
          if (/\bgh\s+pr\s+create\b/.test(cmd)) creates.add(b.id);
        }
        if (b?.type === "tool_use" && b.name === "Artifact" && !b.input?.asset && (b.input?.action ?? "publish") === "publish") {
          const i = b.input ?? {};
          artTools[b.id] = i.title || i.description || (typeof i.file_path === "string" ? i.file_path.split("/").pop() : "") || "";
        }
        const nt = b?.type === "tool_use" && typeof b.name === "string" ? NOTION_TOOL.exec(b.name) : null;
        if (nt) {
          const i = b.input ?? {};
          if (nt[1] === "create-pages") notionTools[b.id] = { kind: "create", titles: arr(i.pages).map((p) => notionTitle(p?.properties)), statuses: arr(i.pages).map((p) => notionStatus(p?.properties)) };
          else if (nt[1] === "update-page") notionTools[b.id] = { kind: "update", id: notionId(i.page_id), title: notionTitle(i.properties, true), status: notionStatus(i.properties) };
          else if (nt[1] === "duplicate-page") notionTools[b.id] = { kind: "duplicate", title: notionTitles[notionId(i.page_id)] ?? "" };
          else notionTools[b.id] = { kind: "fetch" };
        }
        if (b?.type === "tool_result" && Object.prototype.hasOwnProperty.call(notionTools, b.tool_use_id)) {
          const tool = notionTools[b.tool_use_id];
          delete notionTools[b.tool_use_id];
          const text = textOf(b.content) || (typeof b.content === "string" ? b.content : "");
          const at = Date.parse(e.timestamp);
          const when = Number.isFinite(at) ? at : null;
          const d = b.is_error ? null : parsed(text);
          if (tool.kind === "fetch") {
            const id = notionId(d?.url);
            // A page it opened is listed too (the ticket it works on); a database or view is not.
            const kind = d?.metadata?.type;
            if (id && (!kind || kind === "page")) {
              if (typeof d.title === "string" && d.title.trim()) notionTitles[id] = d.title.trim();
              const status = notionStatus(fetchedProps(d.text));
              if (status) notionStatuses[id] = status;
              let found = notion.find((x) => x.id === id);
              if (!found) { found = { id, url: notionUrl(id), title: "", status: null, created: null, updated: null }; notion.push(found); }
              found.opened = when ?? found.opened ?? null;
              if (notionTitles[id]) found.title = notionTitles[id];
              if (notionStatuses[id]) found.status = notionStatuses[id];
            }
          } else if (tool.kind === "create") {
            arr(d?.pages).forEach((p, k) => { const id = notionId(p?.id ?? p?.url); if (id) touch(id, tool.titles?.[k] ?? "", when, true, tool.statuses?.[k] ?? ""); });
          } else if (tool.kind === "update") {
            if (d && tool.id) touch(tool.id, tool.title, when, false, tool.status);
          } else if (!b.is_error) {
            const id = notionId(d?.page_id ?? d?.id ?? d?.url ?? text);
            if (id) touch(id, tool.title, when, true);
          }
        }
        if (b?.type === "tool_result" && Object.prototype.hasOwnProperty.call(artTools, b.tool_use_id)) {
          const m = /https:\/\/claude\.ai\/(?:code\/)?artifact\/[\w-]+/.exec(textOf(b.content) || (typeof b.content === "string" ? b.content : ""));
          const title = artTools[b.tool_use_id];
          delete artTools[b.tool_use_id];
          if (m) {
            const at = Date.parse(e.timestamp);
            const when = Number.isFinite(at) ? at : null;
            const found = artifacts.find((x) => x.url === m[0]);
            if (found) { found.updated = when ?? found.updated; if (!found.title && title) found.title = title; }
            else artifacts.push({ url: m[0], title, created: when, updated: when });
          }
        }
        if (b?.type === "tool_result" && gh.has(b.tool_use_id)) {
          const id = b.tool_use_id;
          const made = creates.has(id) ? "pr" : issueTools[id] === "create" ? "issue" : null;
          scan(textOf(b.content) || (typeof b.content === "string" ? b.content : ""), { prs: creates.has(id), issues: Object.prototype.hasOwnProperty.call(issueTools, id), created: made });
          delete issueTools[id];
        }
      }
    }
    if (e.type === "user" || e.type === "assistant") scan(strip(textOf(content)), { prs: true, issues: true, numbers: true });
  };

  // Mentions → entries, most recently mentioned first, each once (see prs()).
  function resolve(list, path, defaultRepo, dirRepos) {
    const repoAt = (i) => {
      for (let k = i; k >= 0; k--) {
        const h = hints[k];
        if (h.repo) return { repo: h.repo, guessed: false };
        const r = Object.prototype.hasOwnProperty.call(dirRepos, h.dir) ? dirRepos[h.dir] : null;
        if (r) return { repo: r, guessed: true };
      }
      return defaultRepo ? { repo: defaultRepo, guessed: true } : null;
    };
    const seen = new Map(); // url → entry; re-inserted on each mention, so the last mention wins the order
    const byNumber = new Map(); // a number already talked about means the same PR (issue) again
    for (const m of list) {
      const at = m.repo ? { repo: m.repo, guessed: false } : byNumber.get(m.n) ?? repoAt(m.hint);
      if (!at) continue;
      if (!byNumber.has(m.n) || (byNumber.get(m.n).guessed && !at.guessed && byNumber.get(m.n).repo === at.repo)) byNumber.set(m.n, at);
      const url = `https://github.com/${at.repo}/${path}/${m.n}`;
      const before = seen.get(url);
      const created = Boolean(m.created || before?.created);
      // Sure once any mention named its repo.
      const guessed = at.guessed && (before ? Boolean(before.guessed) : true);
      seen.delete(url);
      seen.set(url, guessed ? { repo: at.repo, number: m.n, url, created, guessed: true } : { repo: at.repo, number: m.n, url, created });
    }
    return [...seen.values()].reverse();
  }

  return {
    // Plain data to resume from (createScanner(state)).
    state() { return { hints, mentions, dirs: [...dirs], gh: [...gh], creates: [...creates], issueMentions, issueTools, artTools, artifacts, notionTools, notionTitles, notionStatuses, notion, recap }; },
    recap() { return recap; },
    // Most recently updated first.
    artifacts() { return [...artifacts].sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)); },
    // Notion pages created, edited or opened here, most recently touched first.
    notion() {
      const last = (x) => Math.max(x.updated ?? 0, x.opened ?? 0);
      return [...notion].sort((a, b) => last(b) - last(a));
    },
    feed(text) { for (const raw of String(text ?? "").split("\n")) line(raw); },
    dirs() { return [...dirs]; },
    // → [{repo, number, url, created, guessed?}], most recently mentioned first, each once;
    // created: the session opened it (`gh pr create`). guessed: a bare number whose repo
    // comes only from a folder the session worked in or from the session's own repo, so
    // it may belong to another repo; a link or a gh command names the repo for sure.
    prs(defaultRepo, dirRepos = {}) { return resolve(mentions, "pull", defaultRepo, dirRepos); },
    // GitHub issues the same way: → [{repo, number, url, created, guessed?}]; created: `gh issue create`.
    issues(defaultRepo, dirRepos = {}) { return resolve(issueMentions, "issues", defaultRepo, dirRepos); },
  };
}

export function extractPRs(jsonlText, defaultRepo, dirRepos = {}) {
  const s = createScanner();
  s.feed(jsonlText);
  return s.prs(defaultRepo, dirRepos);
}

export function extractIssues(jsonlText, defaultRepo, dirRepos = {}) {
  const s = createScanner();
  s.feed(jsonlText);
  return s.issues(defaultRepo, dirRepos);
}

export function collectDirs(jsonlText) {
  const s = createScanner();
  s.feed(jsonlText);
  return s.dirs();
}

const FAILED = new Set(["FAILURE", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE", "ERROR"]);
const PENDING = new Set(["PENDING", "EXPECTED", "QUEUED", "IN_PROGRESS", "WAITING", "REQUESTED"]);

// `gh pr view --json state,isDraft,reviewDecision,statusCheckRollup` → {state, ci, review}.
export function prStatus(pr) {
  const state = pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.isDraft ? "draft" : "open";
  const checks = Array.isArray(pr.statusCheckRollup) ? pr.statusCheckRollup : [];
  let ci = null;
  if (checks.length) {
    const results = checks.map((c) => c.conclusion || c.state || "");
    if (results.some((r) => FAILED.has(r))) ci = "fail";
    else if (checks.some((c) => (c.status && c.status !== "COMPLETED") || PENDING.has(c.state))) ci = "pending";
    else ci = "pass";
  }
  const review = { APPROVED: "approved", CHANGES_REQUESTED: "changes", REVIEW_REQUIRED: "required" }[pr.reviewDecision] ?? null;
  return { state, ci, review };
}

// How far CI got: checks finished out of all, and how many of them failed (null without checks).
export function ciProgress(pr) {
  const checks = Array.isArray(pr?.statusCheckRollup) ? pr.statusCheckRollup : [];
  if (!checks.length) return null;
  const running = (c) => (c.status && c.status !== "COMPLETED") || PENDING.has(c.state);
  return {
    done: checks.filter((c) => !running(c)).length,
    total: checks.length,
    failed: checks.filter((c) => FAILED.has(c.conclusion || c.state || "")).length,
  };
}

// Pill text: "CI ✓", "CI ⏳ 2/5" (finished/all), "CI ✗ 1/5" (failed/all).
export function ciLabel(ci, progress) {
  const p = progress && progress.total > 0 ? progress : null;
  if (ci === "pass") return "CI ✓";
  if (ci === "fail") return p ? `CI ✗ ${p.failed}/${p.total}` : "CI ✗";
  if (ci === "pending") return p ? `CI ⏳ ${p.done}/${p.total}` : "CI ⏳";
  return null;
}

// Review threads aren't in `gh pr view --json`: ask GraphQL (`gh api graphql -F o= -F r= -F n=`).
export const THREADS_QUERY = "query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){pullRequest(number:$n){reviewThreads(first:100){totalCount nodes{isResolved}}}}}";

// GraphQL answer → how many review threads are still unresolved (null when it failed).
export function unresolvedThreads(res) {
  const nodes = res?.data?.repository?.pullRequest?.reviewThreads?.nodes;
  if (!Array.isArray(nodes)) return null;
  return nodes.filter((n) => n && n.isResolved === false).length;
}

// An issue's state and where it sits in GitHub Projects (`gh api graphql -F o= -F r= -F n=`).
export const ISSUE_QUERY = 'query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issue(number:$n){title state stateReason status{name category{key}} projectItems(first:10){nodes{project{title} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}';

// GraphQL answer → {title, state: "open" | "closed" | "not_planned", status: {name, category} | null, projects: [{title, status}]};
// null when there is no such issue. status: the issue's own GitHub status ("In review"), apart from any Project's column.
export function issueStatus(res) {
  const i = res?.data?.repository?.issue;
  if (!i || typeof i !== "object") return null;
  const state = i.state !== "CLOSED" ? "open" : i.stateReason === "NOT_PLANNED" || i.stateReason === "DUPLICATE" ? "not_planned" : "closed";
  const nodes = Array.isArray(i.projectItems?.nodes) ? i.projectItems.nodes : [];
  const projects = nodes.filter((n) => typeof n?.project?.title === "string")
    .map((n) => ({ title: n.project.title, status: typeof n.fieldValueByName?.name === "string" ? n.fieldValueByName.name : null }));
  const status = typeof i.status?.name === "string" ? { name: i.status.name, category: i.status.category?.key ?? null } : null;
  return { title: i.title ?? "", state, status, projects };
}
