import { describe, expect, it } from "vitest";
import { SIGNAL, SIGNALS, SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import type { AudioInput } from "@particle-academy/fancy-audio";
import { MicroMcpServer, resetAllUndoStacks } from "@particle-academy/agent-integrations";
import { registerAudioBridge } from "@particle-academy/agent-integrations/bridges/audio";
import { FIRST_LIGHT, parsePreset } from "../visual/preset";
import { ModulationEvaluator } from "../visual/modulation";
import { SharedAudio } from "./SharedAudio";
import { SceneAudioModulator } from "./SceneAudioModulator";
import { FakeSource } from "./FakeSource";

function setup(kind: "microphone" | "element" = "microphone") {
  const callbacks = new Map<string, Set<() => void>>(), signals = new Float32Array(SIGNAL_COUNT);
  const state = { status: "running", source: { kind }, permission: "granted", capturing: kind === "microphone", sharing: kind === "microphone" ? "off" : "not-live", mode: "worklet", stopReason: null, error: null };
  const emit = (name: string) => { for (const fn of callbacks.get(name) ?? []) fn(); };
  const raw = { signals, state, on(name: string, listener: () => void) { if (!callbacks.has(name)) callbacks.set(name, new Set()); callbacks.get(name)!.add(listener); return () => callbacks.get(name)!.delete(listener); }, setLiveSharing(on: boolean) { state.sharing = on ? "on" : "off"; emit("state"); return on; } } as unknown as AudioInput;
  const input = new SharedAudio(raw); input.bind(raw);
  let preset = parsePreset(FIRST_LIGHT);
  const modulator = new SceneAudioModulator(() => raw, () => preset);
  const host = new MicroMcpServer({ info: { name: "audio-test", version: "1" } });
  const pending: unknown[] = [];
  const bridge = registerAudioBridge(host, { adapter: { input, signals: SIGNALS, modulator }, agent: { id: "audio-test" }, onPending: p => pending.push(p) });
  const call = (name: string, args = {}) => host.callTool(name, args);
  const frame = (level: number, time = 1) => { signals[SIGNAL.LEVEL_NORMALIZED] = level; signals[SIGNAL.BAND_LOW] = level; signals[SIGNAL.TIME] = time; emit("frame"); };
  return { raw, state, input, modulator, host, bridge, call, emit, frame, pending, preset, setPreset: (next: typeof preset) => { preset = next; } };
}
const graph = { version: 1, nodes: [{ id: "low", type: "signal", signal: "band.low" }], outputs: [{ name: "colour.hue", from: "low", flashing: true }] };

describe("audio agent bridge", () => {
  it("loads a saved graph and evaluates it with the synthetic fallback", () => {
    const x = setup();
    const preset = parsePreset({ ...x.preset, audioGraph: graph }); x.setPreset(preset); x.modulator.configure(preset);
    const target = new ModulationEvaluator(); target.configure(preset);
    x.state.status = "stopped";
    const source = new FakeSource(); const signals = source.read(0);
    x.modulator.evaluate(1, target, signals);
    expect(target.bind("colour.hue").value).toBeGreaterThan(0);
    expect(x.modulator.graph.outputs[0]).toMatchObject({ name: "colour.hue", flashing: true });
    source.dispose();
  });
  it.each(["microphone", "element"] as const)("requires the person's own opt-in for %s and clears history on stop", async kind => {
    const x = setup(kind); x.frame(.8);
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
    expect(x.input.setSharing(true, false)).toBe(false);
    expect(x.input.setSharing(true, true)).toBe(true);
    // Do not reveal the last pre-consent frame while waiting for a new one.
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
    x.frame(.2, 2);
    const read = await x.call("audio_read_signals", { names: ["level.normalized"] });
    expect(read.structuredContent).toMatchObject({ shared: true, values: { "level.normalized": .2 } });
    const summary = await x.call("audio_summarize_signals", { names: ["level.normalized"] });
    expect(summary.structuredContent).toMatchObject({ shared: true, frames: 1, signals: { "level.normalized": { min: .2, max: .2 } } });
    x.input.setSharing(false, true);
    expect((await x.call("audio_read_outputs")).structuredContent).toMatchObject({ shared: false });
    x.input.setSharing(true, true); x.frame(.4, 3);
    const again = await x.call("audio_summarize_signals", { names: ["level.normalized"] });
    expect(again.structuredContent).toMatchObject({ frames: 1, signals: { "level.normalized": { min: .4, max: .4 } } });
    x.state.status = "stopped"; x.emit("state");
    expect(x.input.enabled).toBe(false);
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
    x.bridge.dispose(); x.input.detach();
  });
  it("clears sharing as soon as a new capture is requested", async () => {
    const x = setup(); x.input.setSharing(true, true); x.frame(.7);
    x.state.status = "requesting"; x.emit("state");
    x.state.status = "running"; x.state.sharing = "off"; x.emit("state"); x.frame(.3);
    expect(x.input.enabled).toBe(false);
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
  });
  it("treats a live media element as sensitive even when it owns no capture track", async () => {
    const x = setup("element"); x.state.sharing = "off";
    expect(x.input.setSharing(true, true)).toBe(true); x.frame(.6);
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: true });
    x.state.sharing = "off"; x.emit("state");
    expect(x.input.enabled).toBe(false);
    expect((await x.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
  });
  it("revokes consent and detaches the old input when the analyser is replaced", async () => {
    const first = setup(), next = setup("element");
    first.input.setSharing(true, true); first.frame(.5);
    expect((await first.call("audio_read_signals")).structuredContent).toMatchObject({ shared: true });
    first.input.bind(next.raw); first.frame(.9); next.frame(.6);
    expect(first.input.enabled).toBe(false);
    expect((await first.call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
    first.input.setSharing(true, true); next.frame(.3);
    expect((await first.call("audio_read_signals", { names: ["level.normalized"] })).structuredContent).toMatchObject({ values: { "level.normalized": .3 } });
  });
  it("validates, stages, rejects and accepts graph changes, then applies them to the scene", async () => {
    resetAllUndoStacks(); const x = setup(); const before = x.modulator.graph;
    const names = x.host.listTools().map(t => t.name);
    expect(names.some(n => /^audio_.*(start|resume|share|confirm)/.test(n))).toBe(false);
    const proposed = await x.call("audio_replace_modulation", { graph });
    expect(proposed.structuredContent).toMatchObject({ staged: true });
    expect(x.modulator.graph).toEqual(before); expect(x.bridge.pending()).not.toBeNull();
    expect(x.bridge.reject(x.bridge.pending()!.id)).toBe(true); expect(x.modulator.graph).toEqual(before);
    const invalid = { ...graph, outputs: [{ name: "colour.hue", from: "low", flashing: false }] };
    expect((await x.call("audio_replace_modulation", { graph: invalid })).isError).toBe(true);
    expect(x.modulator.graph).toEqual(before);
    const unknown = { ...graph, outputs: [{ name: "not.a.parameter", from: "low", flashing: true }] };
    expect((await x.call("audio_replace_modulation", { graph: unknown })).isError).toBe(true);
    await x.call("audio_replace_modulation", { graph });
    expect(x.bridge.confirm("wrong-id")).toBe(false);
    expect(x.bridge.confirm(x.bridge.pending()!.id)).toBe(true);
    const target = new ModulationEvaluator(); target.configure(x.preset); x.frame(.3);
    x.modulator.evaluate(1, target); expect(target.bind("colour.hue").value).toBeCloseTo(.3);
    expect(x.pending.at(-1)).toBeNull();
  });
  it("gates beat graph outputs with tempo confidence", () => {
    const x = setup();
    const beatGraph = { version: 1, nodes: [{ id: "beat", type: "signal", signal: "tempo.beat" }], outputs: [{ name: "camera.orbitSpeed", from: "beat", min: 0, max: 2, flashing: false }] };
    expect(x.modulator.replace(beatGraph).ok).toBe(true);
    const target = new ModulationEvaluator(); target.configure(x.preset);
    x.raw.signals[SIGNAL.TEMPO_BEAT] = 1; x.raw.signals[SIGNAL.TEMPO_CONFIDENCE] = .2;
    x.modulator.evaluate(1, target); expect(target.bind("camera.orbitSpeed").value).toBe(0);
    x.raw.signals[SIGNAL.TEMPO_CONFIDENCE] = 1;
    x.modulator.evaluate(2, target); expect(target.bind("camera.orbitSpeed").value).toBe(1);
  });
  it("refuses a proposal if its target disappears before the person accepts", async () => {
    const x = setup();
    const removedTarget = { ...graph, outputs: [{ name: "layers.orb.params.bass", from: "low", flashing: true }] };
    expect((await x.call("audio_replace_modulation", { graph: removedTarget })).isError).toBeUndefined();
    const id = x.bridge.pending()!.id;
    x.setPreset({ ...x.preset, layers: x.preset.layers.filter(layer => layer.id !== "orb") });
    expect(x.bridge.confirm(id)).toBe(false);
    expect(x.modulator.graph.outputs).toHaveLength(0);
  });
});
