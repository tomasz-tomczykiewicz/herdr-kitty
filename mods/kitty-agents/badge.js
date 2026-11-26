// Dock icon badge: how many agents want something from you — waiting for you (blocked),
// finished and not looked at yet (done), or marked unread. Each agent once. Pure: tested with Node.
import { isUnread } from "./unread.js";

// list: agents() ({address, status}); unread: shared("kitty.unread"). → "3" | null (no badge).
export function badgeText(list, unread) {
  const n = list.filter((a) => a.status === "blocked" || a.status === "done" || isUnread(unread, a.address)).length;
  return n > 0 ? String(n) : null;
}
