# Kitty Session Panel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Panel „Sesja” obok Files/Changes: info o sesji Claude Code zaznaczonego agenta + PR-y wspomniane w rozmowie ze statusem, klik → przeglądarka.

**Architecture:** Status line zapisuje per-terminal JSON do `~/.cache/kitty-herdr/sessions/<t>.json`; mod `kitty-session` czyta go, parsuje transkrypt (czysty `prs.js`), pyta `gh` o statusy. Klon `tabs` → `kitty-tabs` dodaje przycisk; layout `kitty` dostaje blok `session` w `panel-body`.

**Tech Stack:** bash (statusline), Herdr mods (gpui-kit JS), `gh` CLI, Node `node:test`.

**Spec:** `~/herdr/docs/2026-11-24-kitty-session-panel-design.md`

## Global Constraints
- `$H` = `~/.config/herdr-app`. Shipped mody/layouty nietknięte; edytujemy klony.
- Wyjście status line'a w terminalu bez zmian; zapis pliku nie może go spowolnić ani wywalić (błędy → ignoruj). Backup skryptu przed edycją.
- Panel: plik sesji co 5 s, statusy PR cache 60 s.
- PR-y tylko z tekstu wiadomości user/assistant + URL z wyników `gh pr create`.

## Review Focus
1. Brak pliku sesji / agent nie-Claude → komunikat, brak crasha.
2. Transkrypt duży (MB) → czytanie tylko gdy zmieniony (mtime/size), parser liniowy.
3. `#123` w zwykłym tekście niebędący PR (np. lista „#1 krok”) → wymagamy kontekstu „PR” albo URL, nie gołe `#n`.
4. Sesja zdalna (`vps/t7`) → brak pliku lokalnie → komunikat.
5. `gh` niezalogowany/offline → wiersz PR bez statusu, bez crasha.

---

### Task 1: Zapis danych sesji ze status line'a
**Files:** Modify `~/.claude/statusline-command.sh` (przed końcowym `printf`); backup `~/.claude/statusline-command.sh.bak-kitty`.
- [ ] Dopisz blok: gdy `$HC_TERMINAL_ID`, zapisz `{"input": <stdin JSON>, "ctx_pct": …, "usage_pct": …, "reset": "…", "at": <epoch>}` przez tmp+mv, `2>/dev/null`.
- [ ] Verify: `echo '<przykładowy json>' | HC_TERMINAL_ID=tTEST bash statusline-command.sh` → to samo wyjście co bez zmiennej; plik `tTEST.json` poprawny JSON (`python3 -m json.tool`).

### Task 2: Parser PR-ów (`prs.js`)
**Files:** Create `$H/mods/kitty-session/prs.js`; Test `tests/prs.test.mjs`.
**Produces:** `extractPRs(jsonlText: string, defaultRepo: string|null) → Array<{repo:string, number:number, url:string}>` (unikalne, ostatnio wspomniane pierwsze).
- [ ] Testy: URL w wiadomości usera; `PR #12` i `PR 12` z defaultRepo; gołe `#12` ignorowane; URL w zwykłym tool_result ignorowany; URL w tool_result po `gh pr create` brany; kolejność ostatnio-wspomniane-pierwsze; dedup; linie nie-JSON pomijane; brak defaultRepo → numery bez URL pomijane.
- [ ] RED → implement → GREEN.

### Task 3: Mod `kitty-session`
**Files:** Create `$H/mods/kitty-session/{main.js,mod.json}`.
**Consumes:** `extractPRs`; `shared("kitty.agents")` (cat, label).
- [ ] Fokus: `focused()` → terminal agenta; fallback ostatni. Plik sesji przez `fs/promises` readFile co 5 s; transkrypt tylko przy zmianie rozmiaru.
- [ ] defaultRepo: `gh repo view --json nameWithOwner` w `cwd` sesji (cache per cwd).
- [ ] Status: `gh pr view <url> --json title,state,isDraft,reviewDecision,statusCheckRollup,url` cache 60 s.
- [ ] UI: nagłówek (kotek + nazwa), Model/Ctx/Usage+pasek/reset/koszt, lista PR, klik → `exec("open",[url])`.
- [ ] `herdr-app check` → passed.

### Task 4: Przycisk i layout
**Files:** klon `tabs` → `kitty-tabs` (dodaj `panelButton("session","Sesja",…)`), `$H/layouts/kitty.json` (blok `session` w `panel-body`; `tabs` → `kitty-tabs`); `workspace.panels` z `session`.
- [ ] `herdr-app check` obu; `herdr-app status` bez błędów.

### Task 5: Weryfikacja na żywo
- [ ] Otwórz panel (`layout.select` + `layout.show`), `herdr-app shot`: dane tej sesji widoczne; panel dla sesji „Review trzech PR-ów” pokazuje PR-y ze statusami.
