import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { mcpFixture } from "./mcp-fixture.mjs";

test("real stdio subprocess bridge forwards SDK discovery, reads and MCP Apps resources over HTTP", async () => {
  const f = mcpFixture();
  f.seed();
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = Buffer.concat(chunks);
      const response = await f.request(
        new Request(`http://127.0.0.1${req.url}`, {
          method: req.method,
          headers: req.headers,
          ...(body.length ? { body } : {}),
        }),
      );
      res.writeHead(response.status, Object.fromEntries(response.headers));
      res.end(Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500);
      res.end();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const client = new Client({ name: "stdio-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ["scripts/mcp-stdio-bridge.mjs"],
    env: {
      ...process.env,
      MYSPACE_MCP_URL: `http://127.0.0.1:${server.address().port}/mcp`,
      MYSPACE_MCP_KEY: f.env.MCP_API_KEY,
    },
    stderr: "pipe",
  });
  try {
    await client.connect(transport);
    assert.equal((await client.listTools()).tools.length, 3);
    const result = await client.callTool({
      name: "myspace_read",
      arguments: { view: "collection", collection: "expenses" },
    });
    assert.equal(result.structuredContent.total, 0);
    const resource = await client.readResource({
      uri: "ui://my-space/workspace.html",
    });
    assert.match(resource.contents[0].text, /My Space/);
  } finally {
    await client.close();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    f.db.close();
  }
});
