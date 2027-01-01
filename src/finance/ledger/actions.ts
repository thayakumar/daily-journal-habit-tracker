import { purgeDeletedTransactions } from "./permanent-delete.ts";
import { validCategoryAppearance } from "./category-style.ts";
import { ledgerActionSchema } from "./schema.ts";
import {
  type FinanceLedger,
  type LedgerAccount,
  type LedgerBudget,
  type LedgerCategory,
  type LedgerCheckpoint,
  type LedgerOccurrence,
  type LedgerTransaction,
  type TransactionDraft,
  isLiability,
  ledgerDate,
} from "./model.ts";
import { accountBalance } from "./calculations.ts";
export type LedgerAction =
  | {type:"delete_transaction";id:string;confirmation:"DELETE_TRANSACTION"}
  | { type: "save_account"; account: LedgerAccount }
  | { type: "save_category"; category: LedgerCategory }
  | { type: "save_budget"; budget: LedgerBudget }
  | { type: "save_occurrence"; occurrence: LedgerOccurrence }
  | { type: "save_checkpoint"; checkpoint: LedgerCheckpoint }
  | { type: "create_transaction"; draft: TransactionDraft }
  | { type: "edit_transaction"; id: string; draft: TransactionDraft }
  | {
      type: "reverse_transaction" | "restore_transaction";
      id: string;
      reason?: string;
    }
  | {
      type:
        | "delete_account"
        | "delete_budget"
        | "delete_category"
        | "delete_occurrence"
        | "delete_checkpoint";
      id: string;
    };

export function todayMYT() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
/** Upcoming entries are allowed for the next salary cycle; the cap only catches mistyped years. */
export function latestEntryDate(today: string) {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 62);
  return d.toISOString().slice(0, 10);
}
function minor(value: unknown, positive = false): asserts value is number {
  if (!Number.isSafeInteger(value) || (positive && Number(value) <= 0))
    throw Error("Use a valid integer-sen amount.");
}
function needed(value: unknown, field: string): asserts value is string {
  if (typeof value !== "string" || !value.trim() || value.length > 10000)
    throw Error(`${field} is required.`);
}
function stamp() {
  return new Date().toISOString();
}
function fingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(fingerprint).join(",")}]`;
  if (value && typeof value === "object")
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([k, v]) => JSON.stringify(k) + ":" + fingerprint(v))
      .join(",")}}`;
  return JSON.stringify(value);
}
function account(ledger: FinanceLedger, id: string) {
  const found = ledger.accounts.find((a) => a.id === id);
  if (!found) throw Error(`Account ${id} does not exist.`);
  return found;
}
function isEffective(ledger: FinanceLedger, id: string, date: string) {
  const found = account(ledger, id);
  if (found.closedOn && date > found.closedOn)
    throw Error(`Reopen ${found.name} before recording later events.`);
  return found;
}
function history(
  ledger: FinanceLedger,
  entity: FinanceLedger["history"][number]["entity"],
  entityId: string,
  action: string,
  before: unknown,
  after: unknown,
) {
  ledger.history.push({
    id: crypto.randomUUID(),
    entity,
    entityId,
    action,
    at: stamp(),
    before: structuredClone(before ?? null),
    after: structuredClone(after ?? null),
  });
}
function upsert<T extends { id: string }>(rows: T[], row: T) {
  const at = rows.findIndex((r) => r.id === row.id);
  if (at >= 0) rows[at] = structuredClone(row);
  else rows.push(structuredClone(row));
}

function transaction(
  ledger: FinanceLedger,
  draft: TransactionDraft,
  today: string,
): LedgerTransaction {
  needed(draft.id, "Transaction ID");
  needed(draft.requestId, "Submission ID");
  needed(draft.description, "Description");
  if (
    !ledgerDate(draft.date) ||
    (draft.status !== "draft" && draft.date > latestEntryDate(today))
  )
    throw Error("Choose a valid date, up to two months after today.");
  minor(draft.amountMinor, draft.kind !== "adjustment");
  const a = isEffective(ledger, draft.accountId, draft.date),
    amount = draft.amountMinor;
  const postings: LedgerTransaction["postings"] = [],
    allocations: LedgerTransaction["allocations"] = [];
  function post(id: string, delta: number) {
    minor(delta);
    const target = isEffective(ledger, id, draft.date);
    if (
      draft.balanceMode !== "already_in_opening" &&
      (draft.date < target.openingDate ||
        (draft.date === target.openingDate && target.openingCutoff === "end"))
    )
      throw Error(
        `This event is already before ${target.name}'s opening cutoff. Review the opening balance or mark the historical event already included.`,
      );
    postings.push({ accountId: id, deltaMinor: delta });
  }
  function cash(delta: number) {
    if (isLiability(a))
      throw Error(
        "Choose a bank, cash or wallet account for this transaction.",
      );
    post(a.id, delta);
  }
  function counterpart(kinds: string[]) {
    const other = account(ledger, draft.toAccountId ?? "");
    if (other.id === a.id || !kinds.includes(other.kind))
      throw Error("Choose a different account of the appropriate type.");
    return other;
  }
  function allocate(value: number, kind: "income" | "expense" = "expense") {
    const splits = draft.allocations?.length
      ? draft.allocations
      : [
          {
            categoryId: draft.categoryId ?? "",
            amountMinor: value,
            budgetId: draft.budgetId,
          },
        ];
    if (splits.reduce((s, r) => s + r.amountMinor, 0) !== value)
      throw Error(
        "Category splits must equal the income or personal spending amount.",
      );
    for (const row of splits) {
      minor(row.amountMinor);
      if (row.amountMinor < 0) throw Error("Splits cannot be negative.");
      const c = ledger.categories.find(
        (c) => c.id === row.categoryId && c.kind === kind && !c.archived,
      );
      if (!c) throw Error("Choose an active category of the correct type.");
      if (row.budgetId) {
        const b = ledger.budgets.find(
          (b) => b.id === row.budgetId && !b.archived,
        );
        if (
          kind === "income" ||
          !b ||
          draft.date < b.start ||
          draft.date > b.end
        )
          throw Error("The selected budget must cover this expense date.");
        if (b.categoryIds.length && !b.categoryIds.includes(row.categoryId))
          throw Error("Category is outside the selected budget.");
        const paymentIds = draft.payments?.map((p) => p.accountId) ?? [a.id];
        if (
          b.accountIds.length &&
          paymentIds.some((id) => !b.accountIds.includes(id))
        )
          throw Error("Paying account is outside the selected budget.");
      }
      if (row.amountMinor) allocations.push({ ...row });
    }
  }
  function pay(value: number) {
    const payments = draft.payments?.length
      ? draft.payments
      : [{ accountId: a.id, amountMinor: value }];
    if (payments.reduce((s, p) => s + p.amountMinor, 0) !== value)
      throw Error("Payment splits must equal the full bill.");
    for (const p of payments) {
      minor(p.amountMinor, true);
      const source = account(ledger, p.accountId);
      post(source.id, isLiability(source) ? p.amountMinor : -p.amountMinor);
    }
  }
  const fee = draft.feeMinor ?? 0;
  minor(fee);
  if (fee < 0) throw Error("Fees cannot be negative.");
  switch (draft.kind) {
    case "income":
      cash(amount);
      allocate(amount, "income");
      break;
    case "expense":
    case "fee":
      pay(amount);
      allocate(amount);
      break;
    case "transfer": {
      const b = counterpart([
        "bank",
        "cash",
        "wallet",
        "investment",
        "gold",
        "other",
      ]);
      cash(-amount);
      post(b.id, amount);
      break;
    }
    case "shared_expense": {
      const b = counterpart(["receivable"]),
        owed = draft.principalMinor ?? 0;
      minor(owed, true);
      if (owed > amount) throw Error("Money owed cannot exceed the bill.");
      pay(amount);
      post(b.id, owed);
      allocate(amount - owed);
      break;
    }
    case "settlement": {
      const b = counterpart(["receivable"]);
      if (amount > accountBalance(ledger, b, draft.date))
        throw Error("Repayment exceeds the amount owed.");
      cash(amount);
      post(b.id, -amount);
      break;
    }
    case "debt_drawdown": {
      const b = counterpart(["credit", "loan"]);
      cash(amount);
      post(b.id, amount);
      break;
    }
    case "debt_repayment": {
      const b = counterpart(["credit", "loan"]),
        principal = draft.principalMinor ?? 0;
      minor(principal);
      if (principal < 0 || principal + fee !== amount)
        throw Error("Principal plus interest / fees must equal the payment.");
      if (principal > accountBalance(ledger, b, draft.date))
        throw Error("Principal exceeds debt outstanding on this date.");
      cash(-amount);
      post(b.id, -principal);
      if (fee) allocate(fee);
      break;
    }
    case "asset_purchase":
    case "asset_sale": {
      const b = counterpart(["investment", "gold", "other"]),
        value = draft.assetValueMinor ?? amount;
      minor(value, true);
      if (draft.kind === "asset_sale" && fee > amount)
        throw Error("Sale fees cannot exceed sale proceeds.");
      if (
        draft.kind === "asset_sale" &&
        value > accountBalance(ledger, b, draft.date)
      )
        throw Error("Asset value removed exceeds the recorded holding.");
      cash(draft.kind === "asset_purchase" ? -(amount + fee) : amount - fee);
      post(b.id, draft.kind === "asset_purchase" ? value : -value);
      if (fee) allocate(fee);
      break;
    }
    case "refund": {
      const original = ledger.transactions.find(
        (t) =>
          t.id === draft.relatedId &&
          t.status === "posted" &&
          ["expense", "fee"].includes(t.kind),
      );
      if (!original)
        throw Error(
          "Select an active original expense (shared bills require a reviewed correction).",
        );
      if (draft.date < original.date)
        throw Error("A refund cannot precede its purchase.");
      const refunded = ledger.transactions
        .filter(
          (t) =>
            t.relatedId === original.id &&
            t.status === "posted" &&
            t.kind === "refund",
        )
        .reduce((s, t) => s + t.amountMinor, 0);
      if (refunded + amount > original.amountMinor)
        throw Error("Refunds exceed the original purchase.");
      if (a.kind === "credit") post(a.id, -amount);
      else cash(amount);
      const previousRefunds = ledger.transactions.filter(
        (t) =>
          t.relatedId === original.id &&
          t.status === "posted" &&
          t.kind === "refund",
      );
      let remainder = refunded + amount;
      original.allocations.forEach((row, i) => {
        const target =
          i === original.allocations.length - 1
            ? remainder
            : Math.floor(
                ((refunded + amount) * row.amountMinor) / original.amountMinor,
              );
        remainder -= target;
        const priorCredit = previousRefunds.reduce(
          (sum, t) => sum - (t.allocations[i]?.amountMinor ?? 0),
          0,
        );
        allocations.push({ ...row, amountMinor: -(target - priorCredit) });
      });
      break;
    }
    case "adjustment":
      needed(draft.reason, "Adjustment reason");
      post(a.id, amount);
      break;
    default:
      throw Error("Unsupported transaction type.");
  }
  if (draft.balanceMode === "already_in_opening")
    needed(draft.reason, "Historical review note");
  if (draft.occurrenceId) {
    const o = ledger.occurrences.find((o) => o.id === draft.occurrenceId);
    const outgoingBill=o?.kind === "expense" && ["expense","fee","debt_repayment","shared_expense","asset_purchase"].includes(draft.kind);
    if (!o || o.state !== "scheduled" || (!outgoingBill && o.kind !== draft.kind))
      throw Error("Link a scheduled occurrence of the same transaction type.");
    if(o.sourceId?.startsWith("portfolio:loan:")){
      if(draft.kind!=="debt_repayment")throw Error("Use Loan / card repayment for a loan instalment so principal and fees are recorded correctly.");
      const loanId=account(ledger,draft.toAccountId??"").loanId;
      if(!loanId||o.sourceId!==`portfolio:loan:${loanId}:${o.cycleId}`)throw Error("Choose the commitment belonging to the selected loan.");
    }
    if (o.accountId && o.accountId !== a.id)
      throw Error("This planned payment belongs to a different account.");
  }
  return {
    id: draft.id,
    requestId: draft.requestId,
    kind: draft.kind,
    date: draft.date,
    description: draft.description.trim(),
    amountMinor: amount,
    status: draft.status ?? "posted",
    balanceMode: draft.balanceMode ?? "apply",
    postings,
    allocations,
    occurrenceId: draft.occurrenceId,
    relatedId: draft.relatedId,
    receiptUrl: draft.receiptUrl ?? "",
    receiptName: draft.receiptName ?? "",
    legacyId: draft.legacyId,
    reason: draft.reason ?? "",
    createdAt: stamp(),
    updatedAt: stamp(),
    draft: structuredClone(draft),
  };
}
export function applyLedgerAction(
  input: FinanceLedger,
  action: LedgerAction,
  today = todayMYT(),
): FinanceLedger {
  action = ledgerActionSchema.parse(action) as LedgerAction;
  let ledger = structuredClone(input);
  if((action.type==="create_transaction"&&ledger.deletedTransactionIds?.includes(action.draft.id))||(action.type==="edit_transaction"&&ledger.deletedTransactionIds?.includes(action.id)))throw Error("This transaction was permanently deleted and cannot be restored.");

  if (
    action.type === "create_transaction" ||
    action.type === "edit_transaction"
  ) {
    const draft = action.draft,
      hash = fingerprint(draft),
      prior = ledger.requests.find((r) => r.id === draft.requestId);
    if (prior) {
      if (prior.fingerprint !== hash)
        throw Error("This submission ID was already used for different data.");
      return input;
    }
    const before = ledger.transactions.find(
      (t) =>
        t.id === (action.type === "edit_transaction" ? action.id : draft.id),
    );
    if (action.type === "create_transaction" && before)
      throw Error("Transaction ID already exists.");
    if (
      action.type === "edit_transaction" &&
      (!before || before.id !== draft.id)
    )
      throw Error("Transaction to edit was not found.");
    if (before?.status === "reversed")
      throw Error("Restore this transaction before editing it.");
    if (
      before &&
      ledger.transactions.some(
        (t) => t.relatedId === before.id && t.status === "posted",
      )
    )
      throw Error(
        "Reverse linked refunds first before changing their original purchase.",
      );
    if (before)
      ledger.transactions = ledger.transactions.filter(
        (t) => t.id !== before.id,
      );
    const after = transaction(ledger, draft, today);
    after.createdAt = before?.createdAt ?? after.createdAt;
    upsert(ledger.transactions, after);
    ledger.requests.push({
      id: draft.requestId,
      fingerprint: hash,
      transactionId: draft.id,
    });
    history(ledger, "transaction", draft.id, action.type, before, after);
  } else if (
    action.type === "reverse_transaction" ||
    action.type === "restore_transaction"
  ) {
    const row = ledger.transactions.find((t) => t.id === action.id);
    if (!row) throw Error("Transaction not found.");
    if (
      ledger.transactions.some(
        (t) => t.relatedId === row.id && t.status === "posted",
      )
    )
      throw Error("Reverse linked refunds first.");
    const before = structuredClone(row);
    if (action.type === "restore_transaction") {
      if (row.status !== "reversed")
        throw Error("Only reversed transactions can be restored.");
      const checked = transaction(
        ledger,
        { ...row.draft, requestId: crypto.randomUUID() },
        today,
      );
      Object.assign(row, checked, { createdAt: before.createdAt });
    } else {
      if (row.status === "reversed") return input;
      row.status = "reversed";
    }
    row.updatedAt = stamp();
    history(ledger, "transaction", row.id, action.type, before, row);
  } else if (action.type === "delete_transaction") {
    if(ledger.transactions.some(t=>t.relatedId===action.id))throw Error("Delete the linked refunds or repayments first. No records were changed.");
    ledger=purgeDeletedTransactions(ledger,[action.id]);
  } else if (action.type === "save_account") {
    const row = action.account;
    if (
      ledger.accounts.some(
        (a) =>
          a.id !== row.id &&
          ((row.portfolioAccountId &&
            a.portfolioAccountId === row.portfolioAccountId) ||
            (row.loanId && a.loanId === row.loanId)),
      )
    )
      throw Error(
        "This Portfolio account is already linked to a ledger account. Edit that account instead of creating another opening balance.",
      );
    needed(row.id, "Account ID");
    needed(row.name, "Account name");
    minor(row.openingMinor);
    if (!ledgerDate(row.openingDate) || row.openingDate > today)
      throw Error("Balance date must be today or earlier.");
    if (row.openedOn && (!ledgerDate(row.openedOn) || row.openedOn > row.openingDate))
      throw Error("Account opened date must be on or before the balance date.");
    if (
      ![
        "bank",
        "cash",
        "wallet",
        "credit",
        "loan",
        "investment",
        "gold",
        "receivable",
        "other",
      ].includes(row.kind) ||
      !["start", "end"].includes(row.openingCutoff)
    )
      throw Error("Invalid account type or opening cutoff.");
    const before = ledger.accounts.find((a) => a.id === row.id);
    const used = ledger.transactions.some((t) =>
      t.postings.some((p) => p.accountId === row.id),
    );
    if (
      before &&
      used &&
      (before.openingMinor !== row.openingMinor ||
        before.openingDate !== row.openingDate ||
        before.openingCutoff !== row.openingCutoff ||
        before.kind !== row.kind)
    )
      throw Error(
        "This account has history. Use a dated reviewed adjustment instead of changing its opening anchor or type.",
      );
    if (
      row.closedOn &&
      (!ledgerDate(row.closedOn) ||
        row.closedOn > today ||
        row.closedOn < row.openingDate ||
        ledger.transactions.some(
          (t) =>
            t.status === "posted" &&
            t.date > row.closedOn! &&
            t.postings.some((p) => p.accountId === row.id),
        ) ||
        accountBalance(ledger, row, row.closedOn) !== 0)
    )
      throw Error(
        "Close an account only at a zero balance with no later posted entries.",
      );
    upsert(ledger.accounts, row);
    history(ledger, "account", row.id, action.type, before, row);
  } else if (action.type === "save_category") {
    const row = action.category;
    needed(row.name, "Category name");
    if(!validCategoryAppearance(row))throw Error("Choose a valid emoji and colour for this category.");
    if (!["income", "expense"].includes(row.kind))
      throw Error("Invalid category type.");
    const before = ledger.categories.find((c) => c.id === row.id);
    if (
      before?.kind !== undefined &&
      before.kind !== row.kind &&
      ledger.transactions.some((t) =>
        t.allocations.some((a) => a.categoryId === row.id),
      )
    )
      throw Error("A used category cannot change between income and expense.");
    upsert(ledger.categories, row);
    history(ledger, "category", row.id, action.type, before, row);
  } else if (action.type === "save_budget") {
    const row = action.budget;
    needed(row.name, "Budget name");
    minor(row.limitMinor);
    if (
      row.limitMinor < 0 ||
      !ledgerDate(row.start) ||
      !ledgerDate(row.end) ||
      row.end < row.start
    )
      throw Error("Provide a non-negative budget and valid date range.");
    for (const id of row.accountIds) account(ledger, id);
    for (const id of row.categoryIds)
      if (!ledger.categories.some((c) => c.id === id && c.kind === "expense"))
        throw Error("Budget category not found.");
    const before = ledger.budgets.find((b) => b.id === row.id);
    if (
      before &&
      ledger.transactions.some((t) =>
        t.allocations.some((a) => a.budgetId === row.id),
      ) &&
      (before.start !== row.start ||
        before.end !== row.end ||
        fingerprint(before.accountIds) !== fingerprint(row.accountIds) ||
        fingerprint(before.categoryIds) !== fingerprint(row.categoryIds))
    )
      throw Error(
        "Create another budget rather than moving existing spending to a different scope.",
      );
    upsert(ledger.budgets, row);
    history(ledger, "budget", row.id, action.type, before, row);
  } else if (action.type === "save_occurrence") {
    const row = action.occurrence;
    needed(row.name, "Planned item name");
    minor(row.expectedMinor, true);
    if (!ledgerDate(row.dueDate)) throw Error("Invalid due date.");
    if (row.accountId) account(ledger, row.accountId);
    const before = ledger.occurrences.find((o) => o.id === row.id);
    if (
      before &&
      ledger.transactions.some((t) => t.occurrenceId === row.id) &&
      before.kind !== row.kind
    )
      throw Error("A paid occurrence cannot change type.");
    upsert(ledger.occurrences, row);
    history(ledger, "occurrence", row.id, action.type, before, row);
  } else if (action.type === "save_checkpoint") {
    const row = action.checkpoint;
    minor(row.observedMinor);
    const a = account(ledger, row.accountId);
    if (!ledgerDate(row.date) || row.date > today || row.date < a.openingDate)
      throw Error("Statement date must be between opening and today.");
    const before = ledger.checkpoints.find((c) => c.id === row.id);
    upsert(ledger.checkpoints, row);
    history(ledger, "checkpoint", row.id, action.type, before, row);
  } else {
    const id = action.id;
    if (action.type === "delete_account") {
      if (
        ledger.transactions.some((t) =>
          t.postings.some((p) => p.accountId === id),
        ) ||
        ledger.checkpoints.some((c) => c.accountId === id) ||
        ledger.budgets.some((b) => b.accountIds.includes(id)) ||
        ledger.occurrences.some(
          (o) => o.accountId === id || o.toAccountId === id,
        )
      )
        throw Error(
          "Account is referenced. Close it instead of deleting its history.",
        );
      const before = account(ledger, id);
      ledger.accounts = ledger.accounts.filter((a) => a.id !== id);
      history(ledger, "account", id, action.type, before, null);
    }
    if (
      action.type === "delete_budget" ||
      action.type === "delete_category" ||
      action.type === "delete_occurrence"
    ) {
      const key =
        action.type === "delete_budget"
          ? "budgetId"
          : action.type === "delete_category"
            ? "categoryId"
            : "occurrenceId";
      if (
        ledger.transactions.some((t) =>
          key === "occurrenceId"
            ? t.occurrenceId === id
            : t.allocations.some((a) => a[key] === id),
        )
      )
        throw Error(
          "This item is used in transaction history. Archive it or mark the plan cancelled instead.",
        );
      if (
        key === "categoryId" &&
        (ledger.budgets.some((b) => b.categoryIds.includes(id)) ||
          ledger.occurrences.some((o) => o.categoryId === id))
      )
        throw Error("Category is used by a budget or planned occurrence.");
      const entity =
        key === "budgetId"
          ? "budget"
          : key === "categoryId"
            ? "category"
            : "occurrence";
      const rows =
        entity === "budget"
          ? ledger.budgets
          : entity === "category"
            ? ledger.categories
            : ledger.occurrences;
      const before = rows.find((r) => r.id === id);
      if (entity === "budget")
        ledger.budgets = ledger.budgets.filter((r) => r.id !== id);
      else if (entity === "category")
        ledger.categories = ledger.categories.filter((r) => r.id !== id);
      else ledger.occurrences = ledger.occurrences.filter((r) => r.id !== id);
      history(ledger, entity, id, action.type, before, null);
    }
    if (action.type === "delete_checkpoint") {
      const before = ledger.checkpoints.find((c) => c.id === id);
      ledger.checkpoints = ledger.checkpoints.filter((c) => c.id !== id);
      history(ledger, "checkpoint", id, action.type, before, null);
    }
  }
  // All postings are committed together. No action can leave invalid integer balances.
  for (const a of ledger.accounts) {
    const value = accountBalance(ledger, a);
    minor(value);
    if (a.kind === "loan" || a.kind === "receivable") {
      for (const date of new Set([
        a.openingDate,
        ...ledger.transactions
          .filter((t) => t.status === "posted")
          .map((t) => t.date),
      ]))
        if (accountBalance(ledger, a, date) < 0)
          throw Error(
            "This correction would make debt or money owed negative on a recorded date.",
          );
    }
    if (a.closedOn && accountBalance(ledger, a, a.closedOn) !== 0)
      throw Error(
        "This correction would change the closing balance of a closed account. Reopen it first.",
      );
  }
  for (const t of ledger.transactions.filter(
    (t) => t.status === "posted" && t.kind === "refund",
  )) {
    const original = ledger.transactions.find(
      (o) => o.id === t.relatedId && o.status === "posted",
    );
    if (!original)
      throw Error("A refund requires an active original purchase.");
  }
  return ledger;
}
