import { purgeDeletedTransactions } from "./permanent-delete.ts";
import { emptyLedger, type FinanceLedger } from "./model.ts";
const equal = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);
/** Financial conflicts stop synchronization; silently choosing a device can change money. */
export function mergeLedgers(
  base: FinanceLedger | undefined,
  local: FinanceLedger | undefined,
  remote: FinanceLedger | undefined,
): FinanceLedger | undefined {
  const deleted=[...new Set([...(base?.deletedTransactionIds??[]),...(local?.deletedTransactionIds??[]),...(remote?.deletedTransactionIds??[])])];
  if(deleted.length){base=base&&purgeDeletedTransactions(base,deleted);local=local&&purgeDeletedTransactions(local,deleted);remote=remote&&purgeDeletedTransactions(remote,deleted);}
  if (equal(local, remote)) return local;
  if (equal(base, local)) return remote;
  if (equal(base, remote)) return local;
  if (!local) return remote;
  if (!remote) return local;
  const out = emptyLedger();
  if(deleted.length)out.deletedTransactionIds=deleted;
  for (const key of [
    "accounts",
    "categories",
    "budgets",
    "transactions",
    "occurrences",
    "checkpoints",
    "history",
    "requests",
  ] as const) {
    const b = new Map((base?.[key] ?? []).map((r) => [r.id, r]));
    const l = new Map(local[key].map((r) => [r.id, r]));
    const r = new Map(remote[key].map((r) => [r.id, r]));
    const result = [];
    for (const id of new Set([...l.keys(), ...r.keys()])) {
      const before = b.get(id),
        left = l.get(id),
        right = r.get(id);
      if (equal(left, right)) {
        if (left) result.push(left);
      } else if (equal(before, left)) {
        if (right) result.push(right);
      } else if (equal(before, right)) {
        if (left) result.push(left);
      } else
        throw Error(
          `Finance sync conflict in ${key}: ${id}. Keep both device backups and review this item before syncing.`,
        );
    }
    // Each collection is merged only with rows of that same collection.
    Object.assign(out, { [key]: result });
  }
  return out;
}
