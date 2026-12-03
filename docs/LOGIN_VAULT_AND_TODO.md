# Login Vault and Todo lists

## Todo

Personal is now labelled **Todo** and lives in the **Brain dump** navigation section. Existing `#personal` links and stored item kinds still work. Its four lists are Todo list, Shopping wishlist, Groceries, and Watch & read.

Every item has Edit, higher-priority (up), lower-priority (down), and Delete controls. Edit changes its text and, for a task, its due date. Wishlist editing also allows correcting its saved date, which controls the existing 30-day review/archive behavior. Completion, filters, and history continue to work.

Priority 1 is the first item in the current filtered list. Arrows exchange the item with the visible neighbor, without changing the other lists. Completed/archived items retain their places in the full list. The stored optional numeric `priority` survives normal cloud sync and three-way merges. Existing items without it retain their original order. Newly added unranked items follow ranked items. Reordering also updates physical array order so legacy Apps Script table round-trips retain that order even without a new priority column. MCP's `tasks` collection accepts the optional `priority` field.

## Login Vault

Use **Login Vault → First time? Create vault** and choose a master password (at least 10 characters). On another device, open Login Vault and unlock with the same master password. No photo key, agent key, Google login, or Apps Script redeployment is involved.

Each login stores service/account name, username/email, password, website, notes, and an updated timestamp. Add, edit, delete, search, show/hide password, and copy username/password are available in the UI. Passwords are masked initially. Only full HTTP(S) website links can be opened.

The master password cannot be recovered. The vault locks on leaving its page or after ten minutes without activity. A late save response cannot reopen a locked vault. Master passwords, encryption keys and unlocked entries stay in memory; the component clears its session when locked/unmounted. Copied passwords stay on the user's clipboard until replaced.

### Storage and sync

- All record fields, including titles and usernames, are encrypted in the browser with **AES-256-GCM**, fresh 96-bit IVs, and a fixed versioned authenticated-data label.
- **PBKDF2-HMAC-SHA256, 310,000 iterations**, with a random 128-bit salt derives 512 bits: one half is the non-extractable encryption key; the other is the separate cloud access token. The master password is never sent to the server.
- Browser cache: `localStorage["login-vault.encrypted.v1"]`, containing only the encrypted envelope, cloud revision and pending-sync marker.
- Fast backend: a separate `kv_state` row named **`login-vault`** in the existing Turso database. It contains the encrypted envelope and a SHA-256 verifier of the access token. It is not included in `getAll`, planner exports, Google Sheet imports, or MCP reads.
- `/vault` GET returns initialization/salt/rounds/revision metadata. POST read/save requires the derived token. Writes use an exact expected revision and conditional SQL update, including first creation, to prevent stale devices overwriting newer data. The existing origin checks apply.
- The first vault creation initializes this single-owner backend. The new endpoint does not introduce a separate account system or change the planner's existing access policy. HTTPS remains required for the browser's cryptography and clipboard APIs.
- On the Apps Script-only fallback, the vault remains encrypted on that device; fast-backend cloud sync is not available. No plaintext vault data is written to Google Sheets or Drive.

### Offline work, conflicts and backups

An existing encrypted local copy can be unlocked offline. Changes save encrypted locally before cloud upload. If upload fails, the page retains the local copy and exposes Sync vault. A conflicting save is rejected rather than overwriting the other device's version.

Use **Export encrypted backup** before resolving a conflict. **Load cloud version** asks for confirmation, locks the local session, and requires the master password again. The local cache is replaced only after a successful authenticated read and decryption.

The vault uses its **own encrypted JSON backup**, separate from the planner's normal backup. Export works while locked. Import changes only the encrypted device copy after confirmation; it does not overwrite the cloud automatically. Unlock the import using its original master password, then sync if its cloud revision still matches. A backup from a different vault can be opened locally, but cannot replace another cloud vault protected by different credentials.

## Verification

`npm test` includes actual Web Crypto encryption/tamper/wrong-password checks, isolated SQLite endpoint authentication/CAS checks, plaintext-exclusion assertions, and priority merge tests. `npm run test:vault-todo` exercises editing/reordering all four lists, reload persistence, encrypted login CRUD, masking/reveal, wrong-password rejection, an independent second browser context, deletion conflicts, offline reload/edit/reconnect, late-save inactivity locking, and 360/390/768/1280px layouts. All data is synthetic; production credentials are never used.
