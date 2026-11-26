# Kitty agents — design (mała zmiana)

## Po co
Na liście Agents w sidebarze Herdr.app każdy agent ma być pixel-artowym kotkiem
innej rasy, żeby agentów dało się odróżnić na pierwszy rzut oka. Gdy agent pracuje, jego kotek podskakuje.

## Zakres
- Tylko blok `agents` w sidebarze (`layouts/main.json`). Bez zmian: zakładki, toasty, panele, zwinięty sidebar (tam są numery).
- Non-goal: animacja klatkowa (timer przerysowuje całe okno, co kosztuje baterię).
- Anti-goal: zepsuty sidebar po aktualizacji Herdr. Shipped mod `agents` zostaje nietknięty.

## Podejścia
1. `programs.json`: jeden kot na typ programu. Odrzucone, bo trzy sesje Claude miałyby tego samego kota.
2. **Klon moda `agents` → `kitty-agents` (wybrane)**: kot na każdą sesję, tylko w sidebarze.
3. Edycja shipped moda: odrzucona, bo aktualizacja Herdr by ją nadpisała.

## Jak
- `mod.clone` agents → `kitty-agents`, a w `layouts/main.json` blok `agents` wskazuje na klon.
- 16 ras jako SVG 16×16 (`shape-rendering="crispEdges"`, pełne kolory, `image()`) w `mods/kitty-agents/cats/`:
  perski, syjamski, maine coon, brytyjski niebieski, rudy dachowiec, czarny, sfinks, szylkretowy,
  ragdoll, bengalski, szkocki zwisłouchy, rosyjski niebieski, abisyński, norweski leśny, devon rex, krówka.
- Przypisanie: nowy agent (po `address`) dostaje pierwszą wolną rasę. Mapa `address → rasa` jest zapisana w `localStorage`.
  Gdy rasy aktywnych agentów się wyczerpią, kolejny dostaje rasę z akcesorium (kokardka/czapka, osobne SVG).
  Wpisy agentów, których już nie ma, są zwalniane.
- Kot zastępuje logo programu w wierszu agenta (16 px) i w podwierszach (14 px). Status (spinner, „Needs you”, kropki) bez zmian.
- `status === "working"` → `.loop("top", { from: 0, to: -2, period: 600 })` na kontenerze kota (natywnie).

## Weryfikacja
`herdr-app check ~/.config/herdr-app/mods/kitty-agents`, potem `herdr-app status` (brak błędów) i `herdr-app shot` ze zrzutem do obejrzenia.

## Do decyzji wykonawcy
Dokładny rysunek pikseli każdej rasy, okres podskoku (zaczynam od 600 ms).
