// Reopen closed Claude Code agents (Cmd+Shift+T), like closed browser tabs. Pure: tested with Node.
// A record: { session_id, cwd, space, name, at }. The stack keeps the newest last.

export const MAX_CLOSED = 20;

// Local agents that were listed before and aren't now. null `before` is the first look after a
// start (nothing closed yet); remote ones (vps/t7) drop out while reconnecting, so they're skipped.
export function gone(before, now) {
  if (!Array.isArray(before)) return [];
  const live = new Set(now);
  return before.filter((a) => !live.has(a) && !a.includes("/"));
}

export function pushClosed(stack, record) {
  const list = Array.isArray(stack) ? stack : [];
  if (!record?.session_id) return list;
  const next = list.filter((r) => r?.session_id !== record.session_id);
  next.push(record);
  return next.slice(-MAX_CLOSED);
}

// → { record | null, stack }: the latest closed session that isn't open again.
export function takeReopen(stack, liveSessionIds) {
  const list = (Array.isArray(stack) ? stack : []).filter((r) => r?.session_id && !liveSessionIds.has(r.session_id));
  const record = list.pop() ?? null;
  return { record, stack: list };
}
