# Kitty Subagents Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use `- [ ]`.

**Goal:** Subagenci Claude Code jako dzieci agenta w liście Agents (działający + skończeni ≤10 min), klik → panel Sesja z detalami.
**Spec:** `~/herdr/docs/2026-11-24-kitty-subagents-design.md`
**Tech:** Herdr mods (gpui-kit JS), sh + stat (BSD), Node `node:test`.

## Global Constraints
- Odczyt subagentów: jeden `exec("sh", ...)` na agenta Claude co 5 s; nic dużego w wątku UI.
- Skończony znika po 600 s od mtime meta; działający bez aktywności >1800 s ukryty.
- Shipped mody nietknięte (edytujemy `kitty-agents`, `kitty-session`).

## Review Focus
1. Brak katalogu `subagents` / brak pliku sesji → brak wierszy, brak błędu.
2. meta.json zepsuty/niepełny → pominięty.
3. Agent nie-Claude lub zdalny → nie odpytywany.
4. Wiele subagentów (np. 12) → wszystkie widoczne, kolejność: działające, potem ostatnio aktywne.
5. Subagent kliknięty, potem znika → sekcja w panelu nadal pokazuje dane z chwili kliknięcia albo informację „zakończony”.

### Task 1: `subagents.js` (czyste)
**Files:** Create `$H/mods/kitty-agents/subagents.js`; Test `tests/subagents.test.mjs`.
**Produces:** `LIST_SCRIPT: string` (sh: dla `$1`=katalog wypisuje `id\tmetaMtime\tjsonlMtime\tstartISO\tmetaJSON` na linię), `parseSubagents(stdout, nowSec) → [{id, description, type, model, running, started, activity, finishedAt}]`, `lastText(jsonlTail) → string|null`.
- [ ] Testy → RED → impl → GREEN; test skryptu na tymczasowym katalogu.

### Task 2: Wiersze w `kitty-agents`
- [ ] Odczyt co 5 s (plik sesji → katalog → LIST_SCRIPT), stan `this.claudeSubs[address]`, notify tylko przy zmianie.
- [ ] Wiersze pod rodzicem (styl `subRow`), klik → `setShared("kitty.subagent", {...})`, `agent.focus`, panel Sesja.
- [ ] `herdr-app check`.

### Task 3: Sekcja „Subagent” w `kitty-session`
- [ ] Gdy `shared("kitty.subagent").parent === target`: sekcja z opisem, typem, modelem, czasem, ostatnią wiadomością (`tail -c 64000` + `lastText`), „×” czyści.
- [ ] `herdr-app check`.

### Task 4: Na żywo
- [ ] Uruchomić subagenta w tej sesji, zrzut listy (🔄), klik/zrzut panelu, po końcu ✅.
