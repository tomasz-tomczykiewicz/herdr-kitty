import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { createScanner, extractIssues, extractPRs, issueStatus, ISSUE_QUERY } = await import(`${homedir()}/.config/herdr-app/mods/kitty-session/prs.js`);

const user = (content) => JSON.stringify({ type: "user", message: { role: "user", content } });
const asst = (content) => JSON.stringify({ type: "assistant", message: { role: "assistant", content } });
const text = (t) => [{ type: "text", text: t }];
const toolUse = (id, command) => asst([{ type: "tool_use", id, name: "Bash", input: { command } }]);
const toolResult = (id, content) => user([{ type: "tool_result", tool_use_id: id, content }]);
const jsonl = (...lines) => lines.join("\n");
const R = "acme/app";
const short = (list) => list.map((i) => [i.repo, i.number, i.created, Boolean(i.guessed)]);

test("issues: link do issue w rozmowie to issue, nie PR", () => {
  const t = jsonl(user("zobacz https://github.com/foo/bar/issues/7 i https://github.com/foo/bar/pull/8"));
  assert.deepEqual(short(extractIssues(t, null)), [["foo/bar", 7, false, false]]);
  assert.equal(extractIssues(t, null)[0].url, "https://github.com/foo/bar/issues/7");
  assert.deepEqual(extractPRs(t, null).map((p) => p.number), [8]);
});

test("issues: „issue #12”, „issue 15” z repo sesji (zgadnięte); „issue 3” bez # to nie numer", () => {
  const got = extractIssues(jsonl(asst(text("Zamykam issue #12, potem issue 15. Krok issue 3 później."))), R);
  assert.deepEqual(short(got).sort((a, b) => a[1] - b[1]), [[R, 12, false, true], [R, 15, false, true]]);
});

test("issues: gh issue create → utworzone w sesji (URL z wyniku)", () => {
  const got = extractIssues(jsonl(
    toolUse("c", 'gh issue create --repo foo/bar --title "Bug" --body "x"'),
    toolResult("c", "https://github.com/foo/bar/issues/41\n"),
  ), R);
  assert.deepEqual(short(got), [["foo/bar", 41, true, false]]);
});

test("issues: gh issue view/edit/comment/close z numerem i --repo; zmienna ($N) i gh issue list pomijane", () => {
  const got = extractIssues(jsonl(
    toolUse("v", "gh issue view 12 --repo foo/bar --json title"),
    toolUse("e", "gh issue edit 13 -R foo/bar --add-label x"),
    toolUse("x", 'gh issue comment $N --repo foo/bar --body "y"'),
    toolUse("l", "gh issue list --repo foo/bar --limit 50"),
    toolResult("l", "https://github.com/foo/bar/issues/90\nhttps://github.com/foo/bar/issues/91"),
    toolUse("u", "gh project item-add 3 --owner foo --url https://github.com/foo/baz/issues/5"),
  ), null);
  assert.deepEqual(short(got), [["foo/baz", 5, false, false], ["foo/bar", 13, false, false], ["foo/bar", 12, false, false]]);
});

test("issues: wynik gh issue comment z linkiem liczy się; numer bez -R bierze repo z folderu (zgadnięte)", () => {
  const got = extractIssues(jsonl(
    toolUse("c", 'cd /w/app && gh issue comment 4 --body "ok"'),
    toolResult("c", "https://github.com/acme/app/issues/4#issuecomment-1"),
  ), null, { "/w/app": R });
  assert.deepEqual(short(got), [[R, 4, false, false]]);
});

test("issues: stan przechodzi przez state()", () => {
  const one = createScanner();
  one.feed(toolUse("c", "gh issue create --title t"));
  const two = createScanner(JSON.parse(JSON.stringify(one.state())));
  two.feed(toolResult("c", "https://github.com/foo/bar/issues/2"));
  assert.deepEqual(short(two.issues(null)), [["foo/bar", 2, true, false]]);
});

test("issueStatus: stan, powód zamknięcia i status z GitHub Project", () => {
  const res = (issue) => ({ data: { repository: { issue } } });
  assert.deepEqual(issueStatus(res({ title: "A", state: "OPEN", stateReason: null, projectItems: { nodes: [{ project: { title: "Board" }, fieldValueByName: { name: "In progress" } }, { project: { title: "Other" }, fieldValueByName: null }] } })),
    { title: "A", state: "open", status: null, projects: [{ title: "Board", status: "In progress" }, { title: "Other", status: null }] });
  assert.equal(issueStatus(res({ title: "B", state: "CLOSED", stateReason: "COMPLETED", projectItems: { nodes: [] } })).state, "closed");
  assert.equal(issueStatus(res({ title: "C", state: "CLOSED", stateReason: "NOT_PLANNED", projectItems: { nodes: [] } })).state, "not_planned");
  assert.equal(issueStatus(res({ title: "D", state: "CLOSED", stateReason: "DUPLICATE" })).state, "not_planned");
  assert.equal(issueStatus({ data: { repository: { issue: null } }, errors: [{ type: "NOT_FOUND" }] }), null);
  assert.equal(issueStatus(null), null);
  assert.deepEqual(issueStatus(res({ title: "E", state: "OPEN", status: { name: "In review", category: { key: "started" } }, projectItems: { nodes: [] } })).status, { name: "In review", category: "started" });
  assert.equal(issueStatus(res({ title: "F", state: "OPEN", projectItems: { nodes: [] } })).status, null);
  assert.match(ISSUE_QUERY, /status\{name category\{key\}\}/);
  assert.match(ISSUE_QUERY, /projectItems/);
  assert.match(ISSUE_QUERY, /fieldValueByName\(name: ?\\?"Status\\?"\)/);
});
