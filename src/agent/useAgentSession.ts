import { useCallback, useEffect, useRef, useState } from "react";
import { attachRelay, clearUndoStack, createSessionDescriptor, MicroMcpServer, undoOne, useAgentActivity, type AgentActivity, type SessionDescriptor } from "@particle-academy/agent-integrations";
import { type RelayChannelHandle } from "@particle-academy/fancy-cf-relay";
import { registerSession, sessionChannel } from "./relay";
import { registerReverieBridge, type Pending, type ReverieAdapter } from "./bridge";
import { registerAudioBridge, type AudioBridge, type PendingAudioGraph } from "@particle-academy/agent-integrations/bridges/audio";
import { SIGNALS } from "@particle-academy/fancy-audio/analysis";
import type { SharedAudio } from "../audio/SharedAudio";
import type { SceneAudioModulator } from "../audio/SceneAudioModulator";

type Live = { session: SessionDescriptor; channel: RelayChannelHandle; close: () => void; endGesture: () => void; audio: AudioBridge };
export function useAgentSession(adapter: Omit<ReverieAdapter, "stage">, audio: { input: SharedAudio; modulator: SceneAudioModulator }) {
  const adapterRef = useRef(adapter); adapterRef.current = adapter;
  const live = useRef<Live | null>(null), serial = useRef(0), pendingRef = useRef<Pending | null>(null), mounted = useRef(true), registering = useRef<AbortController | null>(null);
  const [session, setSession] = useState<SessionDescriptor | null>(null), [pending, setPending] = useState<Pending | null>(null);
  const [audioPending, setAudioPending] = useState<PendingAudioGraph | null>(null);
  const audioRef = useRef(audio); audioRef.current = audio;
  const [status, setStatus] = useState("Not sharing"), [connected, setConnected] = useState(false), [busy, setBusy] = useState(false);
  const { events, latest } = useAgentActivity(session ? { agentId: session.id } : { agentId: "no-session" }, { capacity: 80 });
  const activity: AgentActivity[] = events.map((event, index) => ({ id: `${event.timestamp}-${index}`, at: event.timestamp, kind: event.meta?.failed ? "error" : "tool", source: event.action, text: event.target.label ?? "Updated Reverie" }));
  const stop = useCallback(() => {
    serial.current++; registering.current?.abort(); registering.current = null; const current = live.current; live.current = null;
    pendingRef.current = null; audioRef.current.input.setSharing(false, true); if (mounted.current) { setSession(null); setConnected(false); setPending(null); setAudioPending(null); setBusy(false); setStatus("Not sharing"); }
    if (current) {
      current.channel.stop(); current.close(); clearUndoStack(current.session.id);
      void current.channel.unregister();
    }
  }, []);
  const start = useCallback(async () => {
    if (live.current || busy) return;
    const version = ++serial.current, descriptor = createSessionDescriptor(); setBusy(true); setStatus("Starting relay…");
    const abort = new AbortController(); registering.current = abort;
    let transport: ReturnType<typeof attachRelay>;
    const channel = sessionChannel({ session: descriptor.id, token: descriptor.token,
      onFrame: raw => { if (version !== serial.current) return; setConnected(true); void transport.deliverFromRemote(raw).catch(() => { if (version === serial.current) setStatus("Could not process a relay message"); }); },
      onOpen: () => { if (version === serial.current) setStatus("Ready for an agent"); },
      onError: () => { if (version === serial.current) setStatus("Relay connection interrupted"); },
    });
    try {
      const response = await registerSession(descriptor, abort.signal);
      if (!response.ok) throw new Error("Relay registration failed");
      if (version !== serial.current || !mounted.current) { void channel.unregister(); return; }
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
      const server = new MicroMcpServer({ info: { name: "Reverie", version: "0.1.0" }, instructions: "Drive Reverie using its tools. Scene, playlist and audio graph proposals require the person's acceptance. Audio values are available only while the person enables sharing. Name graph outputs after parameters in reverie_get_scene; brightness, colour, bloom, feedback tint/decay and layer outputs require flashing: true. Accepted graph outputs override ordinary modulation within parameter bounds while real audio runs." });
      const bridge = registerReverieBridge(server, { adapter: proxy, agent: { id: descriptor.id, name: "Your agent", color: "#b8a4ff" } });
      const audioBridge = registerAudioBridge(server, { adapter: { input: audioRef.current.input, signals: SIGNALS, modulator: audioRef.current.modulator }, agent: { id: descriptor.id, name: "Your agent", color: "#b8a4ff" }, onPending: value => { if (alive()) setAudioPending(value); } });
      transport = attachRelay(server, channel.channel);
      live.current = { session: descriptor, channel, endGesture: bridge.endGesture, audio: audioBridge, close: () => { transport.close(); audioBridge.dispose(); bridge.dispose(); } };
      setSession(descriptor); await channel.start();
      if (version === serial.current) setBusy(false);
    } catch {
      if (version === serial.current && mounted.current) { stop(); setStatus("Couldn't start the relay. Check that it is running."); }
      channel.stop(); void channel.unregister();
    } finally { if (registering.current === abort) registering.current = null; }
  }, [busy, stop]);
  const accept = useCallback(async () => {
    const proposal = pendingRef.current; if (!proposal) return;
    pendingRef.current = null; setPending(null); setBusy(true);
    try { await proposal.accept(); setStatus("Proposal accepted"); }
    catch { setStatus("Could not apply the proposal; the scene was left unchanged."); }
    finally { setBusy(false); }
  }, []);
  const reject = useCallback(() => { pendingRef.current = null; setPending(null); setStatus("Proposal rejected"); }, []);
  const acceptAudio = useCallback(() => {
    const current = live.current; if (!current || !audioPending) return;
    current.endGesture(); setStatus(current.audio.confirm(audioPending.id) ? "Audio graph accepted" : "Audio graph could not be applied");
  }, [audioPending]);
  const rejectAudio = useCallback(() => {
    const current = live.current; if (!current || !audioPending) return;
    setStatus(current.audio.reject(audioPending.id) ? "Audio graph rejected" : "Audio graph proposal is no longer available");
  }, [audioPending]);
  const undo = useCallback(async () => {
    const current = live.current; if (!current) return;
    current.endGesture();
    try { const entry = await undoOne(current.session.id); setStatus(entry ? `Undid ${entry.label}` : "Nothing to undo"); }
    catch { setStatus("Could not undo that action."); }
  }, []);
  useEffect(() => { mounted.current = true; const pagehide = () => stop(); window.addEventListener("pagehide", pagehide); return () => { mounted.current = false; window.removeEventListener("pagehide", pagehide); stop(); }; }, [stop]);
  return { session, status, connected, busy, activity, latest, pending, audioPending, start, stop, accept, reject, acceptAudio, rejectAudio, undo };
}
