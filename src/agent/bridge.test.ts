import { beforeEach, describe, expect, it, vi } from "vitest";
import { MicroMcpServer, readUndoHistory, resetAllUndoStacks, onActivity } from "@particle-academy/agent-integrations";
import { FIRST_LIGHT, parsePreset } from "../visual/preset";
import { registerReverieBridge, snapshotChange, validateControl, type Pending, type ReverieAdapter } from "./bridge";
import type { JsonValue } from "@particle-academy/agent-integrations";
import { registerAudioBridge } from "@particle-academy/agent-integrations/bridges/audio";
import { SIGNALS, SIGNAL_COUNT } from "@particle-academy/fancy-audio/analysis";
import { Modulator } from "@particle-academy/fancy-audio/modulate";

function setup() {
  let scene = parsePreset(FIRST_LIGHT), pending: Pending | null = null, bpm = 110, holding = false;
  const setScene = vi.fn((next: typeof scene) => { scene = parsePreset(next); });
  const adapter: ReverieAdapter = {
    getScene: () => scene, setScene, validateShader: source => source.includes("bad_glsl") ? "compiler error" : null,
    getState: () => ({ audio: { source: "fake", name: "Fake", bpm } }),
    changeControl: (control, value) => {
      if (control !== "bpm") throw new Error("Unknown control");
      const before = bpm; bpm = value as number; return snapshotChange(before, bpm, () => bpm, v => { bpm = v; });
    },
    perform: (action, pressed) => { if (action !== "hold") throw new Error("Unknown action"); const before = holding; holding = pressed; return snapshotChange(before, holding, () => holding, next => { holding = next; }); },
    listPresets: async () => [{ id: "first", preset: scene }], savePreset: async () => ({ undo() {}, redo() {} }),
    managePreset: async () => ({ undo() {}, redo() {} }), setPlaylist: async () => ({ undo() {}, redo() {} }), setFaderPreset: () => ({ undo() {}, redo() {} }),
    deviceAction: () => {}, stage: proposal => { if (pending) throw new Error("Pending proposal"); pending = proposal; },
  };
  const host = new MicroMcpServer({ info: { name: "test", version: "1" } });
  const bridge = registerReverieBridge(host, { adapter, agent: { id: "test-agent", name: "Agent" } });
  const call = (name: string, args: Record<string, JsonValue> = {}) => host.callTool(name, args);
  return { host, bridge, call, adapter, scene: () => scene, holding: () => holding, pending: () => pending, clear: () => { pending = null; }, setScene };
}
beforeEach(() => resetAllUndoStacks());

describe("Reverie agent bridge", () => {
  it("updates validated controls, emits activity and coalesces one fader gesture into one undo", async () => {
    const { call, scene, setScene } = setup(); const activity: string[] = [];
    const off = onActivity(event => activity.push(event.action), { agentId: "test-agent" });
    expect((await call("reverie_set_parameter", { target: "feedback.zoom", value: 1.01, gesture: "drag-1" })).isError).toBeUndefined();
    await call("reverie_set_parameter", { target: "feedback.zoom", value: .99, gesture: "drag-1" });
    expect(readUndoHistory("test-agent")).toHaveLength(1); expect(scene().feedback.zoom).toBe(.99);
    const human = structuredClone(scene()); human.colour.hue = .2; setScene(human);
    await call("agent_undo"); expect(scene().feedback.zoom).toBe(FIRST_LIGHT.feedback.zoom); expect(scene().colour.hue).toBe(.2);
    expect(activity).toContain("reverie_set_parameter"); expect(activity).toContain("agent_undo"); off();
  });
  it("coalesces explicitly identified gestures even when two controls interleave", async () => {
    const { call, scene } = setup();
    await call("reverie_set_parameter", { target: "feedback.zoom", value: 1.01, gesture: "zoom" });
    await call("reverie_set_parameter", { target: "colour.hue", value: .3, gesture: "hue" });
    await call("reverie_set_parameter", { target: "feedback.zoom", value: .99, gesture: "zoom" });
    expect(readUndoHistory("test-agent")).toHaveLength(2);
    await call("agent_undo"); expect(scene().colour.hue).toBe(FIRST_LIGHT.colour.hue); expect(scene().feedback.zoom).toBe(.99);
    await call("agent_undo"); expect(scene().feedback.zoom).toBe(FIRST_LIGHT.feedback.zoom);
  });
  it("lets an agent reorder layers and validates view and solo controls", async () => {
    const { call, scene } = setup();
    expect((await call("reverie_move_layer", { id: "ring", direction: "up" })).isError).toBeUndefined();
    expect(scene().layers.map(layer => layer.id)).toEqual(["orb", "ring", "swarm"]);
    expect((await call("reverie_move_layer", { id: "ring", direction: "sideways" })).isError).toBe(true);
    await call("agent_undo"); expect(scene().layers.map(layer => layer.id)).toEqual(["orb", "swarm", "ring"]);
    expect(() => validateControl("viewMode", "simple")).not.toThrow(); expect(() => validateControl("viewMode", "advanced")).not.toThrow();
    expect(() => validateControl("soloLayer", "orb")).not.toThrow(); expect(() => validateControl("soloLayer", "")).not.toThrow();
    expect(() => validateControl("viewMode", "hidden")).toThrow(); expect(() => validateControl("soloLayer", true)).toThrow();
  });
  it("coalesces repeated pad messages into one reversible gesture", async () => {
    const { call, holding } = setup();
    await call("reverie_perform", { action: "hold", pressed: true, gesture: "hold-1" });
    await call("reverie_perform", { action: "hold", pressed: true, gesture: "hold-1" });
    expect(holding()).toBe(true); expect(readUndoHistory("test-agent")).toHaveLength(1);
    await call("agent_undo"); expect(holding()).toBe(false);
  });
  it("does not absorb a person's edits made between gesture updates", async () => {
    const { call, scene, setScene } = setup();
    await call("reverie_set_parameter", { target: "feedback.zoom", value: 1.01, gesture: "drag" });
    const human = structuredClone(scene()); human.colour.hue = .2; setScene(human);
    await call("reverie_set_parameter", { target: "feedback.zoom", value: .99, gesture: "drag" });
    expect(readUndoHistory("test-agent")).toHaveLength(1);
    await call("agent_undo"); expect(scene().feedback.zoom).toBe(FIRST_LIGHT.feedback.zoom); expect(scene().colour.hue).toBe(.2);
  });
  it("splits a gesture when the person changes that same value in between", async () => {
    const { call, scene, setScene } = setup();
    await call("reverie_set_parameter", { target: "feedback.zoom", value: 1.01, gesture: "drag" });
    const human = structuredClone(scene()); human.feedback.zoom = 1.005; setScene(human);
    await call("reverie_set_parameter", { target: "feedback.zoom", value: .99, gesture: "drag" });
    expect(readUndoHistory("test-agent")).toHaveLength(2);
    await call("agent_undo"); expect(scene().feedback.zoom).toBe(1.005);
  });
  it("rejects unsafe controls, unexpected properties, invalid values and invalid code without changing the scene", async () => {
    const { host, call, scene, setScene } = setup(); const before = structuredClone(scene());
    const rejected: string[] = []; const off = onActivity(event => { if (event.meta?.failed) rejected.push(event.action); }, { agentId: "test-agent" });
    expect(host.listTools().some(tool => /safe|flash_limit|confirm/i.test(tool.name))).toBe(false);
    for (const [name, args] of [
      ["reverie_set_control", { control: "safe", value: false }],
      ["reverie_set_control", { control: "streamUrl", value: "javascript:alert(1)" }],
      ["reverie_set_parameter", { target: "feedback.zoom", value: 999 }],
      ["reverie_set_parameter", { target: "feedback.zoom", value: 1, safe: false }],
      ["reverie_set_expression", { target: "colour.hue", expression: "constructor.constructor(1)" }],
      ["reverie_stage_scene", { scene: { ...before, safe: false } }],
      ["reverie_add_layer", { layer: { id: "s", type: "shader", enabled: true, blend: "normal", source: "void main(){bad_glsl;}", params: { intensity: 1, scale: 1, motion: 1 } } }],
    ] as [string, Record<string, JsonValue>][]) expect((await call(name, args)).isError, name).toBe(true);
    expect(scene()).toEqual(before); expect(setScene).not.toHaveBeenCalled(); expect(rejected).toContain("reverie_set_parameter"); off();
  });
  it("stages scene and playlist replacement with no agent confirm tool", async () => {
    const { host, call, scene, pending, clear } = setup(); const next = { ...scene(), name: "Proposed" };
    expect((await call("reverie_stage_scene", { scene: next as unknown as JsonValue })).isError).toBeUndefined();
    expect(scene().name).toBe(FIRST_LIGHT.name); expect(pending()?.label).toContain("Proposed");
    expect(host.listTools().some(tool => /confirm|accept/i.test(tool.name))).toBe(false);
    await pending()!.accept(); clear(); expect(scene().name).toBe("Proposed");
    expect((await call("agent_undo")).isError).toBeUndefined(); expect(scene().name).toBe("Proposed");
    await pending()!.accept(); clear(); expect(scene().name).toBe(FIRST_LIGHT.name);
    await call("reverie_stage_playlist", { ids: ["first"], start: true }); expect(pending()?.label).toContain("playlist");
  });
  it("stages surprise composition for the person instead of applying it immediately", async () => {
    const { call, scene, pending } = setup(); const before = structuredClone(scene());
    expect((await call("reverie_stage_variation", { amount: .5, mode: "surprise" })).isError).toBeUndefined();
    expect(scene()).toEqual(before); expect(pending()).not.toBeNull();
    await pending()!.accept(); expect(scene().alwaysLimit).toBe(true);
    expect(scene().layers.some(layer => layer.type !== "geometry" && layer.type !== "particles" && layer.type !== "spectrum" && layer.type !== "shader")).toBe(true);
  });
  it("requires a person's approval to undo or redo an accepted audio graph", async () => {
    const { host, call, pending, clear } = setup();
    const input = { state: { status: "idle", source: null, permission: "unknown", capturing: false, sharing: "off", mode: null, stopReason: null, error: null }, signals: new Float32Array(SIGNAL_COUNT), on: () => () => {} };
    const modulator = new Modulator();
    const audio = registerAudioBridge(host, { adapter: { input, signals: SIGNALS, modulator }, agent: { id: "test-agent" } });
    const graph = { version: 1, nodes: [{ id: "c", type: "constant", value: .5 }], outputs: [{ name: "value", from: "c" }] };
    await call("audio_replace_modulation", { graph }); expect(audio.confirm(audio.pending()!.id)).toBe(true);
    await call("agent_undo"); expect(modulator.graph.outputs).toHaveLength(1); expect(pending()?.label).toContain("Undo");
    await pending()!.accept(); clear(); expect(modulator.graph.outputs).toHaveLength(0);
    await call("agent_redo"); expect(modulator.graph.outputs).toHaveLength(0); expect(pending()?.label).toContain("Redo");
    await pending()!.accept(); expect(modulator.graph.outputs).toHaveLength(1);
    audio.dispose();
  });
  it("does not let any bridge tool grant audio sharing or invoke the gamepad consent path", async () => {
    const { host, call, pending } = setup();
    const input = { state: { status: "running", source: { kind: "microphone" }, permission: "granted", capturing: true, sharing: "off", mode: "worklet", stopReason: null, error: null }, signals: new Float32Array(SIGNAL_COUNT), on: () => () => {} };
    const audio = registerAudioBridge(host, { adapter: { input, signals: SIGNALS, modulator: new Modulator() }, agent: { id: "test-agent" } });
    expect(host.listTools().some(tool => /audio.*(share|sharing|consent|grant)|gamepad/i.test(tool.name))).toBe(false);
    for (const control of ["audioSharing", "sharing", "consent", "gamepad"]) expect((await call("reverie_set_control", { control, value: true })).isError).toBe(true);
    expect((await call("reverie_stage_device_action", { action: "enable_sharing" })).isError).toBe(true);
    expect(pending()).toBeNull();
    expect((await call("audio_read_signals")).structuredContent).toMatchObject({ shared: false });
    audio.dispose();
  });
  it("returns only the adapter's explicit audio metadata, and scopes undo to the active agent", async () => {
    const { call } = setup(); const result = await call("reverie_get_state");
    expect(JSON.stringify(result)).not.toMatch(/bass|treble|level|samples/i);
    expect((await call("agent_history", { agentId: "another-agent" })).isError).toBe(true);
    expect((await call("reverie_set_control", { control: "bpm", value: 125 })).isError).toBeUndefined();
    expect((await call("reverie_set_control", { control: "bpm", value: 999 })).isError).toBe(true);
  });
  it("stages capture for a person's gesture and never exposes a live signal tool", async () => {
    const { host, call, pending } = setup();
    expect((await call("reverie_stage_device_action", { action: "start_audio" })).isError).toBeUndefined();
    expect(pending()?.label).toContain("start audio");
    expect(host.listTools().some(tool => /audio.*(signal|level|frame|hear)/i.test(tool.name))).toBe(false);
  });
  it("can be disposed and registered again without crossing session undo stacks", async () => {
    const first = setup(); first.bridge.dispose();
    const next = registerReverieBridge(first.host, { adapter: first.adapter, agent: { id: "second-agent" } });
    await first.call("reverie_set_parameter", { target: "feedback.zoom", value: 1.01 });
    expect(readUndoHistory("second-agent")).toHaveLength(1); expect(readUndoHistory("test-agent")).toHaveLength(0);
    await first.call("agent_undo"); expect(first.scene().feedback.zoom).toBe(FIRST_LIGHT.feedback.zoom);
    next.dispose();
  });
});
