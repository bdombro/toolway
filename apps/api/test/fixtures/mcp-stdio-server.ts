import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";

const server = new McpServer({ name: "stdio-fixture", version: "1.0.0" });

server.registerTool("shout", { description: "Uppercase text", inputSchema: { text: z.string() } }, async ({ text }) => ({
  content: [{ type: "text", text: JSON.stringify({ shouted: text.toUpperCase() }) }],
}));

if (process.env.FIXTURE_PROTOCOL_VERSION === "2025-11-25") {
  await server.connect(new StdioServerTransport());
} else {
  serveStdio(() => server, { legacy: "reject" });
}
