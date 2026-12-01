// paperpeel-mcp: a stdio bridge to the hosted PaperPeel MCP server.
//
// The tools live in one place: the hosted server at https://www.paperpeel.com/mcp,
// part of PaperPeel. This package exists for clients that only speak stdio (`claude mcp add paperpeel -- npx -y paperpeel-mcp`, older Claude
// Desktop configs): it lists the remote tools and forwards every call. New
// tools reach npm users without a new release.
//
// The upstream connection is made on first use and remade after a failure, so
// a network blip at startup never leaves the client with a dead server.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import type { Transport } from "@modelcontextprotocol/sdk/shared/transport.js";
import { CallToolRequestSchema, ListToolsRequestSchema, type Tool } from "@modelcontextprotocol/sdk/types.js";
import snapshot from "./tools-snapshot.json";

export const VERSION = "0.2.2";
export const DEFAULT_URL = "https://www.paperpeel.com/mcp";

// Sent before the upstream is reached, so it is kept here as well. Mirrors the
// hosted server's own instructions.
export const INSTRUCTIONS = `PaperPeel reads arXiv papers for you as clean Markdown with LaTeX math.
To save tokens: call paper_outline first (~1,000 tokens: abstract, plain-English brief, sections with sizes, figures), then read_paper with a section for just the part you need. References are left out of read_paper; use get_references (resolved titles, years, arXiv ids, TL;DRs) and follow a citation with read_paper on its arXiv id.
Use get_figure to see a figure, get_notation for what each symbol means, get_reproduction_card for the experimental setup, trending_papers for what's popular this week, related_papers and search_arxiv to find more.`;

/** The hosted server's tool list, captured by `npm run snapshot`. Served only when the server can't be reached. */
export const SNAPSHOT_TOOLS = (snapshot as unknown as { tools: Tool[] }).tools;

export type ProxyOptions = {
  url?: string;
  /** Tests inject an in-memory transport; production uses Streamable HTTP. */
  upstream?: () => Transport;
  /** Tool list to fall back to when upstream is unreachable (defaults to SNAPSHOT_TOOLS). */
  snapshot?: Tool[];
};

export function createProxyServer(opts: ProxyOptions = {}): Server {
  const url = opts.url ?? process.env.PAPERPEEL_MCP_URL ?? DEFAULT_URL;
  const makeTransport = opts.upstream ?? (() => new StreamableHTTPClientTransport(new URL(url)));

  let client: Promise<Client> | null = null;
  const upstream = (): Promise<Client> => {
    client ??= (async () => {
      const c = new Client({ name: "paperpeel-mcp-stdio", version: VERSION });
      await c.connect(makeTransport());
      return c;
    })().catch((err) => {
      client = null; // retry on the next call
      throw err;
    });
    return client;
  };
  const withRetry = async <T>(fn: (c: Client) => Promise<T>): Promise<T> => {
    try {
      return await fn(await upstream());
    } catch {
      client = null;
      return fn(await upstream());
    }
  };

  const server = new Server({ name: "paperpeel", version: VERSION }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });

  // The live list first, always. If the hosted server can't be reached (offline, or a network whose
  // requests get a Cloudflare challenge, as directory inspectors on datacenter IPs do), answer with the
  // snapshot of the same list, so the client still knows what the server offers. Calls still go upstream.
  server.setRequestHandler(ListToolsRequestSchema, async (req) => {
    try {
      return await withRetry((c) => c.listTools(req.params));
    } catch (err) {
      const fallback = opts.snapshot === undefined ? SNAPSHOT_TOOLS : opts.snapshot;
      if (!fallback.length) throw err;
      return { tools: fallback } as Awaited<ReturnType<Client["listTools"]>>;
    }
  });

  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    try {
      return (await withRetry((c) => c.callTool(req.params))) as { content: { type: "text"; text: string }[] };
    } catch (err) {
      return {
        content: [{ type: "text" as const, text: `Couldn't reach PaperPeel at ${url}: ${(err as Error)?.message ?? err}. Check your connection and try again.` }],
        isError: true,
      };
    }
  });

  return server;
}
