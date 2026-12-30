# Login Vault and Todo lists

## Todo

Personal is now labelled **Todo** and lives in the **Brain dump** navigation section. Existing `#personal` links and stored item kinds still work. Its four lists are Todo list, Shopping wishlist, Groceries, and Watch & read.

Every item has Edit, higher-priority (up), lower-priority (down), and Delete controls. Edit changes its text and, for a task, its due date. Wishlist editing also allows correcting its saved date, which controls the existing 30-day review/archive behavior. Completion, filters, and history continue to work.

Priority 1 is the first item in the current filtered list. Arrows exchange the item with the visible neighbor, without changing the other lists. Completed/archived items retain their places in the full list. The stored optional numeric `priority` survives normal cloud sync and three-way merges. Existing items without it retain their original order. Newly added unranked items follow ranked items. Reordering also updates physical array order so legacy Apps Script table round-trips retain that order even without a new priority column. MCP's `tasks` collection accepts the optional `priority` field.

## Shared logins (main Login Vault page)

One list, the same on every device. There is no vault password and no encryption: records are stored as readable JSON in the `shared-logins` row of the Turso database.

Open the private link (`…/#vault-key=<key>`) once on each device. The browser remembers it, and **Copy link for another device** copies it again. Anyone with the link can read and change the list, so treat it like a password. The list needs an internet connection.

`POST /logins` checks the key against `VAULT_LINK_HASH` in `worker/wrangler.toml`, the SHA-256 of a random 256-bit key. The key itself is never committed. To replace a leaked link, generate a new random 32-byte base64url key, put its SHA-256 there and push. Saves use a revision check so devices cannot silently overwrite each other. The row is excluded from `getAll`, planner exports, Sheets and MCP.

Logins from the earlier browser-only list are copied in once per browser; the originals stay in place.

## Old vault (Open old vault)

Enter a service, username and password on the page and select **Add login**. Expand **Website and notes** for optional details. Search by service, username or website. Use the eye icon on an entry to hide or show that password, or the copy button to copy it.

Login Vault opens automatically on a remembered browser. Anyone with access to that browser profile can view the saved logins. Use a private device with a screen lock.

When the app finds an existing encrypted vault without a matching device key, it opens a **separate browser-only list**. Saving here leaves the previous vault untouched. These logins stay in this browser profile and are lost if site data is cleared or the device is lost. They are excluded from cloud sync and planner backups.

If you chose a password for the previous vault, select **Connect previous vault** and enter it once. You can then switch between the connected vault and any saved browser-only logins. The two lists stay separate. An automatically created vault uses a random secret that the server cannot recover. Opening a new list does not recover old logins.

### Storage and sync

- All record fields, including titles and usernames, are encrypted in the browser with **AES-256-GCM**, fresh 96-bit IVs, and a fixed versioned authenticated-data label.
- **PBKDF2-HMAC-SHA256, 310,000 iterations**, with a random 128-bit salt derives 512 bits: one half is the non-extractable encryption key; the other is the separate cloud access token. The master password is never sent to the server.
- Browser-only list and its non-extractable encryption key are stored together in a dedicated IndexedDB record. Saves check the previous revision to prevent stale tabs overwriting newer changes.
- Connected browser cache: `localStorage["login-vault.encrypted.v1"]`, containing only the encrypted envelope, cloud revision and pending-sync marker.
- Fast backend: a separate `kv_state` row named **`login-vault`** in the existing Turso database. It contains the encrypted envelope and a SHA-256 verifier of the access token. It is not included in `getAll`, planner exports, Google Sheet imports, or MCP reads.
- `/vault` GET returns initialization/salt/rounds/revision metadata. POST read/save requires the derived token. Writes use an exact expected revision and conditional SQL update, including first creation, to prevent stale devices overwriting newer data. The existing origin checks apply.
- The first vault creation initializes this single-owner backend. The new endpoint does not introduce a separate account system or change the planner's existing access policy. HTTPS remains required for the browser's cryptography and clipboard APIs.
- On the Apps Script-only fallback, the vault remains encrypted on that device; fast-backend cloud sync is not available. No plaintext vault data is written to Google Sheets or Drive.

### Offline work and conflicts

A remembered browser can open cached logins offline. The connected vault saves changes locally before uploading. If another device has changed the cloud copy, the app keeps the local edits and offers **Use latest saved list**. This replaces the active list with the cloud version and preserves a separate encrypted copy of pending edits.

### Verification

Run `npm test` for encryption, authenticated API, revision and Todo tests. Run `npm run test:vault-todo` for browser checks with synthetic logins, including browser-only storage, offline reload, cloud isolation, optional connection, wrong-password rejection, switching lists, conflicts and responsive layouts.
