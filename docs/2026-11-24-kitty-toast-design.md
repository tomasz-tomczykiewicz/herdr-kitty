# Kitty toast — design (mała zmiana, zatwierdzone 2026-11-24)

## Po co
Powiadomienia „Claude Code finished / herdr / 1” nie mówią, o które zadanie chodzi.

## Co
- Linia 1 (pogrubiona): nazwa zadania, ta sama co w sidebarze Agents.
- Linia 2: `<space> · skończył` albo `<space> · czeka na Ciebie`.
- Ikona: kotek agenta (fallback: kropka jak dziś).
- Kliknięcie: akcja Herdr jak dziś (idzie do agenta).
- Powiadomienia, które nie dotyczą agenta, wyglądają bez zmian (kopia shipped toast).

## Jak
- `kitty-agents` publikuje `setShared("kitty.agents", {address: {label, space, tab, status, cat}})`, tylko gdy coś się zmieni.
- Nowy mod `kitty-toast` (klon `toast`). Root layoutu `kitty` ma `"toast": "kitty-toast"`.
- Agent jest rozpoznawany z `action.args.terminal`/`pane`, a w drugiej kolejności z body `"<space> / <tab>"`. Logika jest w `pick.js` (czysta, testy w Node).

## Odrzucone
Ostatnie linijki odpowiedzi agenta (użytkownik chce tylko space + zadanie).
