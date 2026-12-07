// Whose numbers the bar shows. Pure: tested with Node.
// The focused agent (its pane first: Herdr's focused agent stays on the last one it knows,
// which a silent Claude session isn't, see kitty-agents/silent.js); with focus on a plain
// terminal, the last agent focused (while it lives);
// none yet (or it closed): null, and the bar shows the account's limits only.
// list: agents() ({address}); last: the previous pick.
export function pickTarget({ focusedAgent, focusedTerminal, list, last }) {
  const isAgent = (t) => Boolean(t) && list.some((a) => a.address === t);
  if (isAgent(focusedTerminal)) return focusedTerminal;
  if (isAgent(focusedAgent)) return focusedAgent;
  return isAgent(last) ? last : null;
}
