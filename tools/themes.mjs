// Writes themes/*.json from the official palettes: `node tools/themes.mjs`.
// Colors used as text are moved toward black (light themes) or white (dark ones) until they read.
import { writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (c) => "#" + c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
const lum = (h) => {
  const [r, g, b] = rgb(h).map((v) => v / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [lo, hi] = [lum(a), lum(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
};
/** `color`, moved just far enough to reach `min` contrast on every one of `grounds`. */
export function readable(color, grounds, min) {
  const to = lum(grounds[0]) > 0.4 ? 0 : 255;
  for (let k = 0; k <= 1; k += 0.02) {
    const c = hex(rgb(color).map((v) => v + (to - v) * k));
    if (grounds.every((g) => contrast(c, g) >= min)) return c;
  }
  return hex([to, to, to]);
}

// chrome, background, raised, hover, selected, border, input | foreground, muted, dim | accent, working, blocked, done | ansi 0..15
const P = {
  // The light half of the atom-one-dark that Herdr ships.
  "atom-one-light": ["#eaeaeb #fafafa #f2f2f2 #e5e5e6 #dfdfe1 #dbdbdc #c6c6c8", "#383a42 #696c77 #a0a1a7", "#4078f2 #c18401 #e45649 #0184bc",
    "#e5e5e6 #e45649 #50a14f #c18401 #4078f2 #a626a4 #0184bc #696c77 #a0a1a7 #e45649 #50a14f #c18401 #4078f2 #a626a4 #0184bc #383a42"],
  "catppuccin-latte": ["#e6e9ef #eff1f5 #e6e9ef #dce0e8 #d3d7e1 #ccd0da #bcc0cc", "#4c4f69 #6c6f85 #8c8fa1", "#8839ef #df8e1d #d20f39 #1e66f5",
    "#bcc0cc #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #5c5f77 #acb0be #d20f39 #40a02b #df8e1d #1e66f5 #ea76cb #179299 #6c6f85"],
  "catppuccin-mocha": ["#181825 #1e1e2e #262637 #2a2a3c #313244 #313244 #45475a", "#cdd6f4 #a6adc8 #7f849c", "#cba6f7 #f9e2af #f38ba8 #89b4fa",
    "#45475a #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #bac2de #585b70 #f38ba8 #a6e3a1 #f9e2af #89b4fa #f5c2e7 #94e2d5 #a6adc8"],
  "rose-pine-dawn": ["#f2e9e1 #faf4ed #fffaf3 #ebe2da #e4dbd4 #dfdad9 #cecacd", "#575279 #797593 #9893a5", "#b4637a #ea9d34 #b4637a #56949f",
    "#f2e9e1 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #575279 #9893a5 #b4637a #286983 #ea9d34 #56949f #907aa9 #d7827e #575279"],
  "rose-pine-moon": ["#1f1d30 #232136 #2a273f #2f2b47 #393552 #393552 #44415a", "#e0def4 #908caa #6e6a86", "#ea9a97 #f6c177 #eb6f92 #9ccfd8",
    "#393552 #eb6f92 #3e8fb0 #f6c177 #9ccfd8 #c4a7e7 #ea9a97 #e0def4 #6e6a86 #eb6f92 #3e8fb0 #f6c177 #9ccfd8 #c4a7e7 #ea9a97 #e0def4"],
  "everforest-light": ["#efebd4 #fdf6e3 #f4f0d9 #ebe7d1 #e6e2cc #e0dcc7 #bdc3af", "#5c6a72 #829181 #939f91", "#8da101 #dfa000 #f85552 #3a94c5",
    "#e6e2cc #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #5c6a72 #939f91 #f85552 #8da101 #dfa000 #3a94c5 #df69ba #35a77c #5c6a72"],
  "everforest-dark": ["#1e2326 #272e33 #2e383c #2e383c #374145 #374145 #495156", "#d3c6aa #9da9a0 #859289", "#a7c080 #dbbc7f #e67e80 #7fbbb3",
    "#414b50 #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #d3c6aa #7a8478 #e67e80 #a7c080 #dbbc7f #7fbbb3 #d699b6 #83c092 #d3c6aa"],
  "gruvbox-light": ["#f2e5bc #fbf1c7 #f2e5bc #ebdbb2 #e6d5ab #d5c4a1 #bdae93", "#3c3836 #665c54 #7c6f64", "#af3a03 #b57614 #9d0006 #076678",
    "#ebdbb2 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #7c6f64 #928374 #9d0006 #79740e #b57614 #076678 #8f3f71 #427b58 #3c3836"],
  "gruvbox-dark": ["#1d2021 #282828 #32302f #32302f #3c3836 #3c3836 #504945", "#ebdbb2 #a89984 #928374", "#fe8019 #fabd2f #fb4934 #83a598",
    "#3c3836 #cc241d #98971a #d79921 #458588 #b16286 #689d6a #a89984 #928374 #fb4934 #b8bb26 #fabd2f #83a598 #d3869b #8ec07c #ebdbb2"],
  "tokyo-night-day": ["#d0d5e3 #e1e2e7 #d9dce6 #c8cee0 #c1c9df #b9bfd4 #a8aecb", "#3760bf #6172b0 #848cb5", "#2e7de9 #8c6c3e #f52a65 #007197",
    "#b4b5b9 #f52a65 #587539 #8c6c3e #2e7de9 #9854f1 #007197 #6172b0 #a1a6c5 #f52a65 #587539 #8c6c3e #2e7de9 #9854f1 #007197 #3760bf"],
  "tokyo-night-storm": ["#1f2335 #24283b #292e42 #292e42 #2f354f #3b4261 #414868", "#c0caf5 #a9b1d6 #737aa2", "#7aa2f7 #e0af68 #f7768e #7dcfff",
    "#414868 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #a9b1d6 #565f89 #f7768e #9ece6a #e0af68 #7aa2f7 #bb9af7 #7dcfff #c0caf5"],
};

export function build([grounds, text, tints, ansi]) {
  const [chrome, background, raised, hover, selected, border, input] = grounds.split(" ");
  const on = [background, chrome, selected];
  const [fg, muted, dim] = text.split(" ").map((c, i) => readable(c, on, [6, 4.5, 3][i]));
  const [accent, working, blocked, done] = tints.split(" ").map((c) => readable(c, on, 3.5));
  const paper = contrast(background, accent) >= contrast(fg, accent) ? background : fg;
  return {
    background, foreground: fg, selection: input, cursor: fg,
    // 0 is a ground color and 8 is faint on purpose; the rest is text.
    ansi: ansi.split(" ").map((c, i) => (i === 0 ? c : readable(c, [background], i === 8 ? 3 : 4))),
    colors: { background, foreground: fg, canvas: chrome, chrome, surface: background, popover: background, raised, hover, selected, border, input,
      muted, dim, accent, accent_foreground: paper, solid: fg, solid_foreground: background, selection: input,
      working, blocked, done, idle: dim, unknown: dim },
  };
}

export const THEMES = Object.fromEntries(Object.entries(P).map(([name, p]) => [name, build(p)]));

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dir = fileURLToPath(new URL("../themes/", import.meta.url));
  mkdirSync(dir, { recursive: true });
  for (const [name, t] of Object.entries(THEMES)) writeFileSync(`${dir}${name}.json`, JSON.stringify(t, null, 2) + "\n");
  console.log(Object.keys(THEMES).join(" "));
}
