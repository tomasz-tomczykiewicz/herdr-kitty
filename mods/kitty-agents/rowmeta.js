// What an agent row's second and third lines say (docs/superpowers/specs/
// 2026-12-07-three-line-rows-and-tags-design.md). Pure: tested with Node.

// The name to `hc attach` it by: the terminal's own, else that of `own`, the terminal it
// shows (an `hc attach` pane, or a silent Claude session's terminal). Null without one.
export function hcName(terms, address, own) {
  const list = Array.isArray(terms) ? terms : [];
  const nameOf = (a) => list.find((x) => x?.address === a)?.name || null;
  return nameOf(address) ?? (own && own !== address ? nameOf(own) : null);
}

// Line 2: folder · hc name · ⌘slot (the address without one) · time since the last change.
export function metaLine({ where, name, slot, address, ago }) {
  return [where, name, slot ? `⌘${slot}` : address, ago].filter(Boolean).join(" · ");
}

// Line 3: the first `max` tags; the rest as a count (+N).
export function visibleTags(tags, max = 3) {
  const list = Array.isArray(tags) ? tags : [];
  return { shown: list.slice(0, max), more: Math.max(0, list.length - max) };
}
