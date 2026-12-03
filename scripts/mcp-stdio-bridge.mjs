import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  ListToolsRequestSchema,
  CallToolRequestSchema,
  ListResourcesRequestSchema,
  ReadResourceRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
const url = process.env.MYSPACE_MCP_URL;
const key = process.env.MYSPACE_MCP_KEY;
if (!url || !key) {
  console.error(
    "Set MYSPACE_MCP_URL to your Worker /mcp URL and MYSPACE_MCP_KEY to its private connection key.",
  );
  process.exit(1);
}
const endpoint = new URL(url);
if (
  endpoint.protocol !== "https:" &&
  !["localhost", "127.0.0.1", "[::1]"].includes(endpoint.hostname)
) {
  console.error(
    "Use HTTPS for a remote MCP endpoint. HTTP is allowed only for local testing.",
  );
  process.exit(1);
}
const remote = new Client({ name: "myspace-stdio-bridge", version: "1.0.0" });
const local = new Server(
  { name: "My Space", version: "1.0.0" },
  { capabilities: { tools: {}, resources: {} } },
);
try {
  await remote.connect(
    new StreamableHTTPClientTransport(endpoint, {
      requestInit: { headers: { Authorization: `Bearer ${key}` } },
    }),
  );
  local.setRequestHandler(ListToolsRequestSchema, (r) =>
    remote.listTools(r.params),
  );
  local.setRequestHandler(CallToolRequestSchema, (r) =>
    remote.callTool(r.params),
  );
  local.setRequestHandler(ListResourcesRequestSchema, (r) =>
    remote.listResources(r.params),
  );
  local.setRequestHandler(ReadResourceRequestSchema, (r) =>
    remote.readResource(r.params),
  );
  await local.connect(new StdioServerTransport());
} catch {
  console.error(
    "Could not connect to My Space. Check the MCP URL, connection key and Worker deployment.",
  );
  await remote.close();
  process.exit(1);
}
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  await Promise.allSettled([local.close(), remote.close()]);
}
process.on("SIGINT", () => {
  void close().then(() => process.exit(0));
});
process.on("SIGTERM", () => {
  void close().then(() => process.exit(0));
});
process.stdin.on("end", () => {
  void close();
});
