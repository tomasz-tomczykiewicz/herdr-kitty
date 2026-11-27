import { test } from "node:test";
import assert from "node:assert/strict";
import { homedir } from "node:os";

const G = await import(`${homedir()}/.config/herdr-app/mods/kitty-tabs/groups.js`);
const S = "sp1";
const tab = (id, o = {}) => ({ id, active: false, status: "idle", ...o });

test("COLORS: 8 kolorów Chrome", () => {
  assert.equal(G.COLORS.length, 8);
  assert.deepEqual(G.COLORS.map((c) => c.id), ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan"]);
});

test("addToNewGroup: nowa grupa z pierwszym wolnym kolorem, tab przypisany", () => {
  let r = G.addToNewGroup({}, S, "a", 100);
  assert.equal(r.groupId, "g100");
  assert.deepEqual(r.state[S], { groups: [{ id: "g100", name: "", color: "grey", collapsed: false }], tabs: { a: "g100" } });
  r = G.addToNewGroup(r.state, S, "b", 200);
  assert.equal(r.state[S].groups[1].color, "blue");
  // inny space ma własne kolory
  assert.equal(G.addToNewGroup(r.state, "sp2", "x", 300).state.sp2.groups[0].color, "grey");
  // tab z innej grupy się przenosi, a pusta grupa znika
  r = G.addToNewGroup(r.state, S, "b", 400);
  assert.deepEqual(r.state[S].groups.map((g) => g.id), ["g100", "g400"]);
});

test("addToGroup / removeFromGroup: pusta grupa znika", () => {
  let st = G.addToNewGroup({}, S, "a", 1).state;
  st = G.addToGroup(st, S, "b", "g1");
  assert.deepEqual(st[S].tabs, { a: "g1", b: "g1" });
  st = G.removeFromGroup(st, S, "a");
  assert.deepEqual(st[S].tabs, { b: "g1" });
  st = G.removeFromGroup(st, S, "b");
  assert.deepEqual(st[S], { groups: [], tabs: {} });
  assert.equal(G.addToGroup(st, S, "c", "brak"), st, "nieznana grupa: bez zmian");
});

test("renameGroup, recolorGroup, toggleCollapsed, ungroup", () => {
  let st = G.addToGroup(G.addToNewGroup({}, S, "a", 1).state, S, "b", "g1");
  st = G.renameGroup(st, S, "g1", "  Mobile  ");
  assert.equal(st[S].groups[0].name, "Mobile");
  st = G.recolorGroup(st, S, "g1", "red");
  assert.equal(st[S].groups[0].color, "red");
  assert.equal(G.recolorGroup(st, S, "g1", "nope"), st);
  st = G.toggleCollapsed(st, S, "g1");
  assert.equal(st[S].groups[0].collapsed, true);
  st = G.ungroup(st, S, "g1");
  assert.deepEqual(st[S], { groups: [], tabs: {} });
});

test("prune: zamknięty tab wypada, pusta grupa znika, inne space'y bez zmian", () => {
  let st = G.addToNewGroup({}, S, "a", 1).state;
  st = G.addToNewGroup(st, S, "b", 2).state;
  st = G.addToNewGroup(st, "sp2", "z", 3).state;
  const next = G.prune(st, S, ["b", "c"]);
  assert.deepEqual(next[S], { groups: [{ id: "g2", name: "", color: "blue", collapsed: false }], tabs: { b: "g2" } });
  assert.equal(next.sp2, st.sp2);
  assert.equal(G.prune(next, S, ["b", "c"]), next, "bez zmian: ten sam obiekt");
  assert.equal(G.prune(null, S, ["a"]), null);
});

test("groupStatus: blocked > done > working", () => {
  assert.equal(G.groupStatus([tab("a", { status: "working" }), tab("b", { status: "done" })]), "done");
  assert.equal(G.groupStatus([tab("a", { status: "working" }), tab("b", { status: "blocked" })]), "blocked");
  assert.equal(G.groupStatus([tab("a", { status: "working" })]), "working");
  assert.equal(G.groupStatus([tab("a")]), null);
});

test("layoutBar: etykieta przy pierwszym tabie grupy, członkowie razem, zwinięte ukryte poza aktywnym", () => {
  const sp = {
    groups: [{ id: "g1", name: "One", color: "blue", collapsed: false }, { id: "g2", name: "Two", color: "red", collapsed: true }],
    tabs: { a: "g1", c: "g1", d: "g2", e: "g2" },
  };
  const tabs = [tab("a"), tab("b"), tab("c"), tab("d", { active: true, status: "blocked" }), tab("e")];
  const out = G.layoutBar(tabs, sp).map((x) => (x.kind === "chip" ? `chip:${x.group.id}:${x.count}:${x.status}` : `${x.tab.id}${x.group ? ":" + x.group.id : ""}`));
  assert.deepEqual(out, ["chip:g1:2:null", "a:g1", "c:g1", "b", "chip:g2:2:blocked", "d:g2"]);
  assert.deepEqual(G.layoutBar(tabs, undefined).map((x) => x.tab.id), ["a", "b", "c", "d", "e"]);
});

test("moveIndex: pozycja 1-based tuż za ostatnim członkiem; null gdy grupa już jest razem", () => {
  const sp = (tabs) => ({ groups: [{ id: "g1", name: "", color: "grey", collapsed: false }], tabs });
  const tabs = ["a", "b", "c", "d"].map((id) => tab(id));
  // d dołącza do grupy z a: ma stanąć na pozycji 2
  assert.equal(G.moveIndex(tabs, sp({ a: "g1", d: "g1" }), "d"), 2);
  // a dołącza do grupy z c (a przed c): po zdjęciu a, c jest na 2 → a na 3
  assert.equal(G.moveIndex(tabs, sp({ a: "g1", c: "g1" }), "a"), 3);
  // już razem
  assert.equal(G.moveIndex(tabs, sp({ b: "g1", c: "g1" }), "c"), null);
  assert.equal(G.moveIndex(tabs, sp({ b: "g1", c: "g1" }), "b"), null);
  // sam w grupie
  assert.equal(G.moveIndex(tabs, sp({ b: "g1" }), "b"), null);
});

test("prune: pusta lista tabów (chwilowy brak danych) niczego nie kasuje", () => {
  const st = G.addToNewGroup({}, S, "a", 1).state;
  assert.equal(G.prune(st, S, []), st);
});

test("normalizeMove: pierwszy tab.move, po którym prawdziwa kolejność zgadza się z paskiem", () => {
  const sp = { groups: [{ id: "g1", name: "", color: "grey", collapsed: true }], tabs: { a: "g1", c: "g1" } };
  const tabs = ["a", "b", "c", "d"].map((id) => tab(id));
  // pasek: chip a c | b d → c musi stanąć na pozycji 2 (zwinięcie nie ma znaczenia)
  assert.deepEqual(G.normalizeMove(tabs, sp), { id: "c", index: 2 });
  // po ruchu kolejność już się zgadza
  const after = ["a", "c", "b", "d"].map((id) => tab(id));
  assert.equal(G.normalizeMove(after, sp), null);
  // bez grup: nic
  assert.equal(G.normalizeMove(tabs, undefined), null);
  // tab wyjęty z grupy, który został w środku: [a, b, c] z grupą {a, c}
  assert.deepEqual(G.normalizeMove(["a", "b", "c"].map((id) => tab(id)), { groups: [{ id: "g1", name: "", color: "grey", collapsed: false }], tabs: { a: "g1", c: "g1" } }), { id: "c", index: 2 });
});

test("groupMoves: cała grupa za cel (w prawo) albo przed cel (w lewo), ruchy po kolei", () => {
  const sp = { groups: [{ id: "g1", name: "", color: "grey", collapsed: false }, { id: "g2", name: "", color: "red", collapsed: false }], tabs: { G1: "g1", G2: "g1", x: "g2", y: "g2" } };
  const tabs = (ids) => ids.map((id) => tab(id));
  const apply = (ids, moves) => { const o = [...ids]; for (const m of moves) { o.splice(o.indexOf(m.id), 1); o.splice(m.index - 1, 0, m.id); } return o; };
  // w prawo na zwykły tab b → grupa za b
  let ids = ["G1", "G2", "a", "b"];
  assert.deepEqual(apply(ids, G.groupMoves(tabs(ids), sp, "g1", "b")), ["a", "b", "G1", "G2"]);
  // w lewo na a → grupa przed a
  ids = ["a", "b", "G1", "G2"];
  assert.deepEqual(apply(ids, G.groupMoves(tabs(ids), sp, "g1", "a")), ["G1", "G2", "a", "b"]);
  // cel w innej grupie: nie rozbija jej (w prawo → za całą g2, w lewo → przed całą g2)
  ids = ["G1", "G2", "x", "y", "c"];
  assert.deepEqual(apply(ids, G.groupMoves(tabs(ids), sp, "g1", "x")), ["x", "y", "G1", "G2", "c"]);
  ids = ["c", "x", "y", "G1", "G2"];
  assert.deepEqual(apply(ids, G.groupMoves(tabs(ids), sp, "g1", "y")), ["c", "G1", "G2", "x", "y"]);
  // cel we własnej grupie albo nieznany: nic
  assert.deepEqual(G.groupMoves(tabs(["G1", "G2", "a"]), sp, "g1", "G2"), []);
  assert.deepEqual(G.groupMoves(tabs(["G1", "G2", "a"]), sp, "g1", "zz"), []);
});

test("tabMove: tab na cel; obca grupa jako całość; wyjście z własnej grupy", () => {
  const sp = { groups: [{ id: "g1", name: "", color: "grey", collapsed: false }, { id: "g2", name: "", color: "red", collapsed: false }], tabs: { G1: "g1", G2: "g1", x: "g2", y: "g2" } };
  const tabs = (ids) => ids.map((id) => tab(id));
  // zwykły tab w prawo i w lewo (pozycja celu, jak dotąd)
  assert.deepEqual(G.tabMove(tabs(["a", "b", "c"]), sp, "a", "c"), { move: { id: "a", index: 3 }, leave: false });
  assert.deepEqual(G.tabMove(tabs(["a", "b", "c"]), sp, "c", "a"), { move: { id: "c", index: 1 }, leave: false });
  // na członka obcej grupy: obok całej grupy, nie w środek
  assert.deepEqual(G.tabMove(tabs(["a", "x", "y", "b"]), sp, "a", "x"), { move: { id: "a", index: 3 }, leave: false });
  assert.deepEqual(G.tabMove(tabs(["b", "x", "y", "a"]), sp, "a", "y"), { move: { id: "a", index: 2 }, leave: false });
  // w obrębie własnej grupy: zwykłe przesunięcie, zostaje w grupie
  assert.deepEqual(G.tabMove(tabs(["G1", "G2", "a"]), sp, "G1", "G2"), { move: { id: "G1", index: 2 }, leave: false });
  // członek wyciągnięty poza swoją grupę: opuszcza ją
  assert.deepEqual(G.tabMove(tabs(["G1", "G2", "a"]), sp, "G2", "a"), { move: { id: "G2", index: 3 }, leave: true });
  // na siebie / nieznany: null
  assert.equal(G.tabMove(tabs(["a", "b"]), sp, "a", "a"), null);
  assert.equal(G.tabMove(tabs(["a", "b"]), sp, "a", "zz"), null);
});

test("liveTarget: slot przeskakuje dopiero za połową sąsiada, w kierunku ruchu", () => {
  const keys = ["t:a", "g:g1", "t:G1", "t:G2", "t:b", "t:c"];
  // przeciągany tab b (indeks 4)
  assert.equal(G.liveTarget(keys, ["t:b"], "t:c", 0.6), "t:c");
  assert.equal(G.liveTarget(keys, ["t:b"], "t:c", 0.4), null);
  assert.equal(G.liveTarget(keys, ["t:b"], "t:G2", 0.4), "t:G2");
  assert.equal(G.liveTarget(keys, ["t:b"], "t:G2", 0.6), null);
  assert.equal(G.liveTarget(keys, ["t:b"], "t:b", 0.9), null);
  // przeciągana grupa g1 (chip + 2 taby): jednostka to indeksy 1..3
  const unit = ["g:g1", "t:G1", "t:G2"];
  assert.equal(G.liveTarget(keys, unit, "t:G1", 0.9), null);
  assert.equal(G.liveTarget(keys, unit, "t:b", 0.7), "t:b");
  assert.equal(G.liveTarget(keys, unit, "t:a", 0.3), "t:a");
  assert.equal(G.liveTarget(keys, unit, "t:a", 0.7), null);
  assert.equal(G.liveTarget(keys, unit, "t:zz", 0.7), null);
});
