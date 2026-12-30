#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server";
import { VERSION } from "./version";

// Member Berries — friendly, contextual Apple MCP
console.error("Starting Member Berries Apple MCP server...");
console.error("'Member when AI assistants felt like friends? We 'member!");
console.error(`Initializing Member Berries server v${VERSION}...`);

const server = createServer();

console.error("Setting up Member Berries MCP server transport...");

(async () => {
  try {
    console.error("Initializing transport...");
    const transport = new StdioServerTransport();

    console.error("Setting up stdout filter...");
    const originalStdoutWrite = process.stdout.write.bind(process.stdout);
    process.stdout.write = (chunk: any, encoding?: any, callback?: any) => {
      if (typeof chunk === "string" && !chunk.startsWith("{")) {
        console.error("Filtering non-JSON stdout message");
        return true;
      }
      return originalStdoutWrite(chunk, encoding, callback);
    };

    console.error("Connecting transport to server...");
    await server.connect(transport);
    console.error(`Member Berries server v${VERSION} connected successfully!`);
    console.error(
      "Ready to remember your activities and make conversations more natural!"
    );
  } catch (error) {
    console.error("Failed to initialize Member Berries MCP server:", error);
    process.exit(1);
  }
})();
