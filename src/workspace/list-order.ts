import type { ItemKind, ListItem } from "./model.ts";
export function orderedList(
  items: ListItem[],
  kind: ItemKind,
  month?: string,
): ListItem[] {
  const filtered = items.filter(
    (i) => i.kind === kind && (!month || i.month === month),
  );
  const maxRank = Math.max(0, ...filtered.map((item) => item.priority ?? 0));
  return filtered
    .map((item, index) => ({ item, index }))
    .sort(
      (a, b) =>
        (a.item.priority ?? maxRank + a.index + 1) -
          (b.item.priority ?? maxRank + b.index + 1) || a.index - b.index,
    )
    .map(({ item }) => item);
}
export function moveListItem(
  items: ListItem[],
  kind: ItemKind,
  id: string,
  neighborId: string | undefined,
  month?: string,
): ListItem[] {
  const ordered = orderedList(items, kind, month);
  const from = ordered.findIndex((i) => i.id === id),
    to = ordered.findIndex((i) => i.id === neighborId);
  if (from < 0 || to < 0) return items;
  [ordered[from], ordered[to]] = [ordered[to], ordered[from]];
  const ranked = ordered.map((item, index) => ({
    ...item,
    priority: index + 1,
  }));
  let cursor = 0;
  // Physical order also persists priority through legacy Sheet table readers.
  return items.map((item) =>
    item.kind === kind && (!month || item.month === month)
      ? ranked[cursor++]
      : item,
  );
}

export type ListSort =
  | "manual"
  | "name-asc"
  | "name-desc"
  | "due-asc"
  | "due-desc";

function compareName(a: ListItem, b: ListItem): number {
  return a.text.localeCompare(b.text, undefined, {
    sensitivity: "base",
    numeric: true,
  });
}

export function filterAndSortListItems(
  items: ListItem[],
  search: string,
  sort: ListSort,
): ListItem[] {
  const tokens = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const filtered = tokens.length
    ? items.filter((item) => {
        const haystack =
          `${item.text} ${item.due ?? ""} ${item.created ?? ""}`.toLowerCase();
        return tokens.every((tok) => haystack.includes(tok));
      })
    : items;

  if (sort === "manual") return filtered;

  return [...filtered].sort((a, b) => {
    if (sort === "name-asc") return compareName(a, b);
    if (sort === "name-desc") return compareName(b, a);
    const aDue = (a.due || "").trim();
    const bDue = (b.due || "").trim();
    if (!aDue && !bDue) return compareName(a, b);
    if (!aDue) return 1;
    if (!bDue) return -1;
    const cmp = sort === "due-asc" ? aDue.localeCompare(bDue) : bDue.localeCompare(aDue);
    return cmp || compareName(a, b);
  });
}

