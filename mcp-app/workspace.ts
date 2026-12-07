import { App } from "@modelcontextprotocol/ext-apps";

const app = new App({ name: "My Space panel", version: "1.1.0" });
const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T;
let current: Record<string, unknown> = {};
let records: Record<string, unknown>[] = [];
let selected: Record<string, unknown> | null = null;
let revision = "";
let busy = false;
let managedFinance = false;
const selector = $<HTMLSelectElement>("collection");
const status = $("status");
function error(message: string) {
  status.textContent = message;
  status.setAttribute("role", "alert");
}
function unpack(result: {
  structuredContent?: Record<string, unknown>;
  content?: unknown;
  isError?: boolean;
}) {
  const data = result.structuredContent ?? {};
  if (result.isError)
    throw Error(String(data.error || "Could not complete action"));
  return data;
}
async function call(name: string, args: Record<string, unknown>) {
  if (busy) throw Error("Please wait for the current request.");
  busy = true;
  document.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
    b.disabled = true;
  });
  try {
    return unpack(await app.callServerTool({ name, arguments: args }));
  } finally {
    busy = false;
    document.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
      b.disabled = false;
    });
  }
}
function render(data: Record<string, unknown>) {
  current = data;
  managedFinance = !!data.legacyReadOnly || String(data.mutationRoute??"batch") !== "batch";
  $("add").hidden = managedFinance;
  status.removeAttribute("role");
  $("editor").hidden = true;
  $("records").replaceChildren();
  $("summary").replaceChildren();
  if (data.collection) {
    selector.value = String(data.collection);
    revision = String(
      data.store === "journal" ? data.journalRevision : data.workspaceRevision,
    );
    records = (data.records ?? []) as Record<string, unknown>[];
    status.textContent = `${data.total} records · showing ${Number(data.offset) + (records.length ? 1 : 0)}–${Number(data.offset) + records.length}`;
    for (const row of records) {
      const card = document.createElement("button");
      card.className = "record";
      const title = document.createElement("strong");
      title.textContent = String(
        row.name ??
          row.item ??
          row.word ??
          row.title ??
          row.exercise ??
          row.text ??
          row.date ??
          row.dateStr ??
          row.id,
      );
      const detail = document.createElement("span");
      detail.textContent = JSON.stringify(row);
      card.append(title, detail);
      card.addEventListener("click", () => edit(row));
      $("records").append(card);
    }
  } else {
    records = [];
    const pre = document.createElement("pre");
    pre.textContent = JSON.stringify(data, null, 2);
    $("summary").append(pre);
    status.textContent = "Choose a collection to browse or edit records.";
  }
}
function edit(row: Record<string, unknown> | null) {
  selected = row;
  $<HTMLInputElement>("confirm-change").checked = false;
  $("editor").hidden = false;
  $("editor-title").textContent = managedFinance ? "View financial record" : row ? "Edit record" : "Add record";
  $("save").hidden = managedFinance;
  $<HTMLTextAreaElement>("json").readOnly = managedFinance;
  if(managedFinance)status.textContent="Use finance_transactions or finance_ledger through your agent to change this record with the app’s financial rules.";
  $<HTMLTextAreaElement>("json").value = JSON.stringify(
    row ?? {
      id:
        crypto.randomUUID?.() ??
        `mcp-${Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("")}`,
    },
    null,
    2,
  );
  $("delete").hidden = !row || managedFinance;
  $("editor").scrollIntoView?.({ block: "nearest" });
}
async function load(offset = 0) {
  const data = await call("myspace_read", {
    view: "collection",
    collection: selector.value,
    offset,
    limit: 30,
    query: $<HTMLInputElement>("search").value,
  });
  render(data);
}
app.ontoolresult = (result) => {
  try {
    render(unpack(result));
  } catch (e) {
    error(String(e));
  }
};
app.onhostcontextchanged = (context) => {
  if (context.theme) document.documentElement.dataset.theme = context.theme;
};
$("refresh").addEventListener("click", () => {
  void load().catch((e) => error(String(e)));
});
$("search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  void load().catch((e) => error(String(e)));
});
selector.addEventListener("change", () => {
  void load().catch((e) => error(String(e)));
});
$("next").addEventListener("click", () => {
  void load(Number(current.offset ?? 0) + 30).catch((e) => error(String(e)));
});
$("previous").addEventListener("click", () => {
  void load(Math.max(0, Number(current.offset ?? 0) - 30)).catch((e) =>
    error(String(e)),
  );
});
$("add").addEventListener("click", () => {
  if (current.collection !== selector.value) {
    error("Load the collection before adding a record.");
    return;
  }
  edit(null);
});
$("cancel").addEventListener("click", () => {
  $("editor").hidden = true;
});
$("schema").addEventListener("click", () => {
  void call("myspace_catalog", { collection: selector.value })
    .then((data) => {
      $("schema-text").textContent = JSON.stringify(data.collections, null, 2);
      $<HTMLDetailsElement>("schema-details").open = true;
    })
    .catch((e) => error(String(e)));
});
async function mutate(operation: "create" | "update" | "delete") {
  if(managedFinance)throw Error("Use the typed finance actions for this collection.");
  if (current.collection !== selector.value)
    throw Error("Reload the selected collection before changing it.");
  const values =
    operation === "delete"
      ? selected!
      : (JSON.parse($<HTMLTextAreaElement>("json").value) as Record<
          string,
          unknown
        >);
  if (selected && values.id !== selected.id)
    throw Error("Record IDs cannot be edited.");
  if (typeof values.id !== "string" || !values.id)
    throw Error("Supply a stable record ID. Meals use YYYY-MM-DD as ID.");
  const confirmed = $<HTMLInputElement>("confirm-change").checked;
  if (!confirmed)
    throw Error("Check ‘Apply this change’ before saving or deleting.");
  const data = await call("myspace_action", {
    operation: "batch",
    expectedRevision: revision,
    changes: [
      {
        collection: selector.value,
        operation,
        id: values.id,
        ...(operation === "delete" ? {} : { values }),
      },
    ],
  });
  $<HTMLInputElement>("confirm-change").checked = false;
  status.textContent = data.success ? "Saved. Refreshing…" : "Could not save";
  await load(Number(current.offset ?? 0));
}
$("save").addEventListener("click", () => {
  void mutate(selected ? "update" : "create").catch((e) => error(String(e)));
});
$("delete").addEventListener("click", () => {
  void mutate("delete").catch((e) => error(String(e)));
});
// Handlers are installed before connecting, so initial streamed results are not lost.
app
  .connect()
  .catch((e) => error(`Could not connect to the MCP host: ${String(e)}`));
