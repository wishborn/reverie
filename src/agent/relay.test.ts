import { describe, expect, it, vi } from "vitest";
import { registerSession, sessionChannel } from "./relay";

describe("browser relay authentication", () => {
  it.each(["sse", "longpoll"] as const)("keeps tokens out of registration, %s, send and unregister URLs", async transport => {
    const requests: { url: string; authorization: string | null; body: unknown }[] = [];
    const fakeFetch: typeof fetch = vi.fn(async (input, init) => {
      const url = String(input), authorization = new Headers(init?.headers).get("authorization");
      requests.push({ url, authorization, body: init?.body });
      if (url.includes("/events?") || url.includes("/poll?")) {
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      return new Response("{}", { status: 200 });
    });
    const descriptor = { id: "session", token: "test-secret", display: "test" };
    await registerSession(descriptor, new AbortController().signal, fakeFetch);
    const handle = sessionChannel({ session: descriptor.id, token: descriptor.token, onFrame: () => {}, transport, fetchImpl: fakeFetch });
    await handle.start();
    await handle.postFrame("{}");
    handle.stop();
    await handle.unregister();
    expect(requests.map(request => request.url)).toHaveLength(4);
    expect(requests.some(request => request.url.includes(transport === "sse" ? "/events?" : "/poll?"))).toBe(true);
    expect(requests.some(request => request.url.endsWith("/outbox"))).toBe(true);
    expect(requests.some(request => request.url.endsWith("/unregister"))).toBe(true);
    for (const request of requests) expect(request.url).not.toContain("token=");
    expect(requests[0].authorization).toBeNull();
    for (const request of requests.slice(1)) expect(request.authorization).toBe("Bearer test-secret");
    expect(JSON.parse(requests[0].body as string).token).toBe("test-secret");
  });
  it("does not fall back to query credentials after a relay rejects headers", async () => {
    const urls: string[] = [];
    const fakeFetch: typeof fetch = vi.fn(async input => { urls.push(String(input)); return new Response(null, { status: 401 }); });
    const handle = sessionChannel({ session: "rejected", token: "test-secret", onFrame: () => {}, transport: "longpoll", fetchImpl: fakeFetch });
    await handle.start();
    await vi.waitFor(() => expect(urls.length).toBeGreaterThan(0));
    await handle.unregister(); handle.stop();
    expect(urls.length).toBe(2);
    for (const url of urls) expect(url).not.toContain("token=");
  });
});
