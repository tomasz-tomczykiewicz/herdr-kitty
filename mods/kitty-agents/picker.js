// The tag dialog's pickers: a grid of colors and one of emoji. Pure: tested with Node.
import { COLORS } from "./flags.js";

// HSL (h 0..360, s and l 0..100) → "#rrggbb".
export function hslHex(h, s, l) {
  s /= 100; l /= 100;
  const k = (n) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1))));
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

// Rows of colors: the palette and greys first, then 12 hues from light to dark.
const HUES = [0, 20, 40, 55, 90, 140, 170, 195, 215, 250, 280, 320];
const GREYS = ["#ffffff", "#d0d3d6", "#5f6368", "#202124"];
export const SWATCH_ROWS = [
  [...COLORS.map((c) => c.id), ...GREYS],
  ...[[90, 85], [80, 72], [70, 60], [65, 45], [60, 32]].map(([s, l]) => HUES.map((h) => hslHex(h, s, l))),
];

// Emoji worth a tag, 12 a row; "" is "none".
export const EMOJI = [
  "", "🔥", "🐛", "🚀", "✅", "⏳", "🚧", "⚠️", "❗", "❓", "💡", "⭐",
  "📌", "📝", "📋", "📊", "📈", "💰", "💳", "🛒", "🎁", "🎄", "🎉", "🏆",
  "🧪", "🔍", "🔒", "🔑", "🛠️", "⚙️", "🧹", "🗑️", "📦", "🔗", "🌐", "☁️",
  "📱", "💻", "🖥️", "🎨", "✏️", "🧩", "🤖", "🧠", "👀", "💬", "📣", "📧",
  "👤", "👥", "🤝", "❤️", "😴", "☕", "🐢", "⚡", "🌙", "☀️", "🌱", "🍀",
  "🔴", "🟠", "🟡", "🟢", "🔵", "🟣", "⚫", "⚪", "🟤", "🏠", "🧾", "🎯",
];
