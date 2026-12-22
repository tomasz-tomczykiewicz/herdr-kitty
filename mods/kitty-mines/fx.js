// The numbers behind the panel's look and animations: colors, waves, sparks, confetti. No UI here.

const parse = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// `a` moved toward `b` by `k` (0 to 1). Both "#rrggbb"; an alpha is dropped.
export function mix(a, b, k) {
  const x = parse(a), y = parse(b);
  return "#" + x.map((v, i) => Math.round(v + (y[i] - v) * k).toString(16).padStart(2, "0")).join("");
}

// The board's colors from the theme: tiles tinted with its accent, in two shades like a chessboard.
export function palette(t) {
  const ground = t.background, light = parse(ground)[0] + parse(ground)[1] + parse(ground)[2] > 384;
  const tiles = (color) => [0.42, 0.5].map((k) => {
    const face = mix(ground, color, light ? k : k - 0.08);
    return { face, edge: mix(face, "#000000", light ? 0.16 : 0.32), hover: mix(face, light ? "#ffffff" : color, 0.28), held: mix(ground, color, 0.24) };
  });
  return {
    tray: mix(ground, t.accent, 0.07),
    line: mix(ground, t.accent, 0.2),
    tiles: tiles(t.accent),
    won: tiles(t.ansi2),
    mine: mix(ground, t.blocked, 0.22),
  };
}

// When each cell's turn comes, in ms: a ring spreading from `origin`.
export function wave({ cols }, cells, origin, step, cap) {
  const ox = origin % cols, oy = Math.floor(origin / cols), out = new Map();
  for (const i of cells) out.set(i, Math.min(cap, Math.round(Math.hypot((i % cols) - ox, Math.floor(i / cols) - oy) * step)));
  return out;
}

// Pieces thrown out of an explosion: where each ends, relative to the center.
export function sparks(count, reach, random = Math.random) {
  return Array.from({ length: count }, (_, k) => {
    const angle = ((k + random() * 0.8) / count) * Math.PI * 2, far = reach * (0.45 + random() * 0.55);
    return { x: Math.cos(angle) * far, y: Math.sin(angle) * far, size: 3 + Math.round(random() * 4), color: k % 3, ms: 420 + Math.round(random() * 380) };
  });
}

// Paper falling over the panel.
export function confetti(count, width, height, random = Math.random) {
  return Array.from({ length: count }, (_, k) => {
    const x = random() * width;
    return { x, to: x + (random() - 0.5) * 120, y: height + 20, w: 4 + Math.round(random() * 4), h: 6 + Math.round(random() * 6),
      color: k % 6, delay: Math.round(random() * 700), ms: 1300 + Math.round(random() * 1300) };
  });
}
