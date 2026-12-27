import { describe, expect, it } from "vitest";
import { connectionDetails } from "./connect";

describe("agent connection instructions", () => {
  it("pins the relay client in both the prompt and MCP configuration", () => {
    const link = "https://example.test/#session=example&token=example";
    const details = connectionDetails(link);
    expect(details.prompt).toContain(`npx -y mcp-relay-client@0.6.0 "${link}"`);
    expect(JSON.parse(details.config).mcpServers.reverie).toEqual({ command: "npx", args: ["-y", "mcp-relay-client@0.6.0", link] });
  });
});
