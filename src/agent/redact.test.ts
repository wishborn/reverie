import { expect, it } from "vitest";
import { redactRelayLog } from "./redact";

it("redacts relay credentials from proxy errors and stack text", () => {
  const result = redactRelayLog("proxy /agent-relay/id/poll?token=example-secret&wait=10\nkey: /path?key=another-secret");
  expect(result).not.toContain("example-secret"); expect(result).not.toContain("another-secret");
  expect(result).toContain("token=[redacted]&wait=10");
});
