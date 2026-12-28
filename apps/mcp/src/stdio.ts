import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createTaskwareMcpServer } from "./server.js";

async function main() {
  const server = createTaskwareMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // IMPORTANT: Never write non-MCP output to stdout in stdio mode.
  console.error("[taskware-mcp] Running over stdio transport.");
}

main().catch((err) => {
  console.error("[taskware-mcp] Fatal stdio error:", err);
  process.exit(1);
});
