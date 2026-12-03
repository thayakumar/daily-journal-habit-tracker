# Connect My Space to Hermes

My Space exposes **Streamable HTTP MCP** at:

**`https://my-space-api.thayananthkumaresan.workers.dev/mcp`**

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
| `myspace_read` | Read a summary, settings, or a filtered/paginated collection, with current revisions. |
| `myspace_action` | Apply owner CRUD batches or habit/routine/cycle/settings actions using a revision from a prior read. |

Exposed collections:

- Personal: `tasks` (personal, grocery, wishlist, watch and retained legacy kinds).
- Habits: `habits`, `journal_days`, `routines`, `routine_checks`.
- Calendar and mind: `events`, `thoughts`, `ideas`, retained `content`.
- Meals and fitness: `meals`, `workout_sets`.
- Vocabulary: `vocabulary`.
- Finance: `expenses`, `cycles`, `budget_rows`.
- Portfolio: `accounts`, `valuations`, `transfers`, `loans`, `debt_valuations`, `subscriptions`, `goals`, `allocations`.
- Vehicles: `vehicles`, `services`.
- Skincare: `skin_days`, `skin_products`, `skin_habits`, `skin_checks`, `skin_photos` (metadata).

Semantic actions: `habit_check`, `routine_check`, `create_cycle`, `sync_commitments`, `sync_balances`, `settings`. Core settings include workspace name, default salary-cycle start day, and fitness configuration. Retired prayer settings and browser-only preferences are not part of this connector. The encrypted Login Vault is separate from planner data and is not exposed through MCP.

Summary calculations reuse the website's portfolio, salary-cycle, and fitness functions. Values are recorded figures, not live bank or gold-price feeds. Portfolio current valuations do not need a salary-cycle ID; opening/closing snapshots retain the website's cycle rules.

### Example: record an expense

1. Call `myspace_catalog` with `{"collection":"expenses"}`.
2. Call `myspace_read` with `{"view":"collection","collection":"expenses"}`.
3. Take `workspaceRevision` from that read and call:

```json
{
  "operation": "batch",
  "expectedRevision": "REVISION_FROM_READ",
  "changes": [{
    "collection": "expenses",
    "operation": "create",
    "id": "hermes-lunch-20261203-unique-id",
    "values": {
      "date": "2026-12-03",
      "item": "Lunch",
      "amount": 12.50,
      "category": "Food",
      "receiptName": "",
      "receiptUrl": "",
      "createdAt": "2026-12-03T12:00:00+08:00"
    }
  }]
}
```

To edit, use `operation:"update"` and only the fields to change in `values`. To delete, use `operation:"delete"` and omit `values`. Record IDs are immutable. The website assigns expenses to salary cycles by their **date**, not by a separate cycle field.

Use `journalRevision` when modifying `habits` or `journal_days`, or using `habit_check`. All other changes use `workspaceRevision`.

### Dependency and retry rules

- Every write requires an exact current revision. The final SQL update is conditional on that revision, so concurrent writes cannot silently overwrite one another.
- A batch is validated fully and saved as one JSON-state update. It is atomic within **one store**. Do not mix journal and workspace changes in one batch.
- Deletes do **not** silently cascade. Remove or reassign children in the same batch. Examples: vehicle/services; account/valuations/transfers/allocations; skincare day/checks/photo metadata; product/day references; cycle/budget rows/opening-closing snapshots.
- Archiving a skincare product/habit with `active:false` preserves history. Hard deletion requires resolving its references.
- Routine-history changes recalculate `lastDone` and undo links. Use `routine_check` for normal completion/undo. Legacy completions without history require editing `lastDone` explicitly.
- A service-history entry does not silently overwrite current vehicle mileage or next-service targets. Update those vehicle fields explicitly in the same batch.
- Monthly commitments/balances are explicit copies: use `sync_commitments` / `sync_balances` after reviewing a cycle. Account flows explain recorded valuations; they do not create new balances.
- If a request times out, its outcome may be uncertain. Read the affected records first. Replaying an old revision is rejected; do not generate new IDs and blindly repeat a possibly committed action. Read-only tool annotations permit clients to retry reads; action tools are not advertised as idempotent.
- Dates mean **Asia/Kuala_Lumpur**. Meal record IDs equal their date. Skincare day IDs equal `skin:YYYY-MM-DD`.
- Photo/receipt upload, OCR screenshots, binary download, browser notifications, backup-file transfer, and Google Sheets migration stay in the website. The connector reads their metadata but does not expose arbitrary Drive access. Removing photo metadata keeps its Drive original.

## Interactive MCP Apps panel

The server registers a `ui://my-space/workspace.html` resource with MIME type `text/html;profile=mcp-app` and links it from `myspace_read` using `_meta.ui.resourceUri`. It bundles the official `App` SDK into one HTML resource. The panel communicates through the host's `app.callServerTool`, never direct requests or an embedded bearer key. CSP declares no external connection/resource domains. Stored text is rendered as text, not HTML.

Supported hosts can browse records and open an explicit JSON editor with a field guide. Changes require checking **Apply this change**. A stale panel receives `CONFLICT` and must refresh. Hermes tool access does not depend on rendering this panel; Hermes visual MCP Apps support varies by version/client.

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
