import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);

const user = (content) => JSON.stringify({ type: "user", message: { role: "user", content } });
const asst = (content) => JSON.stringify({ type: "assistant", message: { role: "assistant", content } });
const text = (t) => [{ type: "text", text: t }];
const toolUse = (id, command) => asst([{ type: "tool_use", id, name: "Bash", input: { command } }]);
const toolResult = (id, content) => user([{ type: "tool_result", tool_use_id: id, content }]);
const jsonl = (...lines) => lines.join("\n");
const R = "acme/app";
const u = (n, repo = R, created = false) => ({ repo, number: n, url: `https://github.com/${repo}/pull/${n}`, created });

test("URL w wiadomości użytkownika", () => {
  assert.deepEqual(extractPRs(jsonl(user("zobacz https://github.com/foo/bar/pull/7 pls")), null), [u(7, "foo/bar")]);
});

test("PR #12, PR 12, PR-a #13, pull request #14 z repo sesji", () => {
  const got = extractPRs(jsonl(user("PR #12 i PR 15"), asst(text("Poprawiłem PR-a #13. Zobacz pull request #14."))), R);
  assert.deepEqual(got.map((p) => p.number).sort(), [12, 13, 14, 15]);
});

test("gołe #12 i PR-02 ignorowane", () => {
  assert.deepEqual(extractPRs(jsonl(user("krok #12, temat PR-02 Jutro")), R), []);
});

test("bez repo sesji numery bez URL pomijane", () => {
  assert.deepEqual(extractPRs(jsonl(user("PR #12")), null), []);
});

test("zwykły wynik narzędzia ignorowany, gh pr create brany", () => {
  const got = extractPRs(jsonl(
    toolUse("a", "gh pr list"),
    toolResult("a", "https://github.com/acme/app/pull/1\nhttps://github.com/acme/app/pull/2"),
    toolUse("b", "git push && gh pr create --title x --body y"),
    toolResult("b", [{ type: "text", text: "https://github.com/acme/app/pull/3\n" }]),
  ), R);
  assert.deepEqual(got, [u(3, R, true)]);
});

test("ostatnio wspomniane pierwsze, bez duplikatów", () => {
  const got = extractPRs(jsonl(user("PR #1"), user("PR #2"), asst(text("wracam do PR #1"))), R);
  assert.deepEqual(got, [u(1), u(2)]);
});

test("linie nie-JSON, meta i sidechain pomijane", () => {
  const meta = JSON.stringify({ type: "user", isMeta: true, message: { role: "user", content: "PR #5" } });
  const side = JSON.stringify({ type: "assistant", isSidechain: true, message: { role: "assistant", content: text("PR #6") } });
  assert.deepEqual(extractPRs(jsonl("{zepsute", "", meta, side, user("PR #7")), R), [u(7)]);
});

test("system-reminder w treści nie liczy się", () => {
  assert.deepEqual(extractPRs(jsonl(user("ok <system-reminder>PR #9</system-reminder> dalej")), R), []);
});

test("URL z /files lub /commits i z kropką na końcu", () => {
  const got = extractPRs(jsonl(user("https://github.com/acme/app/pull/8/files oraz https://github.com/acme/app/pull/9.")), null);
  assert.deepEqual(got, [u(9), u(8)]);
});

test("prStatus: stan, CI, review", async () => {
  const { prStatus } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  assert.deepEqual(prStatus({ state: "OPEN", isDraft: false, reviewDecision: "APPROVED", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SUCCESS" }] }),
    { state: "open", ci: "pass", review: "approved" });
  assert.deepEqual(prStatus({ state: "OPEN", isDraft: true, reviewDecision: "REVIEW_REQUIRED", statusCheckRollup: [{ status: "IN_PROGRESS", conclusion: "" }, { state: "SUCCESS" }] }),
    { state: "draft", ci: "pending", review: "required" });
  assert.deepEqual(prStatus({ state: "OPEN", reviewDecision: "CHANGES_REQUESTED", statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }, { status: "IN_PROGRESS" }] }),
    { state: "open", ci: "fail", review: "changes" });
  assert.deepEqual(prStatus({ state: "MERGED", reviewDecision: "", statusCheckRollup: [] }), { state: "merged", ci: null, review: null });
  assert.deepEqual(prStatus({ state: "CLOSED" }), { state: "closed", ci: null, review: null });
  assert.deepEqual(prStatus({ state: "OPEN", statusCheckRollup: [{ status: "COMPLETED", conclusion: "SKIPPED" }, { state: "ERROR" }] }).ci, "fail");
});

test("numer wiąże się z ostatnio używanym repo (cd / -R / link)", async () => {
  const { extractPRs, collectDirs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const log = jsonl(
    toolUse("a", "cd /r/mobile && git show origin/main:x"),
    asst(text("Zrobił to PR #515.")),
    toolUse("b", "gh pr view 7 -R acme/web"),
    asst(text("PR #7 jest ok")),
    user("a link https://github.com/acme/api/pull/3 i PR 4"),
  );
  assert.deepEqual(collectDirs(log), ["/r/mobile"]);
  const got = extractPRs(log, R, { "/r/mobile": "acme/mobile" });
  assert.deepEqual(got, [u(4, "acme/api"), u(3, "acme/api"), u(7, "acme/web"), u(515, "acme/mobile")]);
});

test("nieznany katalog → repo sesji", async () => {
  const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  assert.deepEqual(extractPRs(jsonl(toolUse("a", "cd /tmp/x && ls"), user("PR #2")), R, {}), [u(2)]);
});

test("collectDirs: cudzysłowy, ~, git -C, względne pomijane", async () => {
  const { collectDirs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const log = jsonl(toolUse("a", `cd "/a b/c" && x; cd ~/repo && y`), toolUse("b", "git -C /d/e status && cd rel"));
  assert.deepEqual(collectDirs(log), ["/a b/c", "~/repo", "/d/e"]);
});

test("scanner: dwa kawałki = jeden, stan przechodzi między kawałkami", async () => {
  const { createScanner, extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const a = jsonl(toolUse("a", "cd /r/mobile && ls"), toolUse("b", "gh pr create --title x"));
  const b = jsonl(toolResult("b", "https://github.com/acme/mobile/pull/9"), asst(text("PR #5 gotowy")));
  const s = createScanner();
  s.feed(a); s.feed(b);
  const dirRepos = { "/r/mobile": "acme/mobile" };
  assert.deepEqual(s.prs(R, dirRepos), extractPRs(a + "\n" + b, R, dirRepos));
  assert.deepEqual(s.prs(R, dirRepos), [u(5, "acme/mobile"), u(9, "acme/mobile", true)]);
  assert.deepEqual(s.dirs(), ["/r/mobile"]);
});

test("link w zwykłym wyniku narzędzia nie zmienia repo; z gh już tak", async () => {
  const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const readOut = jsonl(toolUse("a", "cat CHANGELOG.md"), toolResult("a", "see https://github.com/flutter/flutter/pull/9999"), user("PR #45"));
  assert.deepEqual(extractPRs(readOut, R), [u(45)]);
  const ghOut = jsonl(toolUse("a", "gh pr list"), toolResult("a", "https://github.com/acme/web/pull/1"), user("PR #45"));
  assert.deepEqual(extractPRs(ghOut, R), [u(45, "acme/web")]);
});

test("-R w wiadomości commita nie zmienia repo; w gh tak", async () => {
  const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  assert.deepEqual(extractPRs(jsonl(toolUse("a", `git commit -m "use -R other/repo flag"`), user("PR #1")), R), [u(1)]);
  assert.deepEqual(extractPRs(jsonl(toolUse("a", "gh pr checks 3 --repo acme/web"), user("PR #1")), R), [u(1, "acme/web")]);
});

test("PREFILTER przepuszcza linie z PR i odrzuca zwykłe", async () => {
  const { PREFILTER } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const re = new RegExp(PREFILTER, "i");
  for (const l of [user("PR #1"), user("pr-a 3"), toolUse("a", "cd /x"), toolUse("a", "gh pr create"), user("https://github.com/a/b/pull/1"), user("pull request #2")]) assert.ok(re.test(l), l);
  for (const l of [user("prompt process"), asst(text("zwykła odpowiedź"))]) assert.ok(!re.test(l), l);
});

test("scanner: stan da się zapisać i wznowić", async () => {
  const { createScanner } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const a = jsonl(toolUse("a", "cd /r/mobile && ls"), toolUse("b", "gh pr create --title x"));
  const b = jsonl(toolResult("b", "https://github.com/acme/mobile/pull/9"), asst(text("PR #5 gotowy")));
  const one = createScanner(); one.feed(a); one.feed(b);
  const first = createScanner(); first.feed(a);
  const resumed = createScanner(JSON.parse(JSON.stringify(first.state()))); resumed.feed(b);
  const dr = { "/r/mobile": "acme/mobile" };
  assert.deepEqual(resumed.prs(R, dr), one.prs(R, dr));
  assert.deepEqual(resumed.dirs(), one.dirs());
});

test("powtórzony numer to ten sam PR, nawet po zmianie katalogu", async () => {
  const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const log = jsonl(
    toolUse("a", "cd /r/mobile && ls"),
    asst(text("Wyłączył to PR #515, a dodał PR #336.")),
    toolUse("b", "cd /r/backend && ls"),
    user("canAddMeetReminder: false since PR #515"),
    asst(text("A w backendzie PR #77")),
  );
  const got = extractPRs(log, R, { "/r/mobile": "acme/mobile", "/r/backend": "acme/backend" });
  assert.deepEqual(got, [u(77, "acme/backend"), u(515, "acme/mobile"), u(336, "acme/mobile")]);
});

test("created: PR z gh pr create oznaczony, wspomniane nie", async () => {
  const { extractPRs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const got = extractPRs(jsonl(
    user("zobacz PR #4"),
    toolUse("b", "gh pr create --title x"),
    toolResult("b", "https://github.com/acme/app/pull/9"),
    asst(text("Utworzyłem https://github.com/acme/app/pull/9, a PR #4 zostaje")),
  ), R);
  assert.deepEqual(got.map((p) => [p.number, p.created]), [[4, false], [9, true]]);
});

test("treść heredoc w komendzie nie ustawia repo ani katalogu", async () => {
  const { extractPRs, collectDirs } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const cmd = "python3 - <<'EOF'\n# docs: gh pr view 1 -R owner/repo; cd /x/y\nprint(1)\nEOF";
  const log = jsonl(toolUse("a", cmd), user("PR #515"));
  assert.deepEqual(extractPRs(log, R), [u(515)]);
  assert.deepEqual(collectDirs(log), []);
  // gh pr create with a heredoc body still counts
  const create = jsonl(toolUse("b", "gh pr create --title x --body \"$(cat <<'EOF'\nopis\nEOF\n)\""), toolResult("b", "https://github.com/acme/app/pull/3"));
  assert.deepEqual(extractPRs(create, R), [u(3, R, true)]);
});

test("recap: ostatnie podsumowanie away_summary z czasem", async () => {
  const { createScanner } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const sys = (text, ts) => JSON.stringify({ type: "system", subtype: "away_summary", content: text, timestamp: ts });
  const s = createScanner();
  s.feed(jsonl(sys("Pierwszy", "2027-01-15T08:00:00.000Z"), user("x"), sys("Robimy baner  i\nwysyłkę", "2027-01-15T09:00:00.000Z")));
  assert.deepEqual(s.recap(), { text: "Robimy baner i wysyłkę", at: Date.parse("2027-01-15T09:00:00.000Z") });
  assert.equal(createScanner().recap(), null);
});

test("artefakty: unikalne URL-e z publikacji, tytuł, pierwsza i ostatnia data, najnowsze pierwsze", async () => {
  const { createScanner } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const art = (id, input) => JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id, name: "Artifact", input }] } });
  const res = (id, text, ts) => JSON.stringify({ type: "user", timestamp: ts, message: { content: [{ type: "tool_result", tool_use_id: id, content: [{ type: "text", text }] }] } });
  const s = createScanner();
  s.feed(jsonl(
    art("q", { action: "quickstart", intent: "other" }),
    res("q", "see https://claude.ai/artifact/TYPEDOCS for types", "2027-01-15T07:00:00.000Z"),
    art("a", { file_path: "/x/demo-site/index.html", description: "Katalog 40 sytuacji agenta" }),
    res("a", "Published https://claude.ai/artifact/AAA111 (private)", "2027-01-15T08:00:00.000Z"),
    art("b", { file_path: "/x/plan.html", title: "Plan wdrożenia" }),
    res("b", "Published https://claude.ai/code/artifact/bbb-222", "2027-01-15T08:30:00.000Z"),
    art("c", { file_path: "/x/demo-site/index.html" }),
    res("c", "Updated https://claude.ai/artifact/AAA111", "2027-01-15T09:00:00.000Z"),
    art("r", { action: "read", url: "https://claude.ai/artifact/OTHER" }),
    res("r", "content of https://claude.ai/artifact/OTHER", "2027-01-15T09:30:00.000Z"),
  ));
  const got = s.artifacts();
  assert.deepEqual(got.map((x) => x.url), ["https://claude.ai/artifact/AAA111", "https://claude.ai/code/artifact/bbb-222"]);
  assert.equal(got[0].title, "Katalog 40 sytuacji agenta");
  assert.equal(got[0].updated, Date.parse("2027-01-15T09:00:00.000Z"));
  assert.equal(got[0].created, Date.parse("2027-01-15T08:00:00.000Z"));
  assert.equal(got[1].title, "Plan wdrożenia");
});

test("artefakty: stan przechodzi przez state()", async () => {
  const { createScanner } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const art = JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "a", name: "Artifact", input: { file_path: "/x/y.html" } }] } });
  const res = JSON.stringify({ type: "user", timestamp: "2027-01-15T08:00:00.000Z", message: { content: [{ type: "tool_result", tool_use_id: "a", content: "https://claude.ai/artifact/ZZ9" }] } });
  const one = createScanner(); one.feed(art);
  const two = createScanner(JSON.parse(JSON.stringify(one.state()))); two.feed(res);
  assert.deepEqual(two.artifacts().map((x) => [x.url, x.title]), [["https://claude.ai/artifact/ZZ9", "y.html"]]);
});

test("gh pr create po heredoc commita liczy się jako utworzony; treść heredoców dalej ignorowana", () => {
  const cmd = [
    "git add -A && git commit -q -F - <<'EOF'",
    "chore: drop keys; see gh pr view 9 -R owner/repo, cd /x/y",
    "EOF",
    "git push -q -u origin feat 2>&1 | tail -2",
    "gh pr create --repo acme/backend --base main --title \"x\" --body \"$(cat <<'EOF'",
    "## What\n- cd /z; -R other/repo",
    "EOF",
    ")\"",
  ].join("\n");
  const log = jsonl(toolUse("c", cmd), toolResult("c", "remote: x\nhttps://github.com/acme/backend/pull/1733"));
  assert.deepEqual(extractPRs(log, R), [u(1733, "acme/backend", true)]);
  // <<- with tabs, and a here-string (<<<) is not a heredoc
  const tabbed = jsonl(toolUse("d", "cat <<-END >f\n\tgh pr create -R bad/one\n\tEND\ngh pr create -R acme/two"), toolResult("d", "https://github.com/acme/two/pull/5"));
  assert.deepEqual(extractPRs(tabbed, R), [u(5, "acme/two", true)]);
  const herestr = jsonl(toolUse("e", "grep x <<< \"$v\" && gh pr create"), toolResult("e", "https://github.com/acme/app/pull/6"));
  assert.deepEqual(extractPRs(herestr, R), [u(6, R, true)]);
});

test("ciProgress i ciLabel: ile checków skończonych i ile padło", async () => {
  const { ciProgress, ciLabel } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const rollup = [
    { status: "COMPLETED", conclusion: "SUCCESS" },
    { status: "IN_PROGRESS", conclusion: "" },
    { status: "QUEUED" },
    { state: "SUCCESS" },
    { state: "PENDING" },
  ];
  assert.deepEqual(ciProgress({ statusCheckRollup: rollup }), { done: 2, total: 5, failed: 0 });
  assert.deepEqual(ciProgress({ statusCheckRollup: [{ status: "COMPLETED", conclusion: "FAILURE" }, { state: "ERROR" }, { status: "COMPLETED", conclusion: "SUCCESS" }] }), { done: 3, total: 3, failed: 2 });
  assert.equal(ciProgress({}), null);
  assert.equal(ciLabel("pending", { done: 2, total: 5, failed: 0 }), "CI ⏳ 2/5");
  assert.equal(ciLabel("fail", { done: 2, total: 5, failed: 1 }), "CI ✗ 1/5");
  assert.equal(ciLabel("pass", { done: 5, total: 5, failed: 0 }), "CI ✓");
  assert.equal(ciLabel("pending", null), "CI ⏳");
});

test("unresolvedThreads: liczy nierozwiązane wątki review z odpowiedzi GraphQL", async () => {
  const { unresolvedThreads, THREADS_QUERY } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);
  const res = (nodes) => ({ data: { repository: { pullRequest: { reviewThreads: { totalCount: nodes.length, nodes } } } } });
  assert.equal(unresolvedThreads(res([{ isResolved: false }, { isResolved: true }, { isResolved: false, isOutdated: true }])), 2);
  assert.equal(unresolvedThreads(res([])), 0);
  assert.equal(unresolvedThreads({ errors: [{ message: "x" }] }), null);
  assert.equal(unresolvedThreads(null), null);
  assert.match(THREADS_QUERY, /reviewThreads\(first: ?100\)/);
});
