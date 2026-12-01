// Whose numbers the bar shows. Pure: tested with Node.
// The focused agent; with focus on a plain terminal, the last agent focused (while it lives);
// none yet (or it closed): null, and the bar shows the account's limits only.
// list: agents() ({address}); last: the previous pick.
export function pickTarget({ focusedAgent, focusedTerminal, list, last }) {
  const isAgent = (t) => Boolean(t) && list.some((a) => a.address === t);
  if (isAgent(focusedAgent)) return focusedAgent;
  if (isAgent(focusedTerminal)) return focusedTerminal;
  return isAgent(last) ? last : null;
}
