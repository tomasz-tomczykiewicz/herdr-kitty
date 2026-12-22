// The rules of Minesweeper, without any UI. A game is a plain object (saved as JSON): cells are
// numbered row by row, and `mine`, `open`, `flag` hold 0 or 1 for each. Functions return a new game,
// or the same one when nothing changed.

// The classic three. Hard is 30 × 16 turned upright, to fit a narrow panel.
export const LEVELS = [
  { id: "easy", name: "Easy", cols: 9, rows: 9, mines: 10 },
  { id: "medium", name: "Medium", cols: 16, rows: 16, mines: 40 },
  { id: "hard", name: "Hard", cols: 16, rows: 30, mines: 99 },
];
const MIN_CELL = 18, MAX_CELL = 34, MAX_STEP = 2000;

export function newGame(id) {
  const { cols, rows, mines } = LEVELS.find((l) => l.id === id) ?? LEVELS[0];
  const none = () => new Array(cols * rows).fill(0);
  return { level: id, cols, rows, mines, status: "new", elapsed: 0, hit: null, mine: none(), open: none(), flag: none() };
}

export function neighbours({ cols, rows }, i) {
  const x = i % cols, y = Math.floor(i / cols), out = [];
  for (let ny = Math.max(0, y - 1); ny <= Math.min(rows - 1, y + 1); ny++) {
    for (let nx = Math.max(0, x - 1); nx <= Math.min(cols - 1, x + 1); nx++) {
      if (nx !== x || ny !== y) out.push(ny * cols + nx);
    }
  }
  return out;
}

// How many mines touch each cell. Counted once per laid-out board: Herdr stops a script that
// computes for too long (about 50 ms), and a big area can open in one press.
const counted = new WeakMap();
export function numbers(g) {
  let out = counted.get(g.mine);
  if (!out) {
    out = g.mine.map(() => 0);
    g.mine.forEach((m, i) => { if (m) for (const c of neighbours(g, i)) out[c]++; });
    counted.set(g.mine, out);
  }
  return out;
}

export const minesLeft = (g) => g.mines - g.flag.reduce((a, b) => a + b, 0);

export const over = (g) => g.status === "won" || g.status === "lost";

// Mines go down at the first press: never on that cell or around it, so it always opens an area.
function lay(g, first, random) {
  const keep = new Set([first, ...neighbours(g, first)]);
  const free = g.mine.map((_, i) => i).filter((i) => !keep.has(i));
  const mine = g.mine.map(() => 0);
  for (let n = 0; n < g.mines; n++) {
    const k = n + Math.floor(random() * (free.length - n));
    [free[n], free[k]] = [free[k], free[n]];
    mine[free[n]] = 1;
  }
  return mine;
}

// Opens the cells, and everything around those that touch no mine.
function reveal(g, cells) {
  const hit = cells.find((i) => g.mine[i]);
  const open = [...g.open];
  if (hit !== undefined) { open[hit] = 1; return { ...g, open, status: "lost", hit }; }
  const todo = [...cells], count = numbers(g);
  while (todo.length) {
    const i = todo.pop();
    if (open[i] || g.flag[i]) continue;
    open[i] = 1;
    if (count[i] === 0) for (const c of neighbours(g, i)) if (!open[c]) todo.push(c);
  }
  const won = open.every((o, i) => o || g.mine[i]);
  return won ? { ...g, open, status: "won", flag: [...g.mine] } : { ...g, open, status: "playing" };
}

// A press: opens a closed cell; on an open number with as many flags around it, opens the rest.
export function press(g, i, random = Math.random) {
  if (over(g) || g.flag[i]) return g;
  if (g.status === "new") return reveal({ ...g, mine: lay(g, i, random) }, [i]);
  if (!g.open[i]) return reveal(g, [i]);
  const around = neighbours(g, i), closed = around.filter((c) => !g.open[c] && !g.flag[c]);
  if (!closed.length || numbers(g)[i] !== around.filter((c) => g.flag[c]).length) return g;
  return reveal(g, closed);
}

export function toggleFlag(g, i) {
  if (over(g) || g.open[i]) return g;
  const flag = [...g.flag];
  flag[i] = flag[i] ? 0 : 1;
  return { ...g, flag };
}

// A game saved as JSON, or null when it isn't a whole game of that level.
export function restore(text, id) {
  let g;
  try { g = JSON.parse(text); } catch { return null; }
  const l = LEVELS.find((x) => x.id === id);
  if (!g || !l || g.level !== id || g.cols !== l.cols || g.rows !== l.rows || g.mines !== l.mines) return null;
  if (!["new", "playing", "won", "lost"].includes(g.status) || !Number.isFinite(g.elapsed)) return null;
  const size = l.cols * l.rows;
  if (![g.mine, g.open, g.flag].every((a) => Array.isArray(a) && a.length === size && a.every((v) => v === 0 || v === 1))) return null;
  if (g.mine.reduce((a, b) => a + b, 0) !== (g.status === "new" ? 0 : l.mines)) return null;
  return g;
}

// The time played, one tick later. `last` is null when the clock stood still; a long gap (the Mac
// slept) counts as one short step.
export const advance = (elapsed, last, now) => (last == null ? elapsed : elapsed + Math.min(MAX_STEP, Math.max(0, now - last)));

export function clock(ms) {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

// The side of a cell: fills the space, but not too small to hit (then the board scrolls down).
export function cellSize({ cols, rows }, width, height) {
  if (!(width > 0 && height > 0)) return 24;
  const wide = Math.floor(width / cols), high = Math.floor(height / rows);
  return Math.min(wide, MAX_CELL, Math.max(MIN_CELL, high));
}

export function cellAt({ cols, rows }, side, p) {
  if (!p) return null;
  const x = Math.floor(p.x / side), y = Math.floor(p.y / side);
  return x >= 0 && y >= 0 && x < cols && y < rows ? y * cols + x : null;
}
