# Connect My Space to Hermes

My Space exposes **Streamable HTTP MCP** at:

**`https://my-space-api.thayananthkumaresan.workers.dev/mcp`**

Updated 7 December 2026 · MCP server version **1.1.0**. Existing HTTP/stdio connections and bearer keys still work; resync the toolkit’s schemas after deployment.

It follows TuitionManager's small catalog/read/action tool surface and stdio bridge. MCP tools work in Hermes without a visual renderer. In hosts supporting the [MCP Apps extension](https://modelcontextprotocol.io/extensions/apps/build#ui-implementation), reads also open an interactive My Space panel with collection selection, search, pagination, refresh, and JSON record creation/editing/deletion.

## One-time server setup

The connector needs one private bearer key; there is no extra website login, OAuth flow, photo key, or per-action device connection.

1. Generate a random key locally:

   ```bash
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

2. In [repository Settings → Secrets and variables → Actions](https://github.com/thayakumar/daily-journal-habit-tracker/settings/secrets/actions), add **`MCP_API_KEY`** containing that key. Keep a private copy for Hermes.
3. Run **Actions → Deploy to GitHub Pages → Run workflow** on `main`. The workflow installs dependencies, bundles the MCP Apps resource, deploys the existing Worker, and sends `MCP_API_KEY` as a Worker secret. Existing Turso/Drive settings remain in use. No Apps Script redeployment is needed for MCP.

Alternatively, set `MCP_API_KEY` directly in Cloudflare → Workers & Pages → my-space-api → Settings → Variables and Secrets, and deploy the updated Worker. With no server key, `/mcp` returns **503**; a missing/wrong client key returns **401**. This does not disable the website's existing API.

The connection has the owner's read/write access to the exposed planner collections. Keep its key in Hermes's private environment, never in a `VITE_*` variable, public code, chat, or the iframe. Replace the server secret and Hermes value to revoke/rotate the connection. This connector does not change the existing website API's access policy.

## Hermes: remote HTTP (recommended)

Add the private key to the active Hermes profile's `.env` (default `~/.hermes/.env`):

```dotenv
MYSPACE_MCP_KEY=YOUR_PRIVATE_KEY
```

Merge this entry into the active profile's `config.yaml` (default `~/.hermes/config.yaml`), keeping other settings:

```yaml
mcp_servers:
  myspace:
    url: "https://my-space-api.thayananthkumaresan.workers.dev/mcp"
    headers:
      Authorization: "Bearer ${MYSPACE_MCP_KEY}"
```

Restart/reconnect Hermes and ask:

> Use My Space to show my financial overview and today's habits. Read only; don't change anything.

Hermes discovers `myspace_catalog`, `myspace_read`, and `myspace_action` (possibly prefixed with the server name). Do not configure SSE or OAuth: this server uses stateless Streamable HTTP with a bearer header. Hermes expands `${MYSPACE_MCP_KEY}` from its active profile environment. See the [official Hermes MCP reference](https://github.com/NousResearch/hermes-agent/blob/main/website/docs/reference/mcp-config-reference.md).

## Hermes: local stdio alternative

Clone this repository on the machine running Hermes, then run `npm ci` (Node 24+). This bridge forwards the same remote tools and resources; it does not create a second database.

Set these values in the active Hermes `.env`:

```dotenv
MYSPACE_MCP_KEY=YOUR_PRIVATE_KEY
MYSPACE_MCP_URL=https://my-space-api.thayananthkumaresan.workers.dev/mcp
```

Use this entry **instead of** the HTTP entry:

```yaml
mcp_servers:
  myspace:
    command: "node"
    args:
      - "/ABSOLUTE/PATH/daily-journal-habit-tracker/scripts/mcp-stdio-bridge.mjs"
    env:
      MYSPACE_MCP_URL: "${MYSPACE_MCP_URL}"
      MYSPACE_MCP_KEY: "${MYSPACE_MCP_KEY}"
```

The bridge keeps stdout exclusively for MCP JSON-RPC. Connection diagnostics go to stderr. Remote endpoints require HTTPS; local HTTP is supported for tests.

## Tools and data

| Tool | Purpose |
| --- | --- |
| `myspace_catalog` | Discover exact record schemas, domains, and action inputs. Filter by `collection` or `domain`. |
| `myspace_read` | Read summary, settings, `finance_options`, `finance_ledger`, or a filtered/paginated collection, with current revisions. |
| `myspace_action` | Apply typed financial actions, owner CRUD batches, or habit/routine/cycle/settings actions using a revision from a prior read. |

Exposed collections:

- Personal: `tasks` (personal, grocery, wishlist, watch and retained legacy kinds).
- Habits: `habits`, `journal_days`, `routines`, `routine_checks`.
- Calendar and mind: `events`, `thoughts`, `ideas`, retained `content`.
- Meals and fitness: `meals`, `workout_sets`.
- Vocabulary: `vocabulary`.
- Finance: `transactions`, `ledger_accounts`, `ledger_categories`, `cycles`, `budget_rows`; `expenses` is retained for legacy reads.
- Portfolio: `accounts`, `valuations`, `transfers`, `loans`, `debt_valuations`, `subscriptions`, `goals`, `allocations`.
- Vehicles: `vehicles`, `services`.
- Skincare: `skin_days`, `skin_products`, `skin_habits`, `skin_checks`, `skin_photos` (metadata).

Semantic actions: `finance_transactions`, `finance_ledger`, `copy_previous_budgets`, `reset_finance`, `habit_check`, `routine_check`, `create_cycle`, `sync_commitments`, `settings` (`sync_balances` is legacy-only and blocked in ledger workspaces). Core settings include workspace name, default salary-cycle start day, and fitness configuration. Retired prayer settings and browser-only preferences are not part of this connector. The encrypted Login Vault is separate from planner data and is not exposed through MCP.

Summary calculations reuse the website's portfolio, salary-cycle, and fitness functions. Values are recorded figures, not live bank or gold-price feeds. Portfolio current valuations do not need a salary-cycle ID; opening/closing snapshots retain the website's cycle rules.

### Finance workflow (single entry and mixed bulk)

1. Read `myspace_read` with `{"view":"finance_options"}` (or supply `cycleId` for a saved cycle). This is read-only. It returns the selected/current cycle, all existing Portfolio cash accounts/loans/valued assets/people, current balances, active categories, budget IDs, exact bill choices, remaining refundable purchases, goal-allocation availability, and required/optional fields for each current type. It does not silently connect accounts or save generated bills.
2. Use those IDs; never invent a second account for an existing Portfolio bank/loan. Read `finance_ledger` or the paginated `transactions`, `ledger_accounts`, `ledger_categories` collections for detail/history. Catalog entries specify their mutation route; generic collection batches cannot overwrite derived ledger data.
3. Call `myspace_action` with one or many reviewed drafts:

```json
{
  "operation": "finance_transactions",
  "expectedRevision": "WORKSPACE_REVISION_FROM_READ",
  "cycleId": "CYCLE_ID_FROM_OPTIONS",
  "drafts": [{
    "id": "stable-unique-expense-id",
    "requestId": "stable-unique-request-id",
    "kind": "expense",
    "date": "2026-12-07",
    "description": "Lunch",
    "amountMinor": 1250,
    "accountId": "ACCOUNT_ID_FROM_OPTIONS",
    "categoryId": "CATEGORY_ID_FROM_OPTIONS"
  }]
}
```

**Units:** `amountMinor`, `openingMinor`, principal, fee and other `*Minor` fields are integer **sen**: RM12.50 = 1250. Portfolio and Monthly Budget collection amounts are decimal **RM**. The action validates all selected rows before one revision-checked database write, applies them in date order and connects only referenced missing Portfolio accounts. It uses the same posting engine as UI bulk upload.

The ten new-entry kinds are `income`, `expense`, `transfer`, `refund`, `shared_expense`, `settlement`, `debt_repayment`, `asset_purchase`, `fee`, `adjustment`. Discover the conditional fields and effects in `finance_options`; do not treat everything extracted from a statement as spending. Borrowing/asset sale remain editable in historical records but cannot be newly recorded. New records are posted movements dated within a salary cycle, at most two months ahead; balances include an upcoming record only from its date. Do not set a draft status or historical opening-balance mode.

- Income includes salary, hibah/bank interest and petty cash. An income budget row is a plan, not a bank deposit.
- Shared bills use a receivable account and `principalMinor` for the amount others owe. Add a previously unknown person in the same `finance_transactions` call using optional `people` (a receivable `save_account` record). Its `openingMinor` is zero for a new shared bill, or the prior amount owed before a repayment. People stay independent of cycles. Only referenced new people are saved.
- Transfers do not increase spending or income. Loan payments reduce principal debt; only fees are spending. Asset purchases increase a holding, with fees recorded separately. Refunds reference a posted expense/fee and cannot exceed its unrefunded amount. A refund/repayment can refer to an earlier reviewed purchase/shared bill in the same batch.
- To satisfy a generated loan commitment, choose `debt_repayment`, the correct loan `toAccountId`, Commitments category and its matching `occurrenceId`. A generic expense or another loan cannot mark it paid. Fixed commitments are exact bills; schedule updates refresh unedited/unlinked open/future bills while retaining manual, payment-linked and closed-cycle history.
- Possible matching purchases require review and `allowDuplicates:true` for separate real events. Keep the same stable `id` and `requestId` after an uncertain response; read fresh state/revision before retrying. Never generate a new request ID merely because a response was lost.
- `copy_previous_budgets` with `cycleId` copies only missing spending-budget rows from the previous cycle. It does not copy income, bills or transactions. `finance_options.previousBudgetsAvailable` tells whether anything can be copied.

Use `finance_ledger` with the catalog’s exact `action` schema for account/person/category/checkpoint setup, `edit_transaction`, `reverse_transaction`, `restore_transaction` and confirmed `delete_transaction`. A new bank account uses `save_account` with its balance as of `openingDate` in `openingMinor`; default cutoff is `start`. Existing account anchors with transactions require a dated `adjustment`, not overwriting history. Accounts and loans are independent of salary-cycle dates. Emoji/colour category fields match the app.

Permanent deletion requires `confirmation:"DELETE_TRANSACTION"`. It recalculates balances, removes internal transaction/correction/request copies and scrubs internal pre-import backups through the same database path as the app. Opaque deletion IDs prevent stale sync resurrection. Original external receipts and downloaded exports remain separate. Finance reset remains a separate, explicitly confirmed operation; no reset is performed by normal entry, sync or deployment.

Generic `batch` still handles Portfolio loans/subscriptions/goals/allocations, monthly planning rows, tasks and other planner records. Ledger-derived snapshots and linked master fields cannot be overwritten through generic CRUD. New ledger money movements never go into `expenses` or observation `transfers`; those legacy stores are read-only once the ledger is active. Standalone Scheduled payments and Spending limits cannot be recreated through the connector.

Task priorities use the `priority` field; update the affected items together to reorder a list. Vault logins/keys remain excluded. Use `journalRevision` for journal habit data and `workspaceRevision` for all finance/planner changes.

### Dependency and retry rules

- Every write requires an exact current revision. The final SQL update is conditional on that revision, so concurrent writes cannot silently overwrite one another.
- A batch is validated fully and saved as one JSON-state update. It is atomic within **one store**. Do not mix journal and workspace changes in one batch.
- Deletes do **not** silently cascade. Remove or reassign children in the same batch. Examples: vehicle/services; account/valuations/transfers/allocations; skincare day/checks/photo metadata; product/day references; cycle/budget rows/opening-closing snapshots.
- Archiving a skincare product/habit with `active:false` preserves history. Hard deletion requires resolving its references.
- Routine-history changes recalculate `lastDone` and undo links. Use `routine_check` for normal completion/undo. Legacy completions without history require editing `lastDone` explicitly.
- A service-history entry does not silently overwrite current vehicle mileage or next-service targets. Update those vehicle fields explicitly in the same batch.
- Loan/subscription and cycle changes synchronize applicable exact commitments. `sync_commitments` refreshes a selected open/future cycle with payment-history protection. Legacy `sync_balances` is blocked for active ledger workspaces. Current balances follow the ledger; old observation flows are not actual transfers.
- If a request times out, its outcome may be uncertain. Read the affected records first. Replaying an old revision is rejected; do not generate new IDs and blindly repeat a possibly committed action. Read-only tool annotations permit clients to retry reads; action tools are not advertised as idempotent.
- Dates mean **Asia/Kuala_Lumpur**. Meal record IDs equal their date. Skincare day IDs equal `skin:YYYY-MM-DD`.
- Photo/receipt upload, OCR screenshots, binary download, browser notifications, backup-file transfer, and Google Sheets migration stay in the website. The connector reads their metadata but does not expose arbitrary Drive access. Removing photo metadata keeps its Drive original.

## Interactive MCP Apps panel

The server registers a `ui://my-space/workspace.html` resource with MIME type `text/html;profile=mcp-app` and links it from `myspace_read` using `_meta.ui.resourceUri`. It bundles the official `App` SDK into one HTML resource. The panel communicates through the host's `app.callServerTool`, never direct requests or an embedded bearer key. CSP declares no external connection/resource domains. Stored text is rendered as text, not HTML.

Supported hosts can browse records and open an explicit JSON editor with a field guide. Generic collection changes require checking **Apply this change**. Managed ledger/legacy financial records are view-only in this generic panel; use the typed finance tools through your agent to correct them. A stale panel receives `CONFLICT` and must refresh. Hermes tool access does not depend on rendering this panel; Hermes visual MCP Apps support varies by version/client.

## Development and verification

```bash
npm ci
npm run build:mcp-app
npx tsc -p worker/tsconfig.json --noEmit
npx tsc -p mcp-app/tsconfig.json --noEmit
npm test
npm run test:mcp-app
npm run build
cd worker && npx wrangler deploy --dry-run
```

Tests execute the actual Worker SQL against isolated in-memory SQLite and use the official MCP HTTP/stdio clients. They verify authentication, protocol discovery, schemas/resources, CRUD, revision conflicts, atomic failure, dependency deletion, habit/routine history, salary boundaries, and shared portfolio calculations. The browser check uses the official `AppBridge` to verify host-forwarded create/edit/delete, schema discovery, safe text rendering, and 360/390/768/1100px layouts. No production records are modified by these checks.

The generated `worker/src/mcp/app-html.ts` is ignored; `build:mcp-app` recreates it before tests/build/deployment. The Worker imports pure model validators/calculators shared with the frontend. Its type-check includes DOM/Vite declarations because those shared modules also contain browser helpers; the MCP runtime does not call those helpers.
