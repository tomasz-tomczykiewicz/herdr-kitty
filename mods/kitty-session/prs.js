// PRs a Claude Code session talked about, from its transcript (JSONL). Pure: tested with Node.
//
// Counts what the person and Claude wrote (not raw tool output, which would flood
// the list: `gh pr list` prints dozens), plus PRs the session created (`gh pr create`).

const URL_RE = /https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/(\d+)/g;
// "PR #12", "PR 12", "PR-a #12", "PR-ze 12", "pull request #12" — not "PR-02", not a bare "#12".
const NUM_RE = /\b(?:PR(?:-[a-ząćęłńóśźż]+)?|pull request)(?:\s+#?|\s*#)(\d+)\b/gi;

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
export const PREFILTER = "github\\.com|(^|[^a-z])pr([ #-]|$)|pull request|cd |git -C|--repo|-R |gh pr|away_summary|\"Artifact\"|claude\\.ai/";
const PRE_RE = new RegExp(PREFILTER, "i");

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
  // Artifacts the session published: tool_use id → title (until its result names the URL), then the list.
  const artTools = st.artTools && typeof st.artTools === "object" ? { ...st.artTools } : {};
  const artifacts = arr(st.artifacts); // [{url, title, created, updated}]
  let recap = st.recap ?? null; // Claude Code's latest away summary: {text, at}

  const scan = (text, count, numbers, hintLinks, created = false) => {
    const hits = [];
    for (const m of text.matchAll(URL_RE)) hits.push([m.index, m[1], Number(m[2])]);
    if (numbers) for (const m of text.matchAll(NUM_RE)) hits.push([m.index, null, Number(m[1])]);
    for (const [, repo, n] of hits.sort((a, b) => a[0] - b[0])) {
      if (repo) {
        if (hintLinks) hints.push({ repo });
        if (count) mentions.push(created ? { repo, n, created: true } : { repo, n });
      } else if (count) {
        mentions.push({ hint: hints.length - 1, n });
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
            scan(cmd, false, false, true);
          }
          if (/\bgh\s+pr\s+create\b/.test(cmd)) creates.add(b.id);
        }
        if (b?.type === "tool_use" && b.name === "Artifact" && !b.input?.asset && (b.input?.action ?? "publish") === "publish") {
          const i = b.input ?? {};
          artTools[b.id] = i.title || i.description || (typeof i.file_path === "string" ? i.file_path.split("/").pop() : "") || "";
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
        if (b?.type === "tool_result" && gh.has(b.tool_use_id)) scan(textOf(b.content), creates.has(b.tool_use_id), false, true, creates.has(b.tool_use_id));
      }
    }
    if (e.type === "user" || e.type === "assistant") scan(strip(textOf(content)), true, true, true);
  };

  return {
    // Plain data to resume from (createScanner(state)).
    state() { return { hints, mentions, dirs: [...dirs], gh: [...gh], creates: [...creates], artTools, artifacts, recap }; },
    recap() { return recap; },
    // Most recently updated first.
    artifacts() { return [...artifacts].sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0)); },
    feed(text) { for (const raw of String(text ?? "").split("\n")) line(raw); },
    dirs() { return [...dirs]; },
    // → [{repo, number, url, created}], most recently mentioned first, each once;
    // created: the session opened it (`gh pr create`).
    prs(defaultRepo, dirRepos = {}) {
      const repoAt = (i) => {
        for (let k = i; k >= 0; k--) {
          const h = hints[k];
          const r = h.repo ?? (Object.prototype.hasOwnProperty.call(dirRepos, h.dir) ? dirRepos[h.dir] : null);
          if (r) return r;
        }
        return defaultRepo ?? null;
      };
      const seen = new Map(); // url → entry; re-inserted on each mention, so the last mention wins the order
      const byNumber = new Map(); // a number already talked about means the same PR again
      for (const m of mentions) {
        const repo = m.repo ?? byNumber.get(m.n) ?? repoAt(m.hint);
        if (repo && !byNumber.has(m.n)) byNumber.set(m.n, repo);
        if (!repo) continue;
        const url = `https://github.com/${repo}/pull/${m.n}`;
        const created = Boolean(m.created || seen.get(url)?.created);
        seen.delete(url);
        seen.set(url, { repo, number: m.n, url, created });
      }
      return [...seen.values()].reverse();
    },
  };
}

export function extractPRs(jsonlText, defaultRepo, dirRepos = {}) {
  const s = createScanner();
  s.feed(jsonlText);
  return s.prs(defaultRepo, dirRepos);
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
