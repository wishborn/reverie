import { useCallback, useEffect, useRef, useState } from "react";
import { attachRelay, clearUndoStack, createSessionDescriptor, MicroMcpServer, undoOne, useAgentActivity, type AgentActivity, type SessionDescriptor } from "@particle-academy/agent-integrations";
import { createRelayChannel, type RelayChannelHandle } from "@particle-academy/fancy-cf-relay";
import { registerReverieBridge, type Pending, type ReverieAdapter } from "./bridge";

const BASE = "/agent-relay";
type Live = { session: SessionDescriptor; channel: RelayChannelHandle; close: () => void; endGesture: () => void };
export function useAgentSession(adapter: Omit<ReverieAdapter, "stage">) {
  const adapterRef = useRef(adapter); adapterRef.current = adapter;
  const live = useRef<Live | null>(null), serial = useRef(0), pendingRef = useRef<Pending | null>(null), mounted = useRef(true), registering = useRef<AbortController | null>(null);
  const [session, setSession] = useState<SessionDescriptor | null>(null), [pending, setPending] = useState<Pending | null>(null);
  const [status, setStatus] = useState("Not sharing"), [connected, setConnected] = useState(false), [busy, setBusy] = useState(false);
  const { events, latest } = useAgentActivity(session ? { agentId: session.id } : { agentId: "no-session" }, { capacity: 80 });
  const activity: AgentActivity[] = events.map((event, index) => ({ id: `${event.timestamp}-${index}`, at: event.timestamp, kind: event.meta?.failed ? "error" : "tool", source: event.action, text: event.target.label ?? "Updated Reverie" }));
  const unregister = useCallback(async (descriptor: SessionDescriptor) => {
    // Never include the token or request URL in an error shown or logged.
    try { const response = await fetch(`${BASE}/${encodeURIComponent(descriptor.id)}/unregister?token=${encodeURIComponent(descriptor.token)}`, { method: "POST", keepalive: true }); return response.ok || response.status === 410; } catch { return false; }
  }, []);
  const stop = useCallback(() => {
    serial.current++; registering.current?.abort(); registering.current = null; const current = live.current; live.current = null;
    pendingRef.current = null; if (mounted.current) { setSession(null); setConnected(false); setPending(null); setBusy(false); setStatus("Not sharing"); }
    if (current) {
      current.channel.stop(); current.close(); clearUndoStack(current.session.id);
      const version = serial.current;
      void unregister(current.session).then(ok => { if (!ok && mounted.current && version === serial.current) setStatus("Relay unreachable; the stopped session will expire at the relay."); });
    }
  }, [unregister]);
  const start = useCallback(async () => {
    if (live.current || busy) return;
    const version = ++serial.current, descriptor = createSessionDescriptor(); setBusy(true); setStatus("Starting relay…");
    const abort = new AbortController(); registering.current = abort;
    try {
      const response = await fetch(`${BASE}/register`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ session: descriptor.id, token: descriptor.token }), signal: abort.signal });
      if (!response.ok) throw new Error("Relay registration failed");
      if (version !== serial.current || !mounted.current) { void unregister(descriptor); return; }
      const alive = () => version === serial.current && mounted.current;
      const check = () => { if (!alive()) throw new Error("Session ended"); };
      const proxy: ReverieAdapter = {
        getScene: () => { check(); return adapterRef.current.getScene(); }, setScene: scene => { check(); adapterRef.current.setScene(scene); },
        validateShader: source => { check(); return adapterRef.current.validateShader(source); }, getState: () => { check(); return adapterRef.current.getState(); },
        changeControl: (control, value) => { check(); return adapterRef.current.changeControl(control, value); }, perform: (action, pressed) => { check(); return adapterRef.current.perform(action, pressed); },
        listPresets: async () => { check(); const result = await adapterRef.current.listPresets(); check(); return result; },
        savePreset: name => { check(); return adapterRef.current.savePreset(name, alive); },
        managePreset: (action, id, name, tags, favourite) => { check(); return adapterRef.current.managePreset(action, id, name, tags, favourite, alive); },
        setPlaylist: (ids, play) => { check(); return adapterRef.current.setPlaylist(ids, play, alive); }, setFaderPreset: (side, preset) => { check(); return adapterRef.current.setFaderPreset(side, preset); },
        deviceAction: action => { check(); adapterRef.current.deviceAction(action); },
        stage: proposal => { check(); if (pendingRef.current) throw new Error("A proposal is already awaiting the person"); pendingRef.current = proposal; setPending(proposal); },
      };
      const server = new MicroMcpServer({ info: { name: "Reverie", version: "0.1.0" }, instructions: "Drive the visible visualizer using the Reverie tools. Scene and playlist replacements require the person's acceptance. Audio measurements are not shared." });
      const bridge = registerReverieBridge(server, { adapter: proxy, agent: { id: descriptor.id, name: "Your agent", color: "#b8a4ff" } });
      let transport: ReturnType<typeof attachRelay>;
      const channel = createRelayChannel({ baseUrl: BASE, session: descriptor.id, token: descriptor.token,
        onFrame: raw => { if (version !== serial.current) return; setConnected(true); void transport.deliverFromRemote(raw).catch(() => { if (version === serial.current) setStatus("Could not process a relay message"); }); },
        onOpen: () => { if (version === serial.current) setStatus("Ready for an agent"); },
        onError: () => { if (version === serial.current) setStatus("Relay connection interrupted"); },
      });
      transport = attachRelay(server, channel.channel);
      live.current = { session: descriptor, channel, endGesture: bridge.endGesture, close: () => { transport.close(); bridge.dispose(); } };
      setSession(descriptor); await channel.start();
      if (version === serial.current) setBusy(false);
    } catch {
      if (version === serial.current && mounted.current) { stop(); setStatus("Couldn't start the relay. Check that it is running."); }
      void unregister(descriptor);
    } finally { if (registering.current === abort) registering.current = null; }
  }, [busy, stop, unregister]);
  const accept = useCallback(async () => {
    const proposal = pendingRef.current; if (!proposal) return;
    pendingRef.current = null; setPending(null); setBusy(true);
    try { await proposal.accept(); setStatus("Proposal accepted"); }
    catch { setStatus("Could not apply the proposal; the scene was left unchanged."); }
    finally { setBusy(false); }
  }, []);
  const reject = useCallback(() => { pendingRef.current = null; setPending(null); setStatus("Proposal rejected"); }, []);
  const undo = useCallback(async () => {
    const current = live.current; if (!current) return;
    current.endGesture();
    try { const entry = await undoOne(current.session.id); setStatus(entry ? `Undid ${entry.label}` : "Nothing to undo"); }
    catch { setStatus("Could not undo that action."); }
  }, []);
  useEffect(() => { mounted.current = true; const pagehide = () => stop(); window.addEventListener("pagehide", pagehide); return () => { mounted.current = false; window.removeEventListener("pagehide", pagehide); stop(); }; }, [stop]);
  return { session, status, connected, busy, activity, latest, pending, start, stop, accept, reject, undo };
}
