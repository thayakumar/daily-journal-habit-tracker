import { ledgerActionSchema } from "../../../src/finance/ledger/schema.ts";
import { z } from "zod";

const text = z.string().max(10000);
const name = z.string().trim().min(1).max(200);
const id = z.string().min(1).max(200);
export const date = z.iso.date();
const optionalDate = z.union([date, z.literal("")]);
const amount = z.number().finite().nonnegative();
const cash = amount.refine(
  (n) => Math.abs(n * 100 - Math.round(n * 100)) < 0.000001,
  "Cash amounts support at most two decimal places.",
);
const stamp = z.iso.datetime({ offset: true });
const base = { id };
const phase = z.enum(["opening", "current", "closing"]);
export interface Collection {
  domain: string;
  path: string[];
  schema: z.ZodType;
  map?: boolean;
  journal?: boolean;
  note?: string;
}
const object = z.strictObject;
export const collections: Record<string, Collection> = {
  tasks: {
    domain: "personal",
    path: ["items"],
    schema: object({
      ...base,
      priority: z.number().int().min(1).optional(),
      kind: z.enum([
        "personal",
        "grocery",
        "wishlist",
        "watch",
        "work",
        "goal",
      ]),
      text: name,
      done: z.boolean(),
      created: date,
      due: optionalDate,
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .optional(),
    }),
  },
  routines: {
    domain: "habits",
    path: ["recurring"],
    schema: object({
      ...base,
      name,
      interval: z.number().int().min(1).max(3650),
      lastDone: date,
      reminder: text,
    }),
    note: "Use routine_check to mark or undo completion; lastDone is recalculated from history.",
  },
  routine_checks: {
    domain: "habits",
    path: ["recurringChecks"],
    schema: object({ ...base, habitId: id, date, previousLastDone: date }),
  },
  events: {
    domain: "calendar",
    path: ["events"],
    schema: object({
      ...base,
      title: name,
      date,
      type: z.enum(["event", "holiday", "leave"]),
      note: text,
    }),
  },
  thoughts: {
    domain: "mind",
    path: ["thoughts"],
    schema: object({
      ...base,
      text: z.string().min(1).max(10000),
      created: z.union([date, stamp]),
      contentId: text.optional(),
    }),
  },
  ideas: {
    domain: "mind",
    path: ["ideas"],
    schema: object({ ...base, title: name, url: text, note: text }),
  },
  content: {
    domain: "legacy",
    path: ["content"],
    schema: object({
      ...base,
      title: name,
      platform: text,
      date: optionalDate,
      stage: z.enum(["Idea", "Draft", "Scheduled", "Published"]),
      note: text,
    }),
  },
  meals: {
    domain: "meals",
    path: ["meals"],
    map: true,
    schema: object({
      id: date,
      breakfast: text,
      lunch: text,
      dinner: text,
      snack: text,
    }),
    note: "id is the meal date (YYYY-MM-DD).",
  },
  workout_sets: {
    domain: "fitness",
    path: ["workoutSets"],
    schema: object({
      ...base,
      exerciseId: id,
      date,
      exercise: name,
      type: z.enum(["strength", "cardio"]),
      setNumber: z.number().int().positive(),
      weight: text,
      unit: z.enum(["kg", "lb"]),
      reps: text,
      durationMinutes: text,
      distanceKm: text,
      notes: text,
    }),
  },
  vocabulary: {
    domain: "vocabulary",
    path: ["vocabulary"],
    schema: object({
      ...base,
      word: name,
      definition: text,
      example: text,
      createdAt: stamp,
      updatedAt: stamp,
    }),
  },
  expenses: {
    domain: "finance",
    path: ["financeExpenses"],
    schema: object({
      ...base,
      date,
      item: name,
      amount: cash.refine((n) => n > 0, "Amount must be positive."),
      category: name,
      receiptName: text,
      receiptUrl: text,
      createdAt: stamp,
    }),
  },
  cycles: {
    domain: "finance",
    path: ["financePlanning", "cycles"],
    schema: object({
      ...base,
      month: z.string().regex(/^\d{4}-\d{2}$/),
      start: date,
      end: date,
    }),
    note: "Month is the salary-cycle label; use create_cycle to calculate configurable boundaries. Deleting a referenced cycle requires removing dependent rows/snapshots in the same batch.",
  },
  budget_rows: {
    domain: "finance",
    path: ["financePlanning", "rows"],
    schema: object({
      ...base,
      cycleId: id,
      kind: z.enum(["income", "commitment", "budget", "balance"]),
      name,
      amount: cash,
      categories: z.array(text),
      liquid: z.boolean(),
    }),
  },
  accounts: {
    domain: "portfolio",
    path: ["financePortfolio", "accounts"],
    schema: object({
      ...base,
      name,
      kind: z.enum(["bank", "cash", "wallet", "gold", "investment", "other"]),
      liquid: z.boolean(),
      maskedRef: z.string().regex(/^(\d{4})?$/),
      vaultUrl: text,
      costBasis: cash,
      planName: text,
      trackingFrom: date,
      closedOn: optionalDate.optional(),
    }),
  },
  valuations: {
    domain: "portfolio",
    path: ["financePortfolio", "snapshots"],
    schema: object({
      ...base,
      accountId: id,
      cycleId: text,
      phase,
      date,
      value: cash,
      units: amount,
      price: amount,
      supersededBy: id.optional(),
      updatedAt: stamp,
    }),
  },
  transfers: {
    domain: "portfolio",
    path: ["financePortfolio", "flows"],
    schema: object({
      ...base,
      cycleId: text,
      date,
      kind: z.enum(["transfer", "contribution", "withdrawal", "fee"]),
      fromId: text,
      toId: text,
      amount: cash.refine((n) => n > 0, "Amount must be positive."),
      budgetIncluded: z.boolean(),
    }),
    note: "Flows explain recorded balances; they do not automatically change account valuations.",
  },
  loans: {
    domain: "portfolio",
    path: ["financePortfolio", "loans"],
    schema: object({
      ...base,
      name,
      principal: cash,
      balance: cash,
      apr: amount,
      payment: cash,
      rateType: z.enum(["reducing", "flat"]),
      asOf: date,
      nextDue: date,
      planName: text,
      startDate: date,
    }),
  },
  debt_valuations: {
    domain: "portfolio",
    path: ["financePortfolio", "debtSnapshots"],
    schema: object({
      ...base,
      loanId: id,
      cycleId: text,
      phase,
      date,
      balance: cash,
      supersededBy: id.optional(),
      updatedAt: stamp,
    }),
  },
  subscriptions: {
    domain: "portfolio",
    path: ["financePortfolio", "subscriptions"],
    schema: object({
      ...base,
      name,
      amount: cash,
      frequency: z.enum(["monthly", "quarterly", "yearly", "weekly"]),
      nextDue: date,
      active: z.boolean(),
      accountId: text,
      manageUrl: text,
      planName: text,
      startDate: date,
    }),
  },
  goals: {
    domain: "portfolio",
    path: ["financePortfolio", "goals"],
    schema: object({
      ...base,
      name,
      target: z.number().positive(),
      deadline: date,
      monthlyContribution: cash,
    }),
  },
  allocations: {
    domain: "portfolio",
    path: ["financePortfolio", "allocations"],
    schema: object({ ...base, goalId: id, accountId: id, amount: cash }),
  },
  vehicles: {
    domain: "vehicles",
    path: ["vehicles"],
    schema: object({
      ...base,
      name,
      plate: text,
      insurer: text,
      policy: text,
      roadTaxDue: optionalDate,
      insuranceDue: optionalDate,
      serviceDue: optionalDate,
      odometer: amount,
      serviceAtKm: amount,
      notes: text,
    }),
  },
  services: {
    domain: "vehicles",
    path: ["vehicleServices"],
    schema: object({
      ...base,
      vehicleId: id,
      date,
      odometer: amount,
      cost: amount,
      workshop: text,
      details: text,
    }),
    note: "Adding/editing service history does not silently change current vehicle mileage or next-service targets. Update the vehicle explicitly in the same batch if needed.",
  },
  skin_days: {
    domain: "skincare",
    path: ["skincare", "entries"],
    schema: object({
      ...base,
      date,
      notes: text,
      reaction: text,
      productIds: z.array(id),
      updatedAt: stamp,
    }),
    note: "id must equal skin:YYYY-MM-DD for its date. Checks/photos require a matching skin day; remove those children in the same batch before deleting the day.",
  },
  skin_products: {
    domain: "skincare",
    path: ["skincare", "products"],
    schema: object({
      ...base,
      name,
      brand: text,
      type: text,
      notes: text,
      started: optionalDate,
      stopped: optionalDate,
      active: z.boolean(),
    }),
    note: "Archive with active:false to preserve history; hard deletion is blocked while referenced.",
  },
  skin_habits: {
    domain: "skincare",
    path: ["skincare", "habits"],
    schema: object({
      ...base,
      name,
      period: z.enum(["AM", "PM", "Anytime"]),
      active: z.boolean(),
      createdAt: stamp,
    }),
  },
  skin_checks: {
    domain: "skincare",
    path: ["skincare", "checks"],
    schema: object({ ...base, date, habitId: id, done: z.boolean() }),
  },
  skin_photos: {
    domain: "skincare",
    path: ["skincare", "photos"],
    schema: object({
      ...base,
      date,
      angle: z.enum(["front", "left", "right"]),
      fileId: id,
      name: text,
      mimeType: z.enum(["image/jpeg", "image/png", "image/webp"]),
      updatedAt: stamp,
    }),
    note: "Metadata only. Deleting a record does not trash the original Drive file. Upload photos through the website.",
  },
  habits: {
    domain: "habits",
    path: ["habits"],
    journal: true,
    schema: object({
      ...base,
      name,
      color: text,
      lightBg: text,
      ringColor: text,
    }),
  },
  journal_days: {
    domain: "habits",
    path: ["entries"],
    journal: true,
    schema: object({
      ...base,
      dateStr: date,
      displayDate: text,
      dayName: text,
      sleepTime: text,
      exercise: text,
      morningFood: text,
      afternoonFood: text,
      dinnerFood: text,
      snack: text,
      tasks: text,
      habits: z.record(z.string(), z.boolean()),
    }),
  },
};
export const collectionNames = Object.keys(collections) as [
  string,
  ...string[],
];
export const changeSchema = z.strictObject({
  collection: z.enum(collectionNames),
  operation: z.enum(["create", "update", "delete"]),
  id,
  values: z.record(z.string(), z.unknown()).optional(),
});
export type Change = z.infer<typeof changeSchema>;
export const actionSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("reset_finance"),
    expectedRevision: z.string().min(1),
    startsOn: date,
    confirmation: z.literal("DELETE_FINANCE_DATA"),
  }),
  z.strictObject({
    operation: z.literal("finance_ledger"),
    expectedRevision: z.string(),
    action: ledgerActionSchema,
  }),
  z.strictObject({
    operation: z.literal("batch"),
    expectedRevision: z.string(),
    changes: z.array(changeSchema).min(1).max(100),
  }),
  z.strictObject({
    operation: z.literal("habit_check"),
    expectedRevision: z.string(),
    habitId: id,
    date,
    done: z.boolean(),
  }),
  z.strictObject({
    operation: z.literal("routine_check"),
    expectedRevision: z.string(),
    habitId: id,
    date,
    done: z.boolean(),
  }),
  z.strictObject({
    operation: z.literal("create_cycle"),
    expectedRevision: z.string(),
    id,
    month: z.string().regex(/^\d{4}-\d{2}$/),
    startDay: z.number().int().min(1).max(31).optional(),
  }),
  z.strictObject({
    operation: z.literal("sync_commitments"),
    expectedRevision: z.string(),
    cycleId: id,
  }),
  z.strictObject({
    operation: z.literal("sync_balances"),
    expectedRevision: z.string(),
    cycleId: id,
  }),
  z.strictObject({
    operation: z.literal("settings"),
    expectedRevision: z.string(),
    name: name.optional(),
    defaultStartDay: z.number().int().min(1).max(31).optional(),
    fitness: z
      .strictObject({
        start: date,
        weeks: z.number().int().min(1).max(104),
        target: z.number().int().min(1).max(7),
        completed: z.array(date),
        schedule: z.array(object({ title: text, exercises: text })).length(7),
      })
      .optional(),
  }),
]);
export type Action = z.infer<typeof actionSchema>;
export function catalog(collection?: string, domain?: string) {
  return Object.entries(collections)
    .filter(
      ([key, def]) =>
        (!collection || key === collection) &&
        (!domain || def.domain === domain),
    )
    .map(([key, def]) => ({
      collection: key,
      domain: def.domain,
      store: def.journal ? "journal" : "workspace",
      operations: ["create", "read", "update", "delete"],
      schema: z.toJSONSchema(def.schema),
      note:
        def.note ??
        "Parent references must remain valid. Combine dependent changes in one batch; no implicit cascade deletion.",
    }));
}
