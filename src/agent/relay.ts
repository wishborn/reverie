import { createRelayChannel, type RelayChannelOptions } from "@particle-academy/fancy-cf-relay";
import type { SessionDescriptor } from "@particle-academy/agent-integrations";

const BASE = "/agent-relay";

export function registerSession(session: SessionDescriptor, signal: AbortSignal, fetchImpl: typeof fetch = fetch) {
  return fetchImpl(`${BASE}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: session.id, token: session.token }), signal });
}

export function sessionChannel(options: Omit<RelayChannelOptions, "baseUrl" | "tokenTransport" | "allowQueryFallback">) {
  return createRelayChannel({ ...options, baseUrl: BASE, tokenTransport: "header" });
}
