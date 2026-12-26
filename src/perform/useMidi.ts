import { useCallback, useEffect, useRef, useState } from "react";
import { bindMidi, matches, parseMidi, validMapping, type MidiMapping } from "./midi";
const KEY = "reverie.midi-mappings.v1";
function restore(): MidiMapping[] {
  try { const data: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(data) ? data.filter(validMapping).slice(0, 256) : []; }
  catch { return []; }
}
export function useMidi(dispatch: (target: string, value: number, pressed: boolean) => void) {
  const [mappings, setMappings] = useState<MidiMapping[]>(restore);
  const [status, setStatus] = useState("MIDI not connected.");
  const [learning, setLearning] = useState("");
  const alive = useRef(true);
  const access = useRef<MIDIAccess | null>(null), ports = useRef(new Map<MIDIInput, EventListener>());
  const refs = useRef({ mappings, learning, dispatch }); refs.current = { mappings, learning, dispatch };
  const gates = useRef(new Map<string, boolean>());
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(mappings)); } catch { setStatus("Could not save MIDI mappings in browser storage."); } }, [mappings]);
  const refresh = useCallback(() => {
    const current = access.current; if (!current) return;
    const live = new Set<MIDIInput>();
    current.inputs.forEach(input => {
      if (input.state !== "connected") return;
      live.add(input); if (ports.current.has(input)) return;
      const handler: EventListener = event => {
        const message = parseMidi((event as MIDIMessageEvent).data ?? []); if (!message) return;
        const r = refs.current;
        if (r.learning) {
          if (message.kind === "note" && !message.pressed) return;
          const mapping: MidiMapping = { device: input.id, channel: message.channel, kind: message.kind, number: message.number, target: r.learning };
          gates.current.clear(); setMappings(old => bindMidi(old, mapping)); setLearning(""); setStatus(`Learned ${r.learning} from ${input.name || "MIDI device"}.`); return;
        }
        for (const mapping of r.mappings) if (matches(mapping, input.id, message)) {
          if (mapping.target.startsWith("pad:") || mapping.target === "action:tap") {
            const key = `${input.id}:${message.channel}:${message.kind}:${message.number}`, was = gates.current.get(key) ?? false;
            if (message.pressed !== was) { gates.current.set(key, message.pressed); r.dispatch(mapping.target, message.value, message.pressed); }
          } else r.dispatch(mapping.target, message.value, message.pressed);
        }
      };
      input.addEventListener("midimessage", handler); ports.current.set(input, handler);
    });
    for (const [input, handler] of ports.current) if (!live.has(input)) { input.removeEventListener("midimessage", handler); ports.current.delete(input);
      for (const mapping of refs.current.mappings) if (mapping.device === input.id && mapping.target === "pad:hold") refs.current.dispatch(mapping.target, 0, false);
      gates.current.clear(); }
    setStatus(live.size ? `MIDI connected: ${live.size} input(s).` : "MIDI connected; no inputs found.");
  }, []);
  const connect = useCallback(async () => {
    if (access.current) { refresh(); return; }
    if (!navigator.requestMIDIAccess) { setStatus("Web MIDI is unavailable in this browser or secure context."); return; }
    try { const next = await navigator.requestMIDIAccess({ sysex: false }); if (!alive.current) return; access.current = next; next.addEventListener("statechange", refresh); refresh(); }
    catch { setStatus("MIDI permission was denied or the device could not be opened."); }
  }, [refresh]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; access.current?.removeEventListener("statechange", refresh); for (const [input, handler] of ports.current) input.removeEventListener("midimessage", handler); ports.current.clear(); }; }, [refresh]);
  return { mappings, status, learning, connect, learn: setLearning, remove: (target: string) => setMappings(old => old.filter(m => m.target !== target)), replaceMappings: (next: MidiMapping[]) => setMappings(next.filter(validMapping).slice(0, 256)) };
}
export type MidiController = ReturnType<typeof useMidi>;
