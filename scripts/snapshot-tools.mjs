// Refresh src/tools-snapshot.json from the hosted server:
//   npm run snapshot
// The bridge serves this list only when the hosted server can't be reached (see src/proxy.ts),
// so clients and directory inspectors still see the tools. Rerun it whenever the server's tools change.
import { writeFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = process.env.PAPERPEEL_MCP_URL ?? "https://www.paperpeel.com/mcp";
const client = new Client({ name: "paperpeel-mcp-snapshot", version: "1" });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
const { tools } = await client.listTools();
await client.close();
if (!tools.length) throw new Error(`no tools from ${url}`);
const out = new URL("../src/tools-snapshot.json", import.meta.url);
writeFileSync(out, JSON.stringify({ source: url, tools }, null, 2) + "\n");
console.log(`wrote ${tools.length} tools: ${tools.map((t) => t.name).join(", ")}`);
