import { useState } from "react";
import { ArrowUp, ArrowDown, Pencil, Plus } from "lucide-react";
import {
  localDate,
  uid,
  wishlistExpired,
  type ItemKind,
  type ListItem,
  type Workspace,
} from "./model";
import { Dialog } from "./Dialog";
import { orderedList, moveListItem } from "./list-order";
import {
  Card,
  Circle,
  Delete,
  Empty,
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
  type Update,
} from "./ui";
export function ListPanel({
  kind,
  title,
  subtitle,
  data,
  update,
  today,
  month,
}: {
  kind: ItemKind;
  title: string;
  subtitle: string;
  data: Workspace;
  update: Update;
  today: string;
  month?: string;
}) {
  const [text, setText] = useState("");
  const [due, setDue] = useState("");
  const [filter, setFilter] = useState<"active" | "done" | "archived">(
    "active",
  );
  const all = orderedList(data.items, kind, month);
  const [editing, setEditing] = useState<ListItem | null>(null);
  const [editError, setEditError] = useState("");
  const activeCount = all.filter(
    (i) => !wishlistExpired(i, today) && !i.done,
  ).length;
  const doneCount = all.filter(
    (i) => !wishlistExpired(i, today) && i.done,
  ).length;
  const archivedCount = all.filter((i) => wishlistExpired(i, today)).length;
  const items = all.filter((i) =>
    filter === "archived"
      ? wishlistExpired(i, today)
      : !wishlistExpired(i, today) && i.done === (filter === "done"),
  );
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    update((s) => ({
      ...s,
      items: [
        ...s.items,
        {
          id: uid(),
          kind,
          text: text.trim(),
          done: false,
          priority:
            Math.max(
              0,
              ...orderedList(s.items, kind, month).map(
                (i, index) => i.priority ?? index + 1,
              ),
            ) + 1,
          created: localDate(),
          due,
          ...(month ? { month } : {}),
        },
      ],
    }));
    setText("");
    setDue("");
    if (filter !== "active") setFilter("active");
  };
  const emptyActiveCopy: Record<ItemKind, string> = {
    personal: "No open errands or appointments.",
    wishlist: "Nothing parked on your 30-day wishlist yet.",
    grocery: "Your grocery list is clear for the next run.",
    watch: "No books, shows, or films queued yet.",
    work: "No work tasks listed right now.",
    goal: "No goals added for this month yet.",
  };
  const showDue = ["work", "personal"].includes(kind);
  const countMap = {
    active: activeCount,
    done: doneCount,
    archived: archivedCount,
  };
  return (
    <Card
      compact
      title={title}
      subtitle={subtitle}
      action={
        <span className="rounded-full bg-[#F3EDE3] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#5C5248]">
          {doneCount}/{all.length} done
        </span>
      }
    >
      <form onSubmit={add} className="mb-3 space-y-2">
        <div className="flex items-center gap-2">
          <input
            aria-label={`New ${title.toLowerCase()} item`}
            value={text}
            maxLength={500}
            onChange={(e) => setText(e.target.value)}
            placeholder="Add an item…"
            className={`${inputClass} min-w-0 flex-1`}
          />
          <button
            type="submit"
            className={`${primaryClass} shrink-0 px-3.5`}
            disabled={!text.trim()}
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        </div>
        {showDue && (
          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-[#6E6358]">Due</span>
            <input
              aria-label="Due date"
              type="date"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              className="min-h-9 rounded-xl border border-[#DFD5C6] bg-[#FAF7F2] px-2.5 py-1.5 text-xs font-medium text-[#24201D] outline-none focus:border-[#D95D39] focus:bg-white focus:ring-2 focus:ring-[#FBECE7]"
            />
          </div>
        )}
      </form>
      <div className="mb-3 flex gap-1 border-b border-[#EFE8DC]">
        {(
          (kind === "wishlist"
            ? ["active", "done", "archived"]
            : ["active", "done"]) as ("active" | "done" | "archived")[]
        ).map((f) => {
          const isSelected = filter === f;
          return (
            <button
              type="button"
              key={f}
              aria-pressed={isSelected}
              onClick={() => setFilter(f)}
              className={`relative min-h-10 px-3 py-2 text-xs font-semibold capitalize transition-colors ${
                isSelected
                  ? "text-[#D95D39]"
                  : "text-[#6E6358] hover:text-[#24201D]"
              }`}
            >
              {f}{" "}
              <span className="ml-0.5 tabular-nums opacity-75">
                ({countMap[f]})
              </span>
              {isSelected && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-[#D95D39]"
                />
              )}
            </button>
          );
        })}
      </div>
      {items.length ? (
        <ul className="divide-y divide-[#EFE8DC]">
          {items.map((item, index) => (
            <li
              key={item.id}
              className="flex flex-wrap items-center gap-x-1.5 gap-y-1 py-2"
            >
              <Circle
                checked={item.done}
                label={`Mark ${item.text} ${item.done ? "incomplete" : "complete"}`}
                onClick={() =>
                  update((s) => ({
                    ...s,
                    items: s.items.map((i) =>
                      i.id === item.id ? { ...i, done: !i.done } : i,
                    ),
                  }))
                }
              />
              <div className="min-w-0 flex-1 basis-[45%]">
                <p
                  className={`break-words text-sm ${item.done ? "text-[#9D9083] line-through" : "text-[#24201D]"}`}
                >
                  {item.text}
                </p>
                <span className="text-[10px] font-semibold text-[#8C8073]">
                  Priority {index + 1}
                </span>
                {item.due && (
                  <p
                    className={`mt-0.5 text-xs tabular-nums ${item.due < today && !item.done ? "font-medium text-[#C04C2B]" : "text-[#6E6358]"}`}
                  >
                    Due {item.due}
                  </p>
                )}
                {kind === "wishlist" && (
                  <p className="mt-0.5 text-xs text-[#6E6358]">
                    Saved {item.created}
                    {filter === "archived"
                      ? " · 30-day review"
                      : " · archives after 30 days"}
                  </p>
                )}
              </div>
              <div className="ml-auto flex shrink-0 items-center">
                <button
                  type="button"
                  aria-label={`Edit ${item.text}`}
                  title="Edit item"
                  className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6E6358] hover:bg-[#F3EDE3]"
                  onClick={() => {
                    setEditing({ ...item });
                    setEditError("");
                  }}
                >
                  <Pencil className="h-4 w-4" />
                </button>
                {([-1, 1] as const).map((direction) => (
                  <button
                    key={direction}
                    type="button"
                    aria-label={`Move ${item.text} ${direction < 0 ? "up" : "down"}`}
                    title={direction < 0 ? "Higher priority" : "Lower priority"}
                    disabled={
                      direction < 0 ? index === 0 : index === items.length - 1
                    }
                    className="flex min-h-10 min-w-10 items-center justify-center rounded-xl text-[#6E6358] hover:bg-[#F3EDE3] disabled:opacity-25"
                    onClick={() =>
                      update((s) => ({
                        ...s,
                        items: moveListItem(
                          s.items,
                          kind,
                          item.id,
                          items[index + direction]?.id,
                          month,
                        ),
                      }))
                    }
                  >
                    {direction < 0 ? (
                      <ArrowUp className="h-4 w-4" />
                    ) : (
                      <ArrowDown className="h-4 w-4" />
                    )}
                  </button>
                ))}
                <Delete
                  label={`Delete ${item.text}`}
                  onClick={() =>
                    update((s) => ({
                      ...s,
                      items: s.items.filter((i) => i.id !== item.id),
                    }))
                  }
                />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty
          compact
          asset={
            kind === "wishlist"
              ? "finance"
              : kind === "grocery"
                ? "meals"
                : kind === "watch"
                  ? "vocabulary"
                  : "empty-desk"
          }
        >
          {filter === "done"
            ? "Completed items will appear here."
            : filter === "archived"
              ? "Wishlist items move here after 30 days. Nothing is permanently removed."
              : emptyActiveCopy[kind]}
        </Empty>
      )}
      {editing && (
        <Dialog title="Edit list item" onClose={() => setEditing(null)}>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!editing.text.trim()) {
                setEditError("Enter an item description.");
                return;
              }
              if (!data.items.some((i) => i.id === editing.id)) {
                setEditError(
                  "This item was removed on another device. Close this editor and refresh.",
                );
                return;
              }
              update((s) => ({
                ...s,
                items: s.items.map((i) =>
                  i.id === editing.id
                    ? {
                        ...i,
                        text: editing.text.trim(),
                        due: editing.due,
                        created: editing.created,
                      }
                    : i,
                ),
              }));
              setEditing(null);
            }}
          >
            <Field label="Item">
              <input
                aria-label="Edit item text"
                className={inputClass}
                required
                maxLength={500}
                value={editing.text}
                onChange={(e) =>
                  setEditing({ ...editing, text: e.target.value })
                }
              />
            </Field>
            {showDue && (
              <Field label="Due date">
                <input
                  aria-label="Edit due date"
                  type="date"
                  className={inputClass}
                  value={editing.due}
                  onChange={(e) =>
                    setEditing({ ...editing, due: e.target.value })
                  }
                />
              </Field>
            )}
            {kind === "wishlist" && (
              <Field label="Saved date">
                <input
                  aria-label="Edit saved date"
                  type="date"
                  required
                  max={today}
                  className={inputClass}
                  value={editing.created}
                  onChange={(e) =>
                    setEditing({ ...editing, created: e.target.value })
                  }
                />
              </Field>
            )}
            {editError && (
              <p role="alert" className="text-sm text-red-700">
                {editError}
              </p>
            )}
            <div className="flex gap-2">
              <button type="submit" className={primaryClass}>
                Save changes
              </button>
              <button
                type="button"
                className={secondaryClass}
                onClick={() => setEditing(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </Card>
  );
}
