import { useState } from "react";
import {
  Copy,
  Eye,
  EyeOff,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { Dialog } from "../workspace/Dialog";
import { safeUrl, uid } from "../workspace/model";
import {
  Card,
  Delete,
  Field,
  inputClass,
  primaryClass,
  secondaryClass,
} from "../workspace/ui";
import { useVault } from "./useVault";
import type { VaultEntry } from "./crypto";
import { acceptLink, privateLink } from "./link";
import { useSharedLogins } from "./useSharedLogins";
type Vault = ReturnType<typeof useVault>;
const VIEW = "login-vault.view";
export default function LoginVault({ cloudEnabled }: { cloudEnabled: boolean }) {
  const [old, setOld] = useState(() => sessionStorage.getItem(VIEW) === "old");
  function show(next: boolean) {
    sessionStorage.setItem(VIEW, next ? "old" : "shared");
    setOld(next);
  }
  return (
    <div className="space-y-6">
      {old ? <PreviousVault cloudEnabled={cloudEnabled} /> : <SharedLogins />}
      <div className="mx-auto max-w-4xl">
        <button type="button" className="min-h-10 text-base font-medium text-[#6E6358] underline underline-offset-4"
          onClick={() => show(!old)}>
          {old ? "Back to my logins" : "Open old vault"}
        </button>
      </div>
    </div>
  );
}

function SharedLogins() {
  const shared = useSharedLogins();
  const [copied, setCopied] = useState("");
  async function copyLink() {
    const link = privateLink(shared.key);
    try {
      await navigator.clipboard.writeText(link);
      setCopied("Link copied. Open it on your other device.");
    } catch {
      setCopied(link);
    }
  }
  return (
    <div className="mx-auto max-w-4xl space-y-5 [&_label]:text-base [&_input]:text-base [&_button]:text-base">
      <h2 className="sr-only lg:hidden">Login Vault</h2>
      {shared.error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700">{shared.error}</p>}
      {!shared.key || shared.badLink ? <LinkForm /> : shared.list ? (
        <>
          <VaultContents entries={shared.list.entries} busy={shared.busy} save={shared.save} />
          <div className="space-y-2 border-t border-[#E7DDD0] pt-4">
            <button type="button" className={secondaryClass} onClick={() => void copyLink()}>
              <Copy className="h-4 w-4" /> Copy link for another device
            </button>
            <p className="text-sm text-[#6E6358]">Anyone with this link can see your logins.</p>
            {copied && <p role="status" className="break-all text-sm text-[#6E6358]">{copied}</p>}
          </div>
        </>
      ) : shared.error ? (
        <button type="button" className={primaryClass} disabled={shared.busy} onClick={() => void shared.load()}>Try again</button>
      ) : <p role="status">Loading your logins…</p>}
    </div>
  );
}

function LinkForm() {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  return (
    <Card title="Open your logins on this device">
      <p className="mb-4 text-base text-[#6E6358]">Open your private link here, or paste it below. You only do this once per device.</p>
      <form className="max-w-md space-y-4" onSubmit={(e) => {
        e.preventDefault();
        try {
          setError(acceptLink(text) ? "" : "That link is incomplete. Copy the whole link and try again.");
        } catch {
          setError("Allow browser storage for this site, then try again.");
        }
      }}>
        <Field label="Private link">
          <input aria-label="Private link" className={inputClass} required autoComplete="off" autoCapitalize="none"
            spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} />
        </Field>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <button type="submit" className={primaryClass}>Show my logins</button>
      </form>
    </Card>
  );
}

function PreviousVault({cloudEnabled}:{cloudEnabled:boolean}) {
  const vault = useVault(cloudEnabled || Boolean(import.meta.env.VITE_API_URL));
  const [showBrowser, setShowBrowser] = useState(false);
  const [connect, setConnect] = useState(false);
  const browserOnly = vault.needsConnection || (showBrowser && !!vault.browserList);
  return <div className="mx-auto max-w-4xl space-y-5 [&_label]:text-base [&_input]:text-base [&_button]:text-base">
    <h2 className="sr-only lg:hidden">Login Vault</h2>
    {vault.error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-base text-red-700">{vault.error}</p>}
    {vault.session && /another device/i.test(vault.error) &&
      <button type="button" className={secondaryClass} disabled={vault.busy} onClick={() => void vault.loadLatest()}>Use latest saved list</button>}
    {vault.session && vault.browserList &&
      <button type="button" className={secondaryClass} disabled={vault.busy} onClick={() => setShowBrowser(!showBrowser)}>
        {browserOnly ? "Open connected vault" : "Open browser-only logins"}
      </button>}
    {vault.opening ? <p role="status">Loading your logins…</p> : browserOnly ? <>
      <VaultContents key="browser" entries={vault.browserList?.entries ?? []} busy={vault.busy} save={vault.saveBrowserList} browserOnly />
      {vault.needsConnection && (
        <div className="space-y-3 border-t border-[#E7DDD0] pt-3">
          <button type="button" className="min-h-10 font-medium text-[#6E6358] underline underline-offset-4"
            aria-expanded={connect} disabled={vault.busy} onClick={() => setConnect(!connect)}>
            {connect ? "Cancel connection" : "Connect previous vault"}
          </button>
          {connect && <ConnectExisting vault={vault} />}
        </div>
      )}
    </> : vault.session ?
      <VaultContents key="connected" entries={vault.session.entries} busy={vault.busy} save={vault.save} /> :
      <button type="button" className={primaryClass} disabled={vault.busy} onClick={() => void vault.retryOpen()}>Try again</button>}
  </div>;
}
function ConnectExisting({vault}:{vault:Vault}) {
  const [password,setPassword]=useState("");
  return <Card title="Connect previous vault">
    <p className="mb-4 text-base text-[#6E6358]">If you set a vault password, enter it once to open that list. Browser-only logins stay separate.</p>
    <form className="max-w-md space-y-4 [&_label]:text-base [&_input]:text-base [&_button]:text-base" onSubmit={e=>{e.preventDefault();void vault.unlock(password,false);}}>
      <Field label="Existing vault password"><input aria-label="Existing vault password" type="password" autoComplete="current-password" className={inputClass} required value={password} onChange={e=>setPassword(e.target.value)} /></Field>
      <button type="submit" className={primaryClass} disabled={vault.busy}>{vault.busy?"Connecting…":"Keep my saved logins"}</button>
    </form>
  </Card>;
}
const blankLogin: VaultEntry = {
  id: "", title: "", username: "", password: "", website: "", notes: "", updatedAt: "",
};

function VaultContents({ entries, busy, save, browserOnly = false }: Pick<Vault, "busy" | "save"> & {
  entries: VaultEntry[];
  browserOnly?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState(blankLogin);
  const [editing, setEditing] = useState<VaultEntry | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(() => new Set());
  const [notice, setNotice] = useState("");
  const filtered = entries
    .filter((entry) =>
      `${entry.title} ${entry.username} ${entry.website}`
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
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
  async function submit(login: VaultEntry) {
    const entry = {
      ...login,
      id: login.id || uid(),
      title: login.title.trim(),
      updatedAt: new Date().toISOString(),
    };
    const saved = await save([...entries.filter((item) => item.id !== entry.id), entry]);
    if (saved) {
      if (login.id) setEditing(null);
      else setDraft(blankLogin);
      setQuery("");
      setNotice(login.id ? "Login updated." : "Login saved.");
    }
    return saved;
  }
  return (
    <>
      <section className="clay-card space-y-3 rounded-2xl p-4 sm:p-5">
        <LoginForm editor={draft} setEditor={setDraft} busy={busy} submit={submit} />
        {browserOnly && (
          <p className="text-sm text-[#6E6358]">
            <strong>Saved only in this browser</strong>. Anyone using this profile can view logins. Clearing site data deletes them.
          </p>
        )}
      </section>
      {entries.length > 0 && (
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-display font-semibold text-[#3A3330]">Saved logins ({entries.length})</h2>
          <div className="relative ml-auto w-full sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6E6358]" />
            <input
              className={inputClass + " pl-10"}
              type="search"
              aria-label="Search logins"
              placeholder="Search logins"
              value={query}
              onChange={(e) => { setQuery(e.target.value); setNotice(""); }}
            />
          </div>
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm text-[#6E6358]">
          {notice}
        </p>
      )}
      {filtered.length ? (
        <div className="grid gap-3 md:grid-cols-2 [&_h2]:[overflow-wrap:anywhere]">
          {filtered.map((entry) => (
            <Card
              key={entry.id}
              compact
              title={entry.title}
              action={
                <div className="flex">
                  <button
                    type="button"
                    disabled={busy}
                    aria-label={`Edit ${entry.title}`}
                    className="flex min-h-10 min-w-10 items-center justify-center"
                    onClick={() => setEditing(entry)}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <Delete
                    label={`Delete ${entry.title}`}
                    onClick={() => {
                      if (
                        !busy &&
                        confirm(`Delete login for ${entry.title}?`)
                      )
                        void save(entries.filter((i) => i.id !== entry.id)).then((ok) => {
                          if (ok) { setNotice("Login deleted."); setQuery(""); }
                        });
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
                    <span className="min-w-0 flex-1 break-all text-base">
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
                      type={hidden.has(entry.id) ? "password" : "text"}
                      value={entry.password}
                      autoComplete="off"
                    />
                    <button
                      aria-label={`${hidden.has(entry.id) ? "Show" : "Hide"} password for ${entry.title}`}
                      className="min-h-10 min-w-10"
                      onClick={() =>
                        setHidden((current) => {
                          const next = new Set(current);
                          if (next.has(entry.id)) next.delete(entry.id);
                          else next.add(entry.id);
                          return next;
                        })
                      }
                    >
                      {hidden.has(entry.id) ? (
                        <Eye className="mx-auto h-4 w-4" />
                      ) : (
                        <EyeOff className="mx-auto h-4 w-4" />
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
        <p className="text-sm text-[#6E6358]">
          {entries.length ? "No matching logins." : "No saved logins yet."}
        </p>
      )}
      {editing && (
        <Dialog title="Edit login" onClose={() => setEditing(null)}>
          <LoginForm editor={editing} setEditor={setEditing} busy={busy}
            submit={submit} cancel={() => setEditing(null)} />
        </Dialog>
      )}
    </>
  );
}

function LoginForm({ editor, setEditor, busy, submit, cancel }: {
  editor: VaultEntry;
  setEditor: (entry: VaultEntry) => void;
  busy: boolean;
  submit: (entry: VaultEntry) => Promise<boolean>;
  cancel?: () => void;
}) {
  const [show, setShow] = useState(false);
  const [details, setDetails] = useState(!!(editor.website || editor.notes));
  const [error, setError] = useState("");
  return (
    <form
      aria-label={cancel ? "Edit login" : "New login"}
      className="space-y-3"
      onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        if (!editor.title.trim()) {
          setError("Enter a service name.");
          return;
        }
        if (editor.website && !safeUrl(editor.website)) {
          setDetails(true);
          setError("Enter a full http:// or https:// website address.");
          return;
        }
        setError("");
        if (await submit(editor)) {
          setDetails(false);
          setShow(false);
        } else {
          setError("Not saved yet. See the message at the top, then try again.");
        }
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-3">
        <div className={cancel ? "space-y-3" : "grid items-end gap-3 md:grid-cols-[1fr_1fr_1fr_auto]"}>
          <Field label="Service">
            <input aria-label="Service / account name" data-autofocus={cancel ? true : undefined}
              className={inputClass} required maxLength={200} placeholder="e.g. Gmail"
              value={editor.title} onChange={(e) => setEditor({ ...editor, title: e.target.value })} />
          </Field>
          <Field label="Username / email">
            <input aria-label="Username / email" className={inputClass} maxLength={1000}
              autoComplete="off" autoCapitalize="none" spellCheck={false}
              value={editor.username} onChange={(e) => setEditor({ ...editor, username: e.target.value })} />
          </Field>
          <div className="relative min-w-0">
            <Field label="Password">
              <input aria-label="Login password" className={inputClass + " pr-12"}
                type={show ? "text" : "password"} maxLength={2000}
                autoComplete="new-password" autoCapitalize="none" spellCheck={false}
                value={editor.password} onChange={(e) => setEditor({ ...editor, password: e.target.value })} />
            </Field>
            <button type="button" className="absolute bottom-0 right-0 grid h-11 w-11 place-items-center"
              aria-label={show ? "Hide login password" : "Show login password"} onClick={() => setShow(!show)}>
              {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
          {!cancel && (
            <button type="submit" className={primaryClass}>
              <Plus className="h-4 w-4" /> Add login
            </button>
          )}
        </div>
        <button type="button" className="font-medium text-[#6E6358] underline underline-offset-4"
          aria-expanded={details} onClick={() => setDetails(!details)}>
          {details ? "Hide website and notes" : "Website and notes"}
        </button>
        {details && (
          <div className="space-y-3">
            <Field label="Website">
              <input aria-label="Login website" type="url" className={inputClass}
                value={editor.website} placeholder="https://…"
                onChange={(e) => setEditor({ ...editor, website: e.target.value })} />
            </Field>
            <Field label="Notes">
              <textarea aria-label="Login notes" rows={3} className={inputClass} maxLength={10000}
                value={editor.notes} onChange={(e) => setEditor({ ...editor, notes: e.target.value })} />
            </Field>
          </div>
        )}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {cancel && (
          <div className="flex gap-2">
            <button type="submit" className={primaryClass}>{busy ? "Saving…" : "Save login"}</button>
            <button type="button" className={secondaryClass} onClick={cancel}>Cancel</button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
