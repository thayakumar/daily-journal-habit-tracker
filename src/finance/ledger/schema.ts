import {CURRENT_TRANSACTION_KINDS} from "./transaction-types.ts";
import { z } from "zod";
const id = z.string().min(1).max(200),
  date = z.iso.date(),
  minor = z.number().int().safe(),
  name = z.string().trim().min(1).max(500);
const kind = z.enum([
  "income",
  "expense",
  "transfer",
  "refund",
  "shared_expense",
  "settlement",
  "debt_drawdown",
  "debt_repayment",
  "asset_purchase",
  "asset_sale",
  "fee",
  "adjustment",
]);
export const ledgerAccountSchema = z.strictObject({
      id,
      name,
      kind: z.enum([
        "bank",
        "cash",
        "wallet",
        "credit",
        "loan",
        "investment",
        "gold",
        "receivable",
        "other",
      ]),
      openedOn: date.optional(),
      openingDate: date,
      openingMinor: minor,
      openingCutoff: z.enum(["start", "end"]),
      closedOn: date.optional(),
      portfolioAccountId: id.optional(),
      loanId: id.optional(),
    });
export const ledgerCategorySchema = z.strictObject({
      id,
      name,
      kind: z.enum(["income", "expense"]),
      emoji: z.string().trim().min(1).max(32).optional(),
      color: z.string().regex(/^#[0-9a-f]{6}$/i).optional(),
      archived: z.boolean().optional(),
    });
export const transactionDraftSchema = z.strictObject({
        id,
        requestId: id,
        kind,
        date,
        description: name,
        amountMinor: minor,
        accountId: id,
        toAccountId: id.optional(),
        categoryId: id.optional(),
        budgetId: id.optional(),
        allocations: z
          .array(
            z.strictObject({
              categoryId: id,
              amountMinor: minor,
              budgetId: id.optional(),
              accountId: id.optional(),
            }),
          )
          .optional(),
        payments: z
          .array(z.strictObject({ accountId: id, amountMinor: minor }))
          .optional(),
        principalMinor: minor.optional(),
        feeMinor: minor.optional(),
        assetValueMinor: minor.optional(),
        occurrenceId: id.optional(),
        relatedId: id.optional(),
        status: z.enum(["posted", "draft"]).optional(),
        balanceMode: z.enum(["apply", "already_in_opening"]).optional(),
        reason: z.string().max(2000).optional(),
        receiptUrl: z.string().max(2000).optional(),
        receiptName: z.string().max(500).optional(),
        legacyId: z.string().min(1).max(5000).optional(),
      });

export const newTransactionDraftSchema=transactionDraftSchema.extend({kind:z.enum(CURRENT_TRANSACTION_KINDS),status:z.literal("posted").optional(),balanceMode:z.literal("apply").optional()});

export const ledgerActionSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("save_account"),
    account: ledgerAccountSchema
  }),
  z.strictObject({
    type: z.literal("save_category"),
    category: ledgerCategorySchema
  }),
  z.strictObject({
    type: z.literal("save_budget"),
    budget: z.strictObject({
      id,
      name,
      start: date,
      end: date,
      limitMinor: minor.nonnegative(),
      accountIds: z.array(id),
      categoryIds: z.array(id),
      kind: z.enum(["daily", "oneoff"]),
      cycleId: id.optional(),
      archived: z.boolean().optional(),
    }),
  }),
  z.strictObject({
    type: z.literal("save_occurrence"),
    occurrence: z.strictObject({
      id,
      name,
      kind: z.enum(["expense", "income", "debt_repayment"]),
      dueDate: date,
      expectedMinor: minor.positive(),
      accountId: id.optional(),
      toAccountId: id.optional(),
      categoryId: id.optional(),
      cycleId: id.optional(),
      state: z.enum(["scheduled", "skipped", "cancelled"]),
      sourceId: id.optional(),
      note: z.string().max(2000).optional(),
    }),
  }),
  z.strictObject({
    type: z.literal("save_checkpoint"),
    checkpoint: z.strictObject({
      id,
      accountId: id,
      date,
      observedMinor: minor,
      note: z.string().max(2000),
      createdAt: z.string(),
    }),
  }),
  ...(["create_transaction", "edit_transaction"] as const).map((type) =>
    z.strictObject({
      type: z.literal(type),
      ...(type === "edit_transaction" ? { id } : {}),
      draft: transactionDraftSchema
    }),
  ),
  ...(["reverse_transaction", "restore_transaction"] as const).map((type) =>
    z.strictObject({
      type: z.literal(type),
      id,
      reason: z.string().max(2000).optional(),
    }),
  ),
  z.strictObject({type:z.literal("delete_transaction"),id,confirmation:z.literal("DELETE_TRANSACTION")}),
  ...(
    [
      "delete_account",
      "delete_budget",
      "delete_category",
      "delete_occurrence",
      "delete_checkpoint",
    ] as const
  ).map((type) => z.strictObject({ type: z.literal(type), id })),
]);
