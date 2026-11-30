# Simulator panel (kitty-simulator) — design

Approach and this document approved by the user 2026-11-30.

## Why
The user builds a Flutter app (`~/repos/work/mobile-app`, worktrees under `.worktrees/`)
on the iOS Simulator. In VS Code they had device management, app logs (Debug Console) and
hot reload / restart. In Herdr the app is usually started by an agent (`fvm flutter run --flavor stg
-d <udid> --pid-file …` in the agent's own terminal), so none of that is at hand. Without hot reload
and restart the panel is pointless (the user said so).

## Goals
- A new right-panel screen "Simulator", next to Files / Changes / Session.
- Simulators: list (iOS runtime, name, booted or not), Boot / Shutdown, Open Simulator.app.
- Flutter sessions: every running `flutter run` on this Mac (the user's or any agent's), each with
  Hot reload and Hot restart buttons.
- Run: when no session runs, start `flutter run` in a new Herdr terminal tab.
- Logs: the app's `flutter: …` lines from the booted simulator, live-ish, with filter and Clear.

## Non-goals
- Android emulators. Breakpoints / debugger. Reload on save.
- Owning the `flutter run` process (approach 2, rejected: it collides with agents running theirs).

## Anti-goals
- Never kill or restart an agent's `flutter run` behind its back except by the user's button.
- The panel must not slow the app: no work while the screen is hidden.

## Approaches (picked: 1)
1. **Piggy-back on any running `flutter run` (picked).** flutter_tools hooks SIGUSR1 (hot reload) and
   SIGUSR2 (hot restart) in every resident `flutter run`, with or without `--pid-file`
   (`resident_runner.dart` `registerSignalHandlers`, Flutter 3.47.9). The panel finds the processes
   with `ps` and signals them. Logs come from the simulator's unified log, not the process output.
   Works with agents' sessions; no second owner.
2. Panel owns its own `flutter run`: logs exactly like Debug Console (build errors included), but it
   collides with agents that start theirs on the same simulator.
3. `flutter attach`: debugger-level access, but a second connection that starts slowly and drops.

## Design
- **Mod:** `kitty-simulator` (place: panel body child `simulator`, like `kitty-session`), button
  "Simulator" in the kitty-tabs top bar next to "Session" (same `panelButton` pattern), entry in
  `layouts/kitty.json` `panel-body` children. English UI.
- **Simulators:** `xcrun simctl list devices available --json`; group by runtime; booted first.
  Boot: `xcrun simctl boot <udid>` then `open -a Simulator`. Shutdown: `xcrun simctl shutdown <udid>`.
  Refresh every 5 s while shown.
- **Sessions:** `ps -axo pid,command` → the flutter_tools `run` processes (the `dartvm … flutter_tools.snapshot run …`
  line, not the `fvm` wrapper). From its argv: device (`-d`), flavor (`--flavor`); its working
  folder via `lsof -a -p <pid> -d cwd -Fn` (shown as the worktree / folder name). Hot reload:
  `kill -USR1 <pid>`; Hot restart: `kill -USR2 <pid>`. A short toast-like note in the panel after each
  ("Reloaded" / "Restarting…"); no result is read back.
- **Run:** button when no session targets the chosen device. Opens a new tab via
  `tab.new {folder, argv}` with `fvm flutter run --flavor <flavor> -d <udid> --pid-file <tmp>`.
  Folder: the nearest folder holding `pubspec.yaml` at or above the focused terminal's folder; if none,
  Run is disabled with a hint. Flavor: a small text field, default `stg`, remembered (localStorage).
- **Logs:** while the screen is shown and a simulator is booted, every 2 s run
  `xcrun simctl spawn <udid> log show --start "<last ts>" --style compact
  --predicate 'eventMessage BEGINSWITH "flutter:"'`; append new lines (strip the `flutter: ` prefix,
  keep the timestamp's time part). Keep the last 2,000 lines. Filter box (case-insensitive substring),
  Clear, auto-scroll to the end unless the user scrolled up. Verified live: the app ("MyApp STG")
  logs with category `Flutter` and `flutter:` messages.
- **Selected simulator (builder's call):** clicking a simulator row selects it; default is the first
  booted one, remembered. Logs, Run and the session highlight follow the selected one; with two
  booted, the user switches by clicking. One `log show` loop, for the selected simulator only.
- **Sessions without a simulator UDID (builder's call):** every `flutter run` is listed with
  Reload / Restart (the signals work whatever the device). A session matches a simulator when its
  `-d` is that UDID or that simulator's name; others (no `-d`, `all`, a phone, macOS) are listed
  under "Other devices". Run is offered when no session matches the selected simulator; if an
  unmatched session exists, Run shows a one-line warning that it may already target this device.
- **Where logs start (builder's call):** the first poll after the screen opens (or after switching
  simulator) reads the last 2 minutes; then from the last line's timestamp. The buffer is kept while
  hidden, but a poll never reaches back more than 2 minutes, so coming back is always one quick read.
- **Several apps on one simulator (builder's call):** each log line keeps its process name (e.g.
  "MyApp STG"). When more than one appears, a row of process chips filters by app; default all.
- **Pure logic** (Node-tested): parse simctl JSON, parse `ps` lines into sessions, parse log lines,
  pubspec lookup order, log buffer (append/cap/filter).

## Left to the builder
Exact layout and spacing (follow kitty-session's cards), polling details, icons, how the Run tab is
named, error messages when `xcrun`/`fvm` is missing.
