import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const { pick, focusCommand } = await import(`${homedir()}/.config/herdr-app/mods/kitty-toast/pick.js`);

const agents = {
  t3: { label: "Customizacja herdr", space: "herdr", where: "webapp", tab: "1", pane: "p1", status: "done", cat: "mainecoon" },
  t5: { label: "Review trzech PR", space: "repos", where: "api", tab: "1", pane: "p2", status: "blocked", cat: "british" },
  t7: { label: "Onboarding flow", space: "acme", tab: "1", pane: "p3", status: "idle", cat: "persian" },
  t8: { label: "Release notes", space: "acme", tab: "1", pane: "p4", status: "idle", cat: "siamese" },
};

test("po action.args.terminal", () => {
  const r = pick({ title: "Claude Code finished", body: "herdr / 1", action: { name: "pane.focus", args: { terminal: "t3" } } }, agents);
  assert.deepEqual(r, { title: "Customizacja herdr", subtitle: "webapp · ✅ done", cat: "mainecoon", address: "t3" });
});

test("po action.args.pane", () => {
  const r = pick({ title: "x", body: "", action: { name: "pane.focus", args: { pane: "p2" } } }, agents);
  assert.equal(r.title, "Review trzech PR");
});

test("czeka na Ciebie: status blocked albo tytuł o potrzebie", () => {
  assert.equal(pick({ title: "Claude Code needs you", body: "repos / 1" }, agents).subtitle, "api · 🙋 waiting");
  assert.equal(pick({ title: "Claude Code needs you", body: "", action: { args: { terminal: "t7" } } }, agents).subtitle, "🙋 waiting");
});

test("fallback po body space / tab", () => {
  assert.equal(pick({ title: "Claude Code finished", body: "herdr / 1" }, agents).title, "Customizacja herdr");
});

test("niejednoznaczne body bez akcji → null (zwykły toast)", () => {
  assert.equal(pick({ title: "Claude Code finished", body: "acme / 1" }, agents), null);
});

test("nie-agentowe powiadomienie → null", () => {
  assert.equal(pick({ title: "vps needs a login", body: "vps needs login; run hc machine login vps", level: "error" }, agents), null);
  assert.equal(pick({}, {}), null);
  assert.equal(pick({ title: "a", body: "herdr / 1" }, null), null);
});

test("brak nazwy zadania → nazwa z tytułu powiadomienia", () => {
  const r = pick({ title: "Codex finished", body: "x / 2", action: { args: { terminal: "t9" } } }, { t9: { label: null, space: "x", tab: "2", status: "done", cat: null } });
  assert.deepEqual(r, { title: "Codex", subtitle: "✅ done", cat: null, address: "t9" });
});

test("adres przy dopasowaniu po pane i po body", () => {
  assert.equal(pick({ title: "x", action: { args: { pane: "p2" } } }, agents).address, "t5");
  assert.equal(pick({ title: "Claude Code finished", body: "herdr / 1" }, agents).address, "t3");
});

test("focusCommand: akcja Herdr, inaczej agent.focus, inaczej nic", () => {
  const H = "/bin/herdr-app";
  assert.equal(focusCommand(H, { name: "pane.focus", args: { terminal: "t3" } }, null), `'/bin/herdr-app' do pane.focus '{"terminal":"t3"}'`);
  assert.equal(focusCommand(H, null, "t5"), `'/bin/herdr-app' do agent.focus '{"terminal":"t5"}'`);
  assert.equal(focusCommand(H, null, null), null);
  assert.equal(focusCommand(H, { name: "x; rm -rf ~", args: {} }, null), null, "tylko nazwy komend");
  assert.equal(focusCommand(H, null, "it's"), `'/bin/herdr-app' do agent.focus '{"terminal":"it'\\''s"}'`);
});

test("pngFor: SVG kota → absolutny PNG", async () => {
  const { pngFor } = await import(`${homedir()}/.config/herdr-app/mods/kitty-toast/pick.js`);
  assert.equal(pngFor("/h/.config/herdr-app", "mods/kitty-agents/cats/ginger-hat.svg"), "/h/.config/herdr-app/mods/kitty-agents/cats/png/ginger-hat.png");
  assert.equal(pngFor("/h", null), null);
  assert.equal(pngFor("/h", "icons/claude.svg"), null);
});
