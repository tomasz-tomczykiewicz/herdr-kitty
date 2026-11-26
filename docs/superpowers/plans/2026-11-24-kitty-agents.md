# Kitty Agents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Lista Agents w sidebarze Herdr.app pokazuje każdego agenta jako pixel-artowego kotka (16 ras plus akcesoria). Kotek podskakuje, gdy agent pracuje.

**Architecture:** Klon shipped moda `agents` jako `kitty-agents` i klon layoutu `main` jako `kitty`, którego blok `agents` wskazuje na klon moda. Czysta logika przypisania ras trafia do `cats.js` (bez importów, testowalna w Node). `main.js` podmienia `icon(program)` na `cat(address)`.

**Tech Stack:** Herdr.app 0.1.17 mods (gpui-kit JS), SVG, Node 22 `node:test` dla czystej logiki.

**Spec:** `~/herdr/docs/2026-11-24-kitty-agents-design.md`

## Global Constraints

- Home: `~/.config/herdr-app` (dalej `$H`). Shipped `mods/agents` i `layouts/main.json` są tylko do odczytu, nie edytujemy ich.
- Rasy (kolejność = priorytet przydziału): persian, siamese, mainecoon, british, ginger, black, sphynx, tortie, ragdoll, bengal, scottishfold, russianblue, abyssinian, norwegian, devonrex, tuxedo.
- Akcesoria po wyczerpaniu ras: bow, hat.
- SVG: `viewBox="0 0 16 16"`, `shape-rendering="crispEdges"`, tylko `<rect>`, pełne kolory, rysowane przez `image()`.
- Podskok: `.loop("top", { from: 0, to: -2, period: 600 })` tylko gdy `status === "working"`.
- Bez `setTimeout` i timerów do animacji.

## Review Focus

1. Agent zamknięty, a potem nowy: rasa zwolniona przez zamkniętego agenta wraca do puli, a żywi agenci zachowują swoje rasy.
2. Restart aplikacji: ten sam `address` dostaje tę samą rasę (dane z `localStorage`, JSON może być uszkodzony, wtedy pusta mapa).
3. Więcej niż 16 agentów: 17. agent dostaje rasę z akcesorium, a nie duplikat bez różnicy.
4. Agent zdalny (`vps/t7`): address z `/` działa jako klucz.
5. Zwinięty sidebar: bez zmian (numery), brak błędów.

---

### Task 1: Logika przypisania ras (`cats.js`)

**Files:**
- Create: `$H/mods/kitty-agents/cats.js` (najpierw w Task 2 powstaje folder, więc kolejność: Task 2 krok 1, potem ten task)
- Test: `~/herdr/tests/cats.test.mjs`

**Interfaces:**
- Produces: `export const BREEDS: string[]`, `export const ACCESSORIES: string[]`,
  `export function assign(map: Record<string,string>, live: string[]): Record<string,string>`
  (zwraca NOWĄ mapę `address → "breed"` lub `"breed+acc"`: usuwa martwe adresy, zachowuje żywe, nowym daje pierwszy wolny wariant w kolejności: wszystkie rasy, potem rasa+bow dla każdej rasy, potem rasa+hat, potem cyklicznie od nowa),
  `export function catPath(variant: string): string` → `"mods/kitty-agents/cats/<breed>.svg"` lub `"mods/kitty-agents/cats/<breed>-<acc>.svg"`.

- [ ] Test: `assign({}, ["t1","t2"])` → `{t1:"persian", t2:"siamese"}`; zachowanie żywych: `assign({t1:"persian",t2:"siamese"}, ["t2","t3"])` → `{t2:"siamese", t3:"persian"}`; 17 adresów → ostatni `"persian+bow"`; 49 adresów → ostatni `"persian"` (cykl); `catPath("ginger+hat")` === `"mods/kitty-agents/cats/ginger-hat.svg"`; adres `"vps/t7"` działa.
- [ ] Run `node --test tests/cats.test.mjs` → FAIL (brak modułu)
- [ ] Implement `cats.js`
- [ ] Run → PASS

### Task 2: Klony moda i layoutu, podpięcie kota w wierszach

**Files:**
- Create (klon): `$H/mods/kitty-agents/` przez `herdr-app do mod.clone '{"name":"agents","as":"kitty-agents"}'`
- Create (klon): `$H/layouts/kitty.json` przez `herdr-app do layout.clone '{"name":"main","as":"kitty"}'` (przełącza na klon)
- Modify: `$H/layouts/kitty.json`: blok `id: "agents"`, `content.mod: "kitty-agents"`
- Modify: `$H/mods/kitty-agents/main.js`: `row()` (~l.304) i `subRow()` (~l.188)

**Interfaces:**
- Consumes: `assign`, `catPath` z Task 1.
- `main.js`: w `init` wczytaj `this.cats` z `localStorage.getItem("cats")` (try/catch → `{}`). W `render` licz `next = assign(this.cats, [...agents, ...dzieci].map(a=>a.address))`. Jeśli różne od poprzedniej, zapisz `localStorage.setItem("cats", JSON.stringify(next))` (bez `cx.notify`, bo to wynik renderu). Funkcja `cat(address, size, working)` → `div().flex_none().relative().child(image(catPath(v)).w(size).h(size))`, a przy `working` dochodzi `.loop("top", {from:0,to:-2,period:600})`.
- W `row()`: `pic = cat(a.address, 16, a.status === "working")`; w `subRow()`: `cat(k.address, 14, st === "working")`.

- [ ] Klony + edycja layoutu; `cat $H/layout.error` nie istnieje / pusty
- [ ] Edycja `main.js`
- [ ] Run `herdr-app check $H/mods/kitty-agents` → OK

### Task 3: 16 ras + 32 warianty z akcesoriami (SVG)

**Files:**
- Create: `~/herdr/tools/gen-cats.mjs` (generator: siatka 16×16 znaków → `<rect>`; paleta per rasa; akcesoria jako nakładka)
- Create: `$H/mods/kitty-agents/cats/*.svg` (16 + 16×2 = 48 plików)

- [ ] Generator: wspólna sylwetka kota (głowa z uszami, siedzący, 16×16), per rasa: paleta (futro, cień, oczy, nos) i maska wzoru (pręgi dla ginger/bengal, punkty dla siamese/ragdoll, łaty dla tortie/tuxedo, zwisłe uszy dla scottishfold, łysy różowy dla sphynx, długie futro dla persian/mainecoon/norwegian, duże uszy dla devonrex)
- [ ] Run `node tools/gen-cats.mjs` → 48 plików; `ls cats | wc -l` = 48
- [ ] Podgląd: siatka wszystkich kotów do PNG (`qlmanage`/`sips` z HTML albo zrzut moda), obejrzany

### Task 4: Weryfikacja w aplikacji

- [ ] `herdr-app check $H/mods/kitty-agents` → OK; `herdr-app status` bez błędów moda/layoutu
- [ ] `herdr-app shot` → widać kotki w sidebarze; kot pracującego agenta podskakuje (drugi shot w innej fazie albo obserwacja)
