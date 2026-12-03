import { useRef, useState } from "react";
import {
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  LockKeyhole,
  Pencil,
  Plus,
  RefreshCw,
  Upload,
} from "lucide-react";
import { Dialog } from "../workspace/Dialog";
import { safeUrl, uid } from "../workspace/model";
import {
  Card,
  Delete,
  Empty,
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../workspace/ui";
import { useVault } from "./useVault";
import type { VaultEntry } from "./crypto";
type Vault = ReturnType<typeof useVault>;
export default function LoginVault({
  cloudEnabled,
}: {
  cloudEnabled: boolean;
}) {
  const vault = useVault(cloudEnabled);
  const [cloudOnly, setCloudOnly] = useState(false);
  const importRef = useRef<HTMLInputElement>(null);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Card
        compact
        title="Login Vault"
        subtitle="Keep passwords, usernames, and login notes together."
      >
        <div className="flex flex-wrap gap-2">
          {vault.session && (
            <>
              <button
                className={secondaryClass}
                disabled={vault.busy}
                onClick={() => vault.lock()}
              >
                <LockKeyhole className="h-4 w-4" />
                Lock vault
              </button>
              {cloudEnabled && (
                <button
                  className={secondaryClass}
                  disabled={vault.busy}
                  onClick={() => void vault.sync()}
                >
                  <RefreshCw className="h-4 w-4" />
                  Sync vault
                </button>
              )}
            </>
          )}
          <button className={secondaryClass} onClick={vault.exportEncrypted}>
            <Download className="h-4 w-4" />
            Export encrypted backup
          </button>
          <button
            className={secondaryClass}
            disabled={vault.busy}
            onClick={() => importRef.current?.click()}
          >
            <Upload className="h-4 w-4" />
            Import backup
          </button>
          {cloudEnabled && (
            <button
              className={secondaryClass}
              disabled={vault.busy}
              onClick={() => {
                if (
                  confirm(
                    "Load the cloud vault? Export your encrypted local copy first if it has unsynced changes.",
                  )
                ) {
                  vault.lock();
                  setCloudOnly(true);
                }
              }}
            >
              Load cloud version
            </button>
          )}
          <input
            ref={importRef}
            className="hidden"
            type="file"
            accept="application/json,.json"
            aria-label="Import encrypted vault"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                setCloudOnly(false);
                void vault.importEncrypted(file);
              }
              e.target.value = "";
            }}
          />
        </div>
        <p className="mt-3 text-xs text-[#6E6358]">
          {cloudEnabled
            ? "Only encrypted vault data syncs to the cloud. Your master password stays on this device."
            : "Vault data is encrypted on this device. Cloud sync requires the fast backend."}{" "}
          The vault locks after 10 minutes without activity.
        </p>
        {vault.message && (
          <p role="status" className="mt-3 text-sm text-[#356651]">
            {vault.message}
          </p>
        )}
        {vault.error && (
          <p role="alert" className="mt-3 text-sm text-red-700">
            {vault.error}
          </p>
        )}
      </Card>
      {vault.session ? (
        <VaultContents vault={vault} />
      ) : (
        <UnlockVault vault={vault} cloudOnly={cloudOnly} />
      )}
    </div>
  );
}
function UnlockVault({
  vault,
  cloudOnly,
}: {
  vault: Vault;
  cloudOnly: boolean;
}) {
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [create, setCreate] = useState(false);
  const [error, setError] = useState("");
  return (
    <Card
      title={create ? "Create your vault" : "Unlock your vault"}
      subtitle="Use one master password. It cannot be recovered if forgotten."
    >
      <form
        className="max-w-md space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          if (create && password !== confirmPassword) {
            setError("The master passwords do not match.");
            return;
          }
          void vault.unlock(password, create, cloudOnly);
        }}
      >
        <Field label="Master password">
          <input
            aria-label="Master password"
            type="password"
            autoComplete={create ? "new-password" : "current-password"}
            className={inputClass}
            required
            minLength={create ? 10 : undefined}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </Field>
        {create && (
          <Field label="Confirm master password">
            <input
              aria-label="Confirm master password"
              type="password"
              autoComplete="new-password"
              className={inputClass}
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
            />
          </Field>
        )}
        {error && (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={primaryClass} disabled={vault.busy}>
            <KeyRound className="h-4 w-4" />
            {vault.busy ? "Opening…" : create ? "Create vault" : "Unlock vault"}
          </button>
          {!cloudOnly && (
            <button
              type="button"
              disabled={vault.busy}
              className={secondaryClass}
              onClick={() => {
                setCreate(!create);
                setError("");
                setPassword("");
                setConfirmPassword("");
              }}
            >
              {create ? "I already have a vault" : "First time? Create vault"}
            </button>
          )}
        </div>
      </form>
    </Card>
  );
}
function VaultContents({ vault }: { vault: Vault }) {
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<VaultEntry | null>(null);
  const [revealed, setRevealed] = useState<string | null>(null);
  const [showEditPassword, setShowEditPassword] = useState(false);
  const [notice, setNotice] = useState("");
  const [editError, setEditError] = useState("");
  const entries = vault.session!.entries;
  const filtered = entries
    .filter((entry) =>
      `${entry.title} ${entry.username} ${entry.website}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .sort((a, b) => a.title.localeCompare(b.title));
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setNotice("Copied to clipboard.");
    } catch {
      setNotice(
        "Clipboard access is unavailable. Reveal the field and copy it manually.",
      );
    }
  }
  function open(entry: VaultEntry) {
    setEditor({ ...entry });
    setEditError("");
    setShowEditPassword(false);
  }
  return (
    <>
      <div className="flex flex-wrap gap-2">
        <input
          className={`${inputClass} min-w-0 flex-1`}
          aria-label="Search logins"
          placeholder="Search services or usernames…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <button
          className={primaryClass}
          disabled={vault.busy}
          onClick={() =>
            open({
              id: uid(),
              title: "",
              username: "",
              password: "",
              website: "",
              notes: "",
              updatedAt: new Date().toISOString(),
            })
          }
        >
          <Plus className="h-4 w-4" />
          Add login
        </button>
      </div>
      {notice && (
        <p role="status" className="text-sm text-[#6E6358]">
          {notice}
        </p>
      )}
      {filtered.length ? (
        <div className="grid gap-3 md:grid-cols-2">
          {filtered.map((entry) => (
            <Card
              key={entry.id}
              compact
              title={entry.title}
              action={
                <div className="flex">
                  <button
                    type="button"
                    disabled={vault.busy}
                    aria-label={`Edit ${entry.title}`}
                    className="flex min-h-10 min-w-10 items-center justify-center"
                    onClick={() => open(entry)}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <Delete
                    label={`Delete ${entry.title}`}
                    onClick={() => {
                      if (
                        !vault.busy &&
                        confirm(`Delete login for ${entry.title}?`)
                      )
                        void vault.save(
                          entries.filter((i) => i.id !== entry.id),
                        );
                    }}
                  />
                </div>
              }
            >
              <div className="space-y-3">
                <div>
                  <p className="text-xs font-semibold text-[#6E6358]">
                    Username / email
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="min-w-0 flex-1 break-all text-sm">
                      {entry.username || "—"}
                    </span>
                    <button
                      aria-label={`Copy username for ${entry.title}`}
                      className="min-h-10 min-w-10"
                      onClick={() => void copy(entry.username)}
                    >
                      <Copy className="mx-auto h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div>
                  <p className="text-xs font-semibold text-[#6E6358]">
                    Password
                  </p>
                  <div className="flex min-w-0 items-center gap-1">
                    <input
                      aria-label={`Password for ${entry.title}`}
                      className={`${inputClass} min-w-0 flex-1`}
                      readOnly
                      type={revealed === entry.id ? "text" : "password"}
                      value={entry.password}
                      autoComplete="off"
                    />
                    <button
                      aria-label={`${revealed === entry.id ? "Hide" : "Show"} password for ${entry.title}`}
                      className="min-h-10 min-w-10"
                      onClick={() =>
                        setRevealed(revealed === entry.id ? null : entry.id)
                      }
                    >
                      {revealed === entry.id ? (
                        <EyeOff className="mx-auto h-4 w-4" />
                      ) : (
                        <Eye className="mx-auto h-4 w-4" />
                      )}
                    </button>
                    <button
                      aria-label={`Copy password for ${entry.title}`}
                      className="min-h-10 min-w-10"
                      onClick={() => void copy(entry.password)}
                    >
                      <Copy className="mx-auto h-4 w-4" />
                    </button>
                  </div>
                </div>
                {safeUrl(entry.website) && (
                  <a
                    href={safeUrl(entry.website)!}
                    className="block break-all text-xs font-semibold text-[#D95D39]"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {entry.website}
                  </a>
                )}
                {entry.notes && (
                  <p className="whitespace-pre-wrap break-words text-sm text-[#6E6358]">
                    {entry.notes}
                  </p>
                )}
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Empty compact>
          {query
            ? "No matching logins."
            : "Your vault is empty. Add your first login."}
        </Empty>
      )}
      {editor && (
        <Dialog
          title={
            entries.some((e) => e.id === editor.id) ? "Edit login" : "Add login"
          }
          onClose={() => setEditor(null)}
        >
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!editor.title.trim()) {
                setEditError("Enter a service name.");
                return;
              }
              if (editor.website && !safeUrl(editor.website)) {
                setEditError(
                  "Enter a full http:// or https:// website address.",
                );
                return;
              }
              const entry = {
                ...editor,
                title: editor.title.trim(),
                updatedAt: new Date().toISOString(),
              };
              void vault
                .save([...entries.filter((i) => i.id !== entry.id), entry])
                .then((saved) => {
                  if (saved) setEditor(null);
                });
            }}
          >
            <Field label="Service / account name">
              <input
                aria-label="Service / account name"
                className={inputClass}
                required
                maxLength={200}
                value={editor.title}
                onChange={(e) =>
                  setEditor({ ...editor, title: e.target.value })
                }
              />
            </Field>
            <Field label="Username / email">
              <input
                aria-label="Username / email"
                className={inputClass}
                maxLength={1000}
                autoComplete="off"
                value={editor.username}
                onChange={(e) =>
                  setEditor({ ...editor, username: e.target.value })
                }
              />
            </Field>
            <Field label="Password">
              <div className="flex gap-1">
                <input
                  aria-label="Login password"
                  className={inputClass}
                  type={showEditPassword ? "text" : "password"}
                  maxLength={2000}
                  autoComplete="new-password"
                  value={editor.password}
                  onChange={(e) =>
                    setEditor({ ...editor, password: e.target.value })
                  }
                />
                <button
                  type="button"
                  className="min-h-10 min-w-10"
                  aria-label="Toggle login password visibility"
                  onClick={() => setShowEditPassword(!showEditPassword)}
                >
                  {showEditPassword ? (
                    <EyeOff className="mx-auto h-4 w-4" />
                  ) : (
                    <Eye className="mx-auto h-4 w-4" />
                  )}
                </button>
              </div>
            </Field>
            <Field label="Website">
              <input
                aria-label="Login website"
                type="url"
                className={inputClass}
                value={editor.website}
                onChange={(e) =>
                  setEditor({ ...editor, website: e.target.value })
                }
                placeholder="https://…"
              />
            </Field>
            <Field label="Notes">
              <textarea
                aria-label="Login notes"
                rows={3}
                className={inputClass}
                maxLength={10000}
                value={editor.notes}
                onChange={(e) =>
                  setEditor({ ...editor, notes: e.target.value })
                }
              />
            </Field>
            {editError && (
              <p role="alert" className="text-sm text-red-700">
                {editError}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="submit"
                className={primaryClass}
                disabled={vault.busy}
              >
                {vault.busy ? "Saving…" : "Save login"}
              </button>
              <button
                type="button"
                className={secondaryClass}
                disabled={vault.busy}
                onClick={() => setEditor(null)}
              >
                Cancel
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
