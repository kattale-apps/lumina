/** The list with one entry moved to a new place; the others keep their order. */
export function moveTo<T>(list: readonly T[], item: T, to: number): T[] {
  const from = list.indexOf(item);
  if (from < 0) return [...list];
  const next = list.filter((x) => x !== item);
  next.splice(Math.min(Math.max(to, 0), next.length), 0, item);
  return next;
}
