# Panel „Sesja” — design

## Po co
Mieć po prawej stronie info o sesji Claude Code zaznaczonego agenta (dziś widoczne tylko w status line na dole terminala) oraz listę PR-ów, o których była mowa w tej sesji, z ich statusem. Kliknięcie w PR otwiera go w przeglądarce.

## Zakres
- Nowy, trzeci panel obok Files i Changes, przełączany przyciskiem „Sesja” w pasku zakładek i zapamiętywany per space jak tamte.
- Pokazuje sesję agenta, który ma fokus (kotek z kitty-agents, nazwa zadania). Bez fokusu na agencie: ostatni zaznaczony agent; bez danych: „Brak danych sesji — status line jeszcze nie zapisał”.
- Non-goal: inne agenty niż Claude Code (brak status line).
- Anti-goal: zmiana tego, co status line wypisuje w terminalu.

## Podejścia
- A. Stała kolumna po prawej. Prostsza, ale niespójna z Files/Changes.
- **B. Panel w stosie `panel-body` obok Files/Changes (wybrane przez użytkownika).**

## Jak
1. **Dane sesji.** `~/.claude/statusline-command.sh` dostaje na końcu zapis pliku: gdy jest `HC_TERMINAL_ID`, do `~/.cache/kitty-herdr/sessions/<HC_TERMINAL_ID>.json` trafia surowy JSON ze stdin plus policzone przez skrypt wartości (ctx %, usage %, reset). Zapis atomowy (tmp + mv), błędy ignorowane. Wyjście skryptu bez zmian.
2. **Panel** (`mods/kitty-session`) pokazuje model, Ctx %, Usage % z paskiem i godziną resetu, koszt i czas sesji, jeśli są w JSON. Plik czytany co 5 s.
3. **PR-y z rozmowy.** Panel czyta `transcript_path` (JSONL) i bierze tylko tekst wiadomości użytkownika i odpowiedzi Claude'a, bez wyników narzędzi. Wyjątek: PR-y utworzone w sesji (URL w wyniku `gh pr create`). Rozpoznaje:
   - linki `github.com/<owner>/<repo>/pull/<n>`,
   - `#<n>` i „PR <n>” / „PR #<n>”, dopasowane do repo z `cwd` sesji (`gh repo view`).
   Kolejność: ostatnio wspomniane na górze. Parser czysty, z testami w Node.
4. **Status PR** z `gh pr view <url> --json title,state,isDraft,reviewDecision,statusCheckRollup,url`, cache 60 s per PR. Wiersz: ikona stanu (otwarty/draft/merged/zamknięty), `#n tytuł`, CI (✅/❌/⏳) i review (👀 / ✔ approved / ✋ changes). Klik → `open <url>`.
5. **Pasek zakładek.** Klon `tabs` → `kitty-tabs` z dodatkowym przyciskiem „Sesja”. Layout `kitty`: blok `session` w `panel-body`, `tabs` → `kitty-tabs`, `workspace.panels` obejmuje `session`.

## Weryfikacja
Testy parsera PR; `herdr-app check` dla obu modów; zrzut panelu na tej sesji (powinien pokazać PR-y z sesji „Review trzech PR-ów MCP”).

## Do decyzji wykonawcy
Ikony, dokładny układ, interwały odświeżania (5 s plik, 60 s PR).
