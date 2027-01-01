# AGENTS.md — My Space (Daily Journal & Habit Tracker)

## Architecture Overview

My Space is a personal offline-first PWA workspace built with **React 19 + TypeScript + Vite + Tailwind CSS v4** (deployed on GitHub Pages) backed by a **Cloudflare Worker + Turso SQLite** edge API (`worker/`), with an optional Google Apps Script + Google Drive bridge (`google-apps-script/Code.gs`) for long-term media storage and legacy sheet imports.

### Directory Map
- `src/main.tsx` — Entrypoint mounting `WorkspaceApp`.
- `src/App.tsx` — Daily journal & habit state hook (`useJournal`) and legacy `Journal` wrapper component.
- `src/lib/sheets-api.ts` — HTTP client for the Worker/Turso API (`VITE_API_URL`) with Apps Script fallback (`VITE_GOOGLE_SCRIPT_URL`).
- `src/workspace/` — App shell, navigation, sync engine (`useWorkspace.ts`), 3-way merge (`merge.ts`), data models (`model.ts`, `vehicle-model.ts`), shared Clay Shelf UI primitives & `RoomErrorBoundary` (`ui.tsx`), plus rooms (`Overview.tsx`, `SettingsPanel.tsx`, `Habits.tsx`, `Calendar.tsx`, `Wellness.tsx`, `Fitness.tsx`, `Creativity.tsx`, `Vehicles.tsx`, `Vocabulary.tsx`).
- `src/vault/` — Login Vault UI, client encryption and encrypted cache/sync; `worker/src/vault.ts` owns the separate authenticated `login-vault` database row. `worker/src/logins.ts` owns the default shared list (`shared-logins` row, plain text, readable and editable by anyone through the open `/logins` API, by explicit owner decision). Never place vault records or keys in Workspace, planner exports, Sheets or MCP.
- `src/skincare/` — Skincare tracker (`Skincare.tsx`, `SkinOverviewTab.tsx`, `SkinProductsTab.tsx`, `SkinPhotoTile.tsx`, `model.ts`, `photos.ts`).
- `src/finance/` — Personal finance rooms (`Finance.tsx`, `MonthlyBudget.tsx`, `Portfolio.tsx`, `portfolio/`, `components/`, `planning.ts`, `portfolio-model.ts`, `receipts.ts`, `statement-import.ts`, `legacy-import.ts`).
- `worker/src/mcp/` — MCP Streamable HTTP server, owner collection catalog, revision-checked mutations, and generated MCP Apps HTML. `mcp-app/` is the UI source; run `npm run build:mcp-app` before Worker type-check/deploy.
- `worker/src/` — Zero-dependency Cloudflare Worker edge API (`index.ts` router/cron, `state.ts` KV & Sheets import, `media.ts` Turso→Drive staging & offload, `turso.ts` HTTP SQL client, `types.ts`).
- `tests/` — Node built-in test runner unit & DOM interaction tests (`npm test`).
- `scripts/` — Playwright end-to-end verification scripts (`test:new-pages`, `test:skincare`, `test:portfolio`, `test:responsive`, `check-expense-edit.mjs`).

## Key Conventions & Contracts
1. **Zero-import runtime modules tested directly by Node ESM:** `src/finance/receipts.ts` is imported directly by `tests/receipts.test.mjs` without Vite bundling — keep it free of extensionless relative imports.
2. **Test export contracts:**
   - `tests/components.ts` imports `WorkspaceApp`, `Journal`, `BrainDump`, `Ideas`, `ListPanel`, `useWorkspace`, `Finance`, and `ExpenseForm`.
   - `tests/worker.test.mjs` imports `handleWorkerRequest`, `flushPendingMedia`, `resetWorkerRuntimeStateForTests` from `worker/src/index.ts` and `TursoClient` from `worker/src/turso.ts`.
3. **React 19 purity:** Never read or write `ref.current` during render or inside `setState` updater callbacks. Sync refs inside `useEffect`.
4. **TypeScript strictness:** `tsconfig.app.json` runs with `"strict": true`. Run both `npm run build` and `npx tsc -p worker/tsconfig.json --noEmit` to type-check frontend and Worker.
5. **Cloudflare Workers `fetch` binding:** Never invoke `fetch` as a method on an object (`this.fetchImpl(...)` throws `Illegal invocation` in V8). Always invoke unbound.
6. **File size discipline:** Keep UI components and modules well below 1,000 lines by splitting tabs, dialogs, and domain logic into focused submodules.
7. **Finance UX:** Transactions contains one inline form, history, and a visible Bulk Upload button. Keep account/category/budget administration in Finance Settings. Use readable 16px text and per-card info buttons for explanations; avoid persistent instructional banners and technical controls on normal entry forms.
8. **Login Vault UX:** The main page is the plain-text shared list: no password, link, sign-in or encryption, by explicit owner decision after being told the list is public. Do not add any back unless asked. The encrypted vault below it is the old vault, left untouched. Remember device access in IndexedDB and open directly to the login list. Do not add manual lock/unlock or inactivity locking. Previously encrypted vaults may need their existing password once to connect a device; preserve those records and the encrypted, revision-checked cloud API.
9. **Bills:** Fixed commitments holds exact bills, not expected-versus-actual estimates. Preload subscription charges into applicable cycles, keep manually adjusted bills intact, and preload saved loan instalments by payment dates without overwriting bills with loan forecasts. Refresh unedited, payment-unlinked generated loan bills when their due date/payment changes, including the open cycle; preserve closed cycles, manual overrides and payment-linked bills. Payment status follows recorded Transactions; adding a bill does not move bank money.
10. **Numeric fields:** Use NumberInput for editable numbers so blank inputs stay blank and leading zeroes do not accumulate. Avoid prefilled numeric defaults in new forms; preserve real existing values when editing.

## Common Commands
```bash
npm run dev                              # Start local Vite dev server
npm run lint                             # ESLint check
npm run build                            # Strict TypeScript check (tsc -b) + Vite production build
npx tsc -p worker/tsconfig.json --noEmit # Type-check Cloudflare Worker
npm test                                 # Node unit + DOM + Worker tests
npm run test:new-pages                   # Playwright E2E: new rooms & CRUD
npm run test:skincare                    # Playwright E2E: skincare + portfolio overview
npm run test:portfolio                   # Playwright E2E: portfolio accounts/loans/goals/simulator
npm run test:responsive                  # Playwright E2E: mobile/tablet/desktop viewports
node scripts/check-expense-edit.mjs      # Playwright E2E: expense editing & receipts
```

11. **Finance settings scope:** Accounts, categories, reconciliation and history only. Do not recreate standalone Scheduled payments or Spending limits editors/review import. Monthly Budget owns bills and allocations; retain historical ledger links for corrections and reversals.

12. **Account setup:** Accounts are independent of salary cycles. Keep optional account-opened date separate from the balance-as-of anchor. Hide cutoff mechanics, preserving existing rules. Bank/cash/wallet creation asks for a current balance and links to Transactions atomically; purchase cost and new valuation entries are for investments/assets.

13. **Cycle ownership:** Only Transactions and Monthly Budget belong to salary cycles. Accounts, loans, subscriptions, goals and goal allocations persist across dates. Default new goal allocations to the selected account’s current unallocated balance; preserve saved amounts on edit. See salary_cycle_audit.md for remaining legacy reporting links.

14. **Category entry UX:** Use the shared CategoryChoice for transaction and budget category selections; preserve category emoji/colour metadata. Label the budget selector Monthly budget category. Transaction form saves are Posted without a status dropdown. Copy previous budget copies only missing budget rows, never actual transactions or bills.

15. **Finance visual hierarchy:** Category names are bold and category settings use compact coloured cards with clear edit/delete actions, not full-width plain rows. Known loan instalments and subscriptions preload current/future bills; keep manual adjustments and closed cycles intact.

16. **Payment account availability:** Existing Portfolio bank/cash/wallet accounts with dated balances must be available in single and bulk entry. Persist a missing ledger connection atomically with an explicit payment, preserving account identity and recorded baseline; never create duplicate Portfolio accounts just by opening the form.

17. **History corrections:** Edit transactions in a popup while preserving the main entry draft. Permanent deletion requires confirmation, removes transaction/correction/request content and recalculates balances, scrubs internal backup copies, and keeps opaque sync deletion IDs to prevent stale resurrection. Original external receipts/downloaded exports remain separate; never promise forensic erasure.

18. **Transaction counterpart setup:** All Portfolio loans and valued assets must be available in the matching transaction selectors without cycle filtering or duplicate creation. People owed are discoverable through Add person on shared bills/repayments; prior debts need a recorded opening amount. Hide borrowing and asset sale from new-entry choices while preserving historical editing. Generated loan bills can only be paid through a repayment linked to the matching loan.

19. **Bulk transaction parity:** Ledger screenshot/text imports support the same ten new-entry transaction types through the shared transaction form and posting actions. Stage row details and new people locally until the final atomic import; validate the whole mixed batch, preserve stable request IDs on retry, and require explicit duplicate confirmation. Never treat income, transfers, loan principal or asset movements as generic expenses.

20. **MCP parity:** Keep financial discovery, single/bulk writes and database mutations on the shared entry choices, posting actions, recurring-bill sync and permanent-delete path. MCP finance_transactions uses integer sen and posted current types; historical corrections retain the full model. Pass ledger history to bill synchronization; mark generated bill overrides before refreshing. Never expose ledger collections through generic CRUD or route new money into legacy expense/observation stores. Keep docs/MCP_SETUP.md and HTTP/stdio/MCP Apps tests aligned with changes.

21. **Upcoming transactions:** Posted transactions may be dated anywhere in the selected salary cycle, including days that have not arrived (engine cap: two months ahead). Every saved transaction counts immediately and identically in history, Finance Settings, budgets, Portfolio and MCP balances; do not delay it until its date. Date the current snapshot today when its newest event is upcoming, and let it win over a same-day cycle closing snapshot. Never write future-dated Portfolio snapshots or flows.
