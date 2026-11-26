# Subagenci Claude Code w liście Agents — design

## Po co
Subagenci Claude Code (narzędzie Agent) działają w procesie sesji, więc Herdr ich nie widzi. Użytkownik chce ich widzieć w liście Agents jako dzieci agenta-rodzica.

## Zakres (wybrane: opcja 2)
- Pod agentem Claude Code: subagenci działający oraz skończeni nie dawniej niż 10 min temu. Starsi znikają sami.
- Wiersz: `└` + 🔄 (spinner) dla działającego, ✅ dla skończonego, opis zadania (`description`), czas.
- Klik: fokus na agenta-rodzica, otwiera panel Sesja i pokazuje w nim sekcję „Subagent”: opis, typ, model, czas działania, ostatnia wiadomość subagenta.
- Bez zmian: prawdziwe pod-agenty Herdr (osobne terminale przez `hc`) zostają jak są.
- Non-goal: sterowanie subagentem (stop, wiadomość).

## Dane
- Transkrypt sesji z pliku status line (`~/.cache/kitty-herdr/sessions/<t>.json` → `transcript_path`).
- Subagenci: `<transcript bez .jsonl>/subagents/agent-<id>.meta.json` (`description`, `agentType`, `model`, `finished`) oraz `agent-<id>.jsonl` (aktywność).
- Jeden `exec` co 5 s na agenta Claude (poza wątkiem UI) wypisuje dla każdego subagenta: id, mtime meta, mtime jsonl i treść meta. Czysta funkcja `subagents(lines, now)` → lista do pokazania (testy w Node).
- „Skończony od” = mtime meta, gdy `finished: true`. Działający bez aktywności (mtime jsonl) od ponad 30 min jest uznany za zawieszony i ukryty.
- Ostatnia wiadomość (tylko po kliknięciu): `tail -c 64000` z jsonl subagenta, z ostatniej linii assistant z tekstem.

## Jak
- `kitty-agents`: odczyt w `cx.timer` (5 s), wiersze pod rodzicem w stylu istniejących `subRow`. Klik ustawia `setShared("kitty.subagent", {parent, id})`, a potem `agent.focus` i otwiera panel Sesja.
- `kitty-session`: jeśli `kitty.subagent.parent` to pokazywany agent, sekcja „Subagent” na górze, z „×” do zamknięcia.

## Weryfikacja
Testy funkcji `subagents()`. `herdr-app check` obu modów. Na żywo: uruchomić subagenta w tej sesji i zrobić zrzut listy oraz panelu.
