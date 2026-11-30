// stdio entry point: `npx paperpeel-mcp`, or `claude mcp add paperpeel -- npx -y paperpeel-mcp`.
// Clients that support remote servers can skip this and use https://www.paperpeel.com/mcp directly.
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createProxyServer } from "./proxy";

async function main() {
  const server = createProxyServer();
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  // stdout is the protocol channel: diagnostics go to stderr.
  console.error("[paperpeel-mcp]", err);
  process.exit(1);
});
