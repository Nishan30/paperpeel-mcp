import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { z } from "zod";
import { createProxyServer, INSTRUCTIONS, SNAPSHOT_TOOLS } from "./proxy";

/** A stand-in for the hosted server: one tool, and a counter of connections. */
function fakeRemote() {
  const state = { connections: 0, failNext: false };
  const upstream = () => {
    state.connections++;
    const remote = new McpServer({ name: "paperpeel", version: "x" });
    remote.registerTool("paper_outline", { description: "outline", inputSchema: { arxivId: z.string() } }, async ({ arxivId }) => {
      if (state.failNext) {
        state.failNext = false;
        throw new Error("upstream hiccup");
      }
      return { content: [{ type: "text" as const, text: `outline of ${arxivId}` }] };
    });
    const [a, b] = InMemoryTransport.createLinkedPair();
    void remote.connect(a);
    return b;
  };
  return { state, upstream };
}

async function connectThroughProxy(upstream: () => InMemoryTransport) {
  const proxy = createProxyServer({ upstream });
  const client = new Client({ name: "stdio-client", version: "1" });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await Promise.all([proxy.connect(a), client.connect(b)]);
  return client;
}

describe("paperpeel-mcp stdio proxy", () => {
  it("connects upstream lazily, then lists and forwards the remote tools", async () => {
    const remote = fakeRemote();
    const client = await connectThroughProxy(remote.upstream);
    expect(remote.state.connections).toBe(0);
    expect(client.getInstructions()).toBe(INSTRUCTIONS);
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["paper_outline"]);
    const r = await client.callTool({ name: "paper_outline", arguments: { arxivId: "1706.03762" } });
    expect((r.content as { text: string }[])[0].text).toBe("outline of 1706.03762");
    expect(remote.state.connections).toBe(1);
  });

  it("lists the bundled snapshot of tools when the remote can't be reached, so inspectors still see them", async () => {
    const client = await connectThroughProxy(() => {
      throw new Error("403 Just a moment...");
    });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(SNAPSHOT_TOOLS.map((t) => t.name));
    expect(tools.length).toBeGreaterThanOrEqual(9);
    expect(tools.map((t) => t.name)).toContain("paper_outline");
  });

  it("still prefers the live list over the snapshot", async () => {
    const remote = fakeRemote();
    const client = await connectThroughProxy(remote.upstream);
    expect((await client.listTools()).tools.map((t) => t.name)).toEqual(["paper_outline"]);
  });

  it("returns a readable error instead of crashing when the remote can't be reached", async () => {
    const client = await connectThroughProxy(() => {
      throw new Error("ENOTFOUND www.paperpeel.com");
    });
    const r = await client.callTool({ name: "paper_outline", arguments: { arxivId: "1706.03762" } });
    expect(r.isError).toBe(true);
    expect((r.content as { text: string }[])[0].text).toContain("Couldn't reach PaperPeel");
  });
});
