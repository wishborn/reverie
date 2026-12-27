import { emitActivity, ensureUndoToolsRegistered, pushUndoEntry, readUndoHistory, wrapToolWithActivity, type ActivityAgent, type CallToolResult, type JsonObject, type JsonValue, type ToolDefinition, type ToolHost } from "@particle-academy/agent-integrations";
import { defaultLink, parameters, setParameter, type ModulationEntry } from "../visual/modulation";
import { parsePreset, type Layer, type Preset } from "../visual/preset";
import { validateShaderSource } from "../visual/shader";
import { compose, vary } from "../presets/starters";
import { moveLayer } from "../panel/layerControls";

export type Change = { undo: () => void | Promise<void>; redo: () => void | Promise<void>; before?: unknown; snapshot?: unknown; coalesce?: (next: Change) => boolean };
export type Pending = { label: string; accept: () => Promise<void> };
export type SavedChoice = { id: string; preset: Preset; favourite?: boolean };
export interface ReverieAdapter {
  getScene(): Preset;
  setScene(scene: Preset): void;
  validateShader(source: string): string | null;
  getState(): JsonValue;
  changeControl(control: string, value: JsonValue): Change;
  perform(action: string, pressed: boolean): Change;
  listPresets(): Promise<SavedChoice[]>;
  savePreset(name: string, alive?: () => boolean): Promise<Change>;
  managePreset(action: string, id: string, name?: string, tags?: string[], favourite?: boolean, alive?: () => boolean): Promise<Change>;
  setPlaylist(ids: string[], start: boolean, alive?: () => boolean): Promise<Change>;
  setFaderPreset(side: "left" | "right", preset: SavedChoice): Change;
  deviceAction(action: string): void;
  stage(pending: Pending): void;
}
const owner = "reverie";
const ok = (value: JsonValue): CallToolResult => ({ content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value });
const fail = (message: string): CallToolResult => ({ content: [{ type: "text", text: message }], isError: true });
function text(v: unknown, label: string, max = 128): string { if (typeof v !== "string" || !v.length || v.length > max) throw new Error(`Invalid ${label}`); return v; }
function number(v: unknown, label: string, min: number, max: number): number { if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Error(`${label} is out of range`); return v; }
function bool(v: unknown, label: string): boolean { if (typeof v !== "boolean") throw new Error(`Invalid ${label}`); return v; }
function keys(args: JsonObject, allowed: readonly string[]) { for (const key of Object.keys(args)) if (!allowed.includes(key)) throw new Error(`Unknown field ${key}`); }
const clone = <T,>(value: T): T => structuredClone(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const identity = (v: unknown) => plain(v) ? v.id ?? v.target ?? v.type : undefined;
function canApplyDelta(current: unknown, expected: unknown, replacement: unknown): boolean {
  if (same(expected, replacement)) return true;
  if (Array.isArray(expected) && Array.isArray(replacement) && Array.isArray(current)) {
    if (expected.length === replacement.length && expected.length === current.length && expected.every((v, i) => identity(v) !== undefined && identity(v) === identity(replacement[i]) && identity(v) === identity(current[i])))
      return expected.every((v, i) => canApplyDelta(current[i], v, replacement[i]));
    return same(current, expected);
  }
  if (plain(expected) && plain(replacement) && plain(current)) {
    return [...new Set([...Object.keys(expected), ...Object.keys(replacement)])].every(key => {
      const had = Object.hasOwn(expected, key), has = Object.hasOwn(replacement, key), now = Object.hasOwn(current, key);
      if (had && has) return now && canApplyDelta(current[key], expected[key], replacement[key]);
      if (!had && !has) return true;
      return had ? now && same(current[key], expected[key]) : !now;
    });
  }
  return same(current, expected);
}

/** Apply only fields that still match the agent's version, retaining unrelated human edits. */
export function rebaseUndo(current: unknown, expected: unknown, replacement: unknown): unknown {
  if (same(expected, replacement)) return current;
  if (Array.isArray(expected) && Array.isArray(replacement) && Array.isArray(current)) {
    if (expected.length === replacement.length && expected.length === current.length && expected.every((v, i) => identity(v) !== undefined && identity(v) === identity(replacement[i]) && identity(v) === identity(current[i])))
      return current.map((v, i) => rebaseUndo(v, expected[i], replacement[i]));
    return same(current, expected) ? clone(replacement) : current;
  }
  if (plain(expected) && plain(replacement) && plain(current)) {
    const out = { ...current };
    for (const k of new Set([...Object.keys(expected), ...Object.keys(replacement)])) {
      const had = Object.hasOwn(expected, k), has = Object.hasOwn(replacement, k), now = Object.hasOwn(current, k);
      if (had && has && now) out[k] = rebaseUndo(current[k], expected[k], replacement[k]);
      else if (had && !has && now && same(current[k], expected[k])) delete out[k];
      else if (!had && has && !now) out[k] = clone(replacement[k]);
    }
    return out;
  }
  return same(current, expected) ? clone(replacement) : current;
}
export function snapshotChange<T>(before: T, after: T, read: () => T, write: (value: T) => void): Change {
  const start = clone(before);
  const change: Change = {
    before: start, snapshot: clone(after),
    undo: () => write(rebaseUndo(read(), change.snapshot, start) as T),
    redo: () => write(rebaseUndo(read(), start, change.snapshot) as T),
    coalesce: next => {
      if (!Object.hasOwn(next, "before") || !Object.hasOwn(next, "snapshot") || !canApplyDelta(change.snapshot, next.before, next.snapshot)) return false;
      change.snapshot = rebaseUndo(change.snapshot, next.before, next.snapshot); return true;
    },
  };
  return change;
}

/** One undo entry per caller-supplied gesture (or a short stream on one control). */
export class GestureUndo {
  private current?: { key: string; gesture: string; at: number; change: Change };
  private readonly gestures = new Map<string, { key: string; gesture: string; at: number; change: Change }>();
  constructor(private readonly agentId: string) {}
  finish() { this.current = undefined; this.gestures.clear(); }
  record(action: string, key: string, gesture: string | undefined, change: Change, now = Date.now()) {
    const id = gesture ?? "stream";
    const groupKey = `${key}\0${id}`, previous = gesture ? this.gestures.get(groupKey) : this.current;
    if (previous && previous.key === key && previous.gesture === id && (gesture || now - previous.at <= 750) && previous.change.coalesce?.(change)) {
      previous.at = now; this.current = previous; return;
    }
    const group = { key, gesture: id, at: now, change }; this.current = group;
    if (gesture) { if (this.gestures.size >= 128) this.gestures.delete(this.gestures.keys().next().value!); this.gestures.set(groupKey, group); }
    pushUndoEntry(this.agentId, { timestamp: now, bridgeId: owner, action, label: action.replace(/^reverie_/, "").replaceAll("_", " "), undo: () => group.change.undo(), redo: () => group.change.redo() });
  }
}

const schema = (properties: Record<string, JsonValue>, required: string[] = []): ToolDefinition["inputSchema"] => ({ type: "object", properties, required, additionalProperties: false });
const stringSchema = { type: "string" } as const;
const gestureSchema = { type: "string", description: "Stable id for one fader or pad gesture; omit for automatic short-stream coalescing." } as const;
const undoTools = new WeakMap<ToolHost, Map<string, NonNullable<ReturnType<ToolHost["getTool"]>>>>();
export function validateControl(control: string, value: JsonValue): void {
  switch (control) {
    case "bpm": number(value, control, 40, 200); break;
    case "crossfader": number(value, control, 0, 1); break;
    case "playlistBeats": case "playlistBars": if (!Number.isInteger(number(value, control, 1, 32))) throw new Error(`${control} must be an integer`); break;
    case "playlistRandom": case "playlistPlaying": case "playback": case "panelOpen": case "uiHidden": bool(value, control); break;
    case "source": if (!["fake", "file", "microphone", "tab", "stream"].includes(value as string)) throw new Error("Invalid source"); break;
    case "streamUrl": {
      if (typeof value !== "string" || value.length > 2048) throw new Error("Invalid stream URL");
      if (value) { try { const url = new URL(value); if (url.protocol !== "https:" && url.protocol !== "http:") throw new Error(); } catch { throw new Error("Invalid stream URL"); } }
      break;
    }
    case "tempoRange": if (value !== "wide" && value !== "slow" && value !== "fast") throw new Error("Invalid tempo range"); break;
    case "midiLearn": case "midiRemove": if (typeof value !== "string" || value.length > 200) throw new Error("Invalid MIDI target"); break;
    case "quality": if (value !== "battery" && value !== "balanced" && value !== "max") throw new Error("Invalid quality"); break;
    case "panelTab": if (typeof value !== "string" || !["Audio", "Layers", "Camera", "Colour", "Effects", "Modulation", "Presets", "Performance", "Agent"].includes(value)) throw new Error("Invalid panel tab"); break;
    case "viewMode": if (value !== "simple" && value !== "advanced") throw new Error("Invalid view mode"); break;
    case "soloLayer": if (typeof value !== "string" || value.length > 64) throw new Error("Invalid solo layer"); break;
    default: throw new Error("Unknown or protected control");
  }
}

export function registerReverieBridge(host: ToolHost, { adapter, agent }: { adapter: ReverieAdapter; agent: ActivityAgent }) {
  const undo = new GestureUndo(agent.id), dispose: (() => void)[] = [];
  ensureUndoToolsRegistered(host, { defaultAgentId: agent.id });
  let originals = undoTools.get(host);
  if (!originals) {
    originals = new Map();
    for (const name of ["agent_undo", "agent_redo", "agent_history"]) { const tool = host.getTool(name); if (!tool) throw new Error("Undo tools unavailable"); originals.set(name, tool); }
    undoTools.set(host, originals);
  }
  // Scope undo to this session and publish its actions like all other mutations.
  for (const name of ["agent_undo", "agent_redo"]) {
    const original = originals.get(name)!;
    dispose.push(host.registerTool({ ...original.definition, inputSchema: schema({}) }, wrapToolWithActivity(async args => {
      try {
        keys(args, []); undo.finish();
        const last = readUndoHistory(agent.id).at(-1);
        if (name === "agent_redo" || (last && ["reverie_stage_scene", "reverie_stage_preset", "reverie_stage_variation", "reverie_stage_playlist", "reverie_stage_fader_preset", "audio_replace_modulation"].includes(last.action))) {
          adapter.stage({ label: name === "agent_redo" ? "Redo the agent's action" : `Undo ${last?.label ?? "the agent's action"}`, accept: async () => { const result = await original.handler({ agentId: agent.id }); if (result.isError) throw new Error("Undo unavailable"); } });
          return ok({ staged: true });
        }
        return await original.handler({ agentId: agent.id });
      } catch { return fail("Could not restore this action."); }
    }, { toolName: name, agent, kind: "custom", resolveTarget: () => ({ kind: "custom", elementId: "agent", label: name }), buildMeta: () => undefined }), { owner, replace: true }));
  }
  // The history tool must not expose other agents' stacks.
  const history = originals.get("agent_history")!;
  dispose.push(host.registerTool({ ...history.definition, inputSchema: schema({}) }, args => { try { keys(args, []); return history.handler({ agentId: agent.id }); } catch { return fail("Invalid input"); } }, { owner, replace: true }));
  function register(name: string, description: string, properties: Record<string, JsonValue>, required: string[], handler: (args: JsonObject) => Promise<CallToolResult> | CallToolResult, changing = true) {
    const safe = async (args: JsonObject) => {
      try { keys(args, Object.keys(properties)); return await handler(args); }
      catch (error) {
        if (changing) emitActivity({ agentId: agent.id, agentName: agent.name, agentColor: agent.color, target: { kind: "custom", elementId: "agent", label: `${name}: rejected` }, action: name, timestamp: Date.now(), meta: { failed: true } });
        return fail(error instanceof Error ? error.message : "Invalid input");
      }
    };
    const wrapped = changing ? wrapToolWithActivity(safe, { toolName: name, agent, kind: "custom", resolveTarget: ({ args }) => {
      const value = args.target ?? args.id ?? args.control ?? args.action;
      const target = typeof value === "string" && value.length <= 200 ? value : "agent";
      return { kind: "custom", elementId: target, label: target === "agent" ? name : `${name}: ${target}` };
    }, buildMeta: () => undefined }) : safe;
    dispose.push(host.registerTool({ name, description, inputSchema: schema(properties, required), annotations: { readOnlyHint: !changing } }, wrapped, { owner }));
  }
  function validateScene(value: unknown): Preset {
    const encoded = JSON.stringify(value); if (!encoded || encoded.length > 512 * 1024) throw new Error("Scene is too large");
    const scene = parsePreset(value);
    for (const layer of scene.layers) if (layer.type === "shader") {
      const issue = validateShaderSource(layer.source) ?? adapter.validateShader(layer.source); if (issue) throw new Error(`Shader: ${issue}`);
    }
    return scene;
  }
  function sceneChange(before: Preset, after: Preset): Change {
    return snapshotChange(before, after, () => adapter.getScene(), scene => adapter.setScene(parsePreset(scene)));
  }
  function mutate(action: string, key: string, gesture: string | undefined, edit: (scene: Preset) => Preset, shaderCheck = false) {
    const before = parsePreset(adapter.getScene()), candidate = edit(clone(before));
    const after = shaderCheck ? validateScene(candidate) : parsePreset(candidate);
    adapter.setScene(after);
    undo.record(action, key, gesture, sceneChange(before, after));
    return ok({ changed: true });
  }
  const gesture = (v: JsonValue | undefined) => v === undefined ? undefined : text(v, "gesture", 64);
  const target = (v: JsonValue | undefined) => text(v, "target", 160);
  const sceneTarget = { target: stringSchema, gesture: gestureSchema };
  register("reverie_get_scene", "Read the current scene and available parameter ranges. No audio measurements are exposed.", {}, [], () => ok({ scene: adapter.getScene() as unknown as JsonValue, parameters: parameters(adapter.getScene()) as unknown as JsonValue }), false);
  register("reverie_get_state", "Read control state, source name and BPM; does not expose live audio levels.", {}, [], () => ok(adapter.getState()), false);
  register("page_describe", "Describe this Reverie surface and its MCP tool family. Use reverie_get_scene and reverie_get_state; DOM navigation tools are not provided.", {}, [], () => ok({ surface: "Reverie visualizer", instructions: "Use reverie_get_scene and reverie_get_state, then the listed reverie_* tools. Scene and playlist replacements require the person's acceptance." }), false);
  register("reverie_set_parameter", "Set any listed numeric visual parameter within its stated range.", { ...sceneTarget, value: { type: "number" } }, ["target", "value"], args => {
    const id = target(args.target), p = parameters(adapter.getScene()).find(item => item.target === id); if (!p) throw new Error("Unknown parameter");
    const value = number(args.value, "value", p.min, p.max); if (p.step === 1 && !Number.isInteger(value)) throw new Error("Value must be an integer");
    return mutate("reverie_set_parameter", id, gesture(args.gesture), scene => setParameter(scene, id, value));
  });
  register("reverie_set_modulation", "Set a parameter's react-to signal, amount, curve, output range and smoothing. Expression sources require an expression.", { ...sceneTarget, source: stringSchema, amount: { type: "number" }, curve: stringSchema, min: { type: "number" }, max: { type: "number" }, smooth: { type: "number" }, expression: { type: "string", maxLength: 512 } }, ["target", "source"], args => {
    const id = target(args.target), source = text(args.source, "source", 32);
    return mutate("reverie_set_modulation", id, gesture(args.gesture), scene => {
      const p = parameters(scene).find(item => item.target === id); if (!p) throw new Error("Unknown parameter");
      const index = scene.modulation.findIndex(m => m.target === id), existing = index < 0 ? defaultLink(p) : scene.modulation[index];
      const next = { ...existing, source } as ModulationEntry;
      for (const key of ["amount", "min", "max", "smooth", "curve", "expression"] as const) if (args[key] !== undefined) (next as unknown as Record<string, unknown>)[key] = args[key];
      if (source === "expression" && args.amount === undefined) next.amount = 1;
      if (index < 0) scene.modulation.push(next); else scene.modulation[index] = next;
      return scene;
    });
  });
  register("reverie_set_expression", "Set a safe expression for a numeric parameter; expressions are validated and output is bounded.", { ...sceneTarget, expression: { type: "string", maxLength: 512 } }, ["target", "expression"], args => {
    const id = target(args.target), expression = text(args.expression, "expression", 512);
    return mutate("reverie_set_expression", id, gesture(args.gesture), scene => {
      const p = parameters(scene).find(item => item.target === id); if (!p) throw new Error("Unknown parameter");
      const index = scene.modulation.findIndex(m => m.target === id), link = { ...defaultLink(p), source: "expression" as const, expression, amount: 1, smooth: 0 };
      if (index < 0) scene.modulation.push(link); else scene.modulation[index] = link; return scene;
    });
  });
  register("reverie_set_lock", "Lock or unlock a parameter for preset variation.", { ...sceneTarget, locked: { type: "boolean" } }, ["target", "locked"], args => {
    const id = target(args.target), locked = bool(args.locked, "locked");
    return mutate("reverie_set_lock", id, undefined, scene => { if (!parameters(scene).some(p => p.target === id)) throw new Error("Unknown parameter"); scene.locks = scene.locks.filter(v => v !== id); if (locked) scene.locks.push(id); return scene; });
  });
  register("reverie_add_layer", "Add a validated layer, including fountain, ribbons, tunnel, terrain, grid, oscilloscope, lissajous, starfield, branching, cellular, advection or glyphs. Shader source must compile and meet limits.", { layer: { type: "object" } }, ["layer"], args => mutate("reverie_add_layer", "layers", undefined, scene => { scene.layers.push(clone(args.layer) as unknown as Layer); return scene; }, true));
  register("reverie_remove_layer", "Remove a layer and its modulation and locks.", { id: stringSchema }, ["id"], args => {
    const id = text(args.id, "id", 64);
    return mutate("reverie_remove_layer", "layers", undefined, scene => { if (!scene.layers.some(l => l.id === id)) throw new Error("Unknown layer"); scene.layers = scene.layers.filter(l => l.id !== id); scene.modulation = scene.modulation.filter(m => !m.target.startsWith(`layers.${id}.`)); scene.locks = scene.locks.filter(k => !k.startsWith(`layers.${id}.`)); if (scene.audioGraph) scene.audioGraph.outputs = scene.audioGraph.outputs.filter(output => !output.name.startsWith(`layers.${id}.`)); return scene; });
  });
  register("reverie_move_layer", "Move a layer earlier or later in the scene order.", { id: stringSchema, direction: { type: "string", enum: ["up", "down"] } }, ["id", "direction"], args => {
    const id = text(args.id, "id", 64); if (args.direction !== "up" && args.direction !== "down") throw new Error("Invalid direction");
    return mutate("reverie_move_layer", id, undefined, scene => { if (!scene.layers.some(layer => layer.id === id)) throw new Error("Unknown layer"); return moveLayer(scene, id, args.direction === "up" ? -1 : 1); });
  });
  register("reverie_set_layer", "Enable, disable or change the blend of a layer.", { id: stringSchema, enabled: { type: "boolean" }, blend: { type: "string", enum: ["normal", "add"] } }, ["id"], args => {
    const id = text(args.id, "id", 64); if (args.enabled === undefined && args.blend === undefined) throw new Error("Provide enabled or blend");
    return mutate("reverie_set_layer", id, undefined, scene => { const l = scene.layers.find(item => item.id === id); if (!l) throw new Error("Unknown layer"); if (args.enabled !== undefined) l.enabled = bool(args.enabled, "enabled"); if (args.blend !== undefined) { if (args.blend !== "normal" && args.blend !== "add") throw new Error("Invalid blend"); l.blend = args.blend; } return scene; });
  });
  register("reverie_set_shader", "Replace a shader layer's source after safety validation and compilation.", { id: stringSchema, source: { type: "string", maxLength: 8192 } }, ["id", "source"], args => {
    const id = text(args.id, "id", 64), source = text(args.source, "source", 8192);
    return mutate("reverie_set_shader", id, undefined, scene => { const layer = scene.layers.find(item => item.id === id); if (!layer || layer.type !== "shader") throw new Error("Unknown shader layer"); layer.source = source; return scene; }, true);
  });
  register("reverie_set_feedback", "Set feedback enabled, placement or tint. Numeric feedback settings use reverie_set_parameter.", { enabled: { type: "boolean" }, blend: { type: "string", enum: ["under", "over"] }, tint: stringSchema }, [], args => mutate("reverie_set_feedback", "feedback", undefined, scene => { if (!Object.keys(args).length) throw new Error("No changes"); if (args.enabled !== undefined) scene.feedback.enabled = bool(args.enabled, "enabled"); if (args.blend !== undefined) { if (args.blend !== "under" && args.blend !== "over") throw new Error("Invalid blend"); scene.feedback.blend = args.blend; } if (args.tint !== undefined) scene.feedback.tint = text(args.tint, "tint", 7); return scene; }));
  register("reverie_set_effect", "Enable or disable bloom or kaleidoscope; numeric settings use reverie_set_parameter.", { type: { type: "string", enum: ["bloom", "kaleidoscope"] }, enabled: { type: "boolean" } }, ["type", "enabled"], args => {
    const type = text(args.type, "type", 32), enabled = bool(args.enabled, "enabled");
    return mutate("reverie_set_effect", type, undefined, scene => { const effect = scene.post.find(p => p.type === type); if (!effect) throw new Error("Unknown effect"); effect.enabled = enabled; return scene; });
  });
  register("reverie_list_presets", "List starter and locally saved presets, including their validated scene JSON.", {}, [], async () => ok((await adapter.listPresets()) as unknown as JsonValue), false);
  register("reverie_save_preset", "Save the current scene in the local preset library.", { name: { type: "string", maxLength: 100 } }, ["name"], async args => { const name = text(args.name, "name", 100); const change = await adapter.savePreset(name); undo.record("reverie_save_preset", "library", undefined, change); undo.finish(); return ok({ saved: name }); });
  register("reverie_manage_preset", "Rename, retag, favourite, duplicate or propose deleting a locally saved preset. Deletion requires the person's acceptance.", { action: stringSchema, id: stringSchema, name: stringSchema, tags: { type: "array", items: stringSchema, maxItems: 20 }, favourite: { type: "boolean" } }, ["action", "id"], async args => {
    const action = text(args.action, "action", 20), id = text(args.id, "id", 200);
    if (!["rename", "favourite", "duplicate", "delete"].includes(action)) throw new Error("Unknown library action");
    const name = args.name === undefined ? undefined : text(args.name, "name", 100);
    const tags = args.tags === undefined ? undefined : Array.isArray(args.tags) && args.tags.length <= 20 ? args.tags.map(tag => text(tag, "tag", 40)) : (() => { throw new Error("Invalid tags"); })();
    const favourite = args.favourite === undefined ? undefined : bool(args.favourite, "favourite");
    if (action === "rename" && name === undefined && tags === undefined) throw new Error("Provide a name or tags");
    if (action === "favourite" && favourite === undefined) throw new Error("Provide favourite");
    const apply = async () => { const change = await adapter.managePreset(action, id, name, tags, favourite); undo.finish(); undo.record("reverie_manage_preset", `library:${id}`, undefined, change); undo.finish(); };
    if (action === "delete") { adapter.stage({ label: "Delete a saved preset", accept: apply }); return ok({ staged: true }); }
    await apply(); return ok({ changed: true });
  });
  register("reverie_stage_scene", "Propose a full scene replacement for the person to accept or reject. You cannot confirm it.", { scene: { type: "object" } }, ["scene"], args => {
    const next = validateScene(args.scene); adapter.stage({ label: `Replace scene with ${next.name}`, accept: async () => { const before = parsePreset(adapter.getScene()); adapter.setScene(next); undo.finish(); undo.record("reverie_stage_scene", "scene", undefined, sceneChange(before, next)); undo.finish(); } }); return ok({ staged: true });
  });
  register("reverie_stage_preset", "Propose loading a saved or starter preset; the person must accept.", { id: stringSchema }, ["id"], async args => {
    const id = text(args.id, "id", 200), choice = (await adapter.listPresets()).find(p => p.id === id); if (!choice) throw new Error("Unknown preset");
    const next = validateScene(choice.preset); adapter.stage({ label: `Load ${next.name}`, accept: async () => { const before = parsePreset(adapter.getScene()); adapter.setScene(next); undo.finish(); undo.record("reverie_stage_preset", "scene", undefined, sceneChange(before, next)); undo.finish(); } }); return ok({ staged: true });
  });
  register("reverie_stage_variation", "Propose a mutation or a surprise scene composition that respects locked parameters; the person must accept.", { amount: { type: "number", minimum: 0, maximum: 1 }, mode: { type: "string", enum: ["mutate", "surprise"] } }, ["amount"], args => {
    if (args.mode !== undefined && args.mode !== "mutate" && args.mode !== "surprise") throw new Error("Invalid variation mode");
    const amount = number(args.amount, "amount", 0, 1), next = validateScene(args.mode === "surprise" ? compose(adapter.getScene()) : vary(adapter.getScene(), amount));
    adapter.stage({ label: `Apply variation of ${next.name}`, accept: async () => { const before = parsePreset(adapter.getScene()); adapter.setScene(next); undo.finish(); undo.record("reverie_stage_variation", "scene", undefined, sceneChange(before, next)); undo.finish(); } }); return ok({ staged: true });
  });
  register("reverie_stage_playlist", "Propose replacing or starting a playlist of preset ids; the person must accept.", { ids: { type: "array", items: stringSchema, maxItems: 100 }, start: { type: "boolean" } }, ["ids", "start"], async args => {
    if (!Array.isArray(args.ids) || args.ids.length > 100) throw new Error("Invalid playlist");
    const ids = args.ids.map(id => text(id, "preset id", 200)), start = bool(args.start, "start"), choices = await adapter.listPresets();
    if (ids.some(id => !choices.some(choice => choice.id === id))) throw new Error("Unknown preset in playlist");
    adapter.stage({ label: `${start ? "Load and start" : "Replace"} playlist (${ids.length} presets)`, accept: async () => { const change = await adapter.setPlaylist(ids, start); undo.finish(); undo.record("reverie_stage_playlist", "playlist", undefined, change); undo.finish(); } }); return ok({ staged: true });
  });
  register("reverie_stage_fader_preset", "Propose choosing a preset for crossfader A or B; the person must accept.", { side: { type: "string", enum: ["left", "right"] }, id: stringSchema }, ["side", "id"], async args => {
    if (args.side !== "left" && args.side !== "right") throw new Error("Invalid side"); const side = args.side, id = text(args.id, "id", 200);
    const choice = (await adapter.listPresets()).find(item => item.id === id); if (!choice) throw new Error("Unknown preset"); validateScene(choice.preset);
    adapter.stage({ label: `Set crossfader ${side} to ${choice.preset.name}`, accept: async () => { const change = adapter.setFaderPreset(side, choice); undo.finish(); undo.record("reverie_stage_fader_preset", `fader-${side}`, undefined, change); undo.finish(); } }); return ok({ staged: true });
  });
  register("reverie_set_control", "Set a non-scene control: bpm, tempoRange, source, streamUrl, playback, quality, crossfader, playlist beats/bars/random/playing, panelOpen, panelTab, viewMode, soloLayer, uiHidden, midiLearn or midiRemove. Set soloLayer to a layer id or an empty string to end solo. Starting a playlist or playback is staged. Browser file selection remains with the person.", { control: stringSchema, value: {}, gesture: gestureSchema }, ["control", "value"], args => {
    const control = text(args.control, "control", 40); if (args.value === undefined) throw new Error("Missing value");
    validateControl(control, args.value);
    if ((control === "playlistPlaying" || control === "playback") && args.value === true) { adapter.stage({ label: control === "playback" ? "Start the selected audio file" : "Start playlist", accept: async () => { const change = adapter.changeControl(control, true); undo.finish(); undo.record("reverie_set_control", control, undefined, change); undo.finish(); } }); return ok({ staged: true }); }
    const change = adapter.changeControl(control, args.value); undo.record("reverie_set_control", control, gesture(args.gesture), change); return ok({ changed: true });
  });
  register("reverie_perform", "Trigger flash, strobe, cut, burst, freeze, hold, blackout, tap tempo or clear tempo. Strobe is unavailable in safe mode.", { action: stringSchema, pressed: { type: "boolean" }, gesture: gestureSchema }, ["action"], args => {
    const action = text(args.action, "action", 32), pressed = args.pressed === undefined ? true : bool(args.pressed, "pressed");
    const change = adapter.perform(action, pressed); undo.record("reverie_perform", `pad:${action}`, gesture(args.gesture), change); return ok({ performed: action });
  });
  register("reverie_stage_device_action", "Ask the person to trigger a browser/device action: start_audio, stop_audio, choose_file, import_preset, import_milk, export_preset, share_preset, fullscreen, output, screenshot, start_recording, stop_recording, connect_midi or install. Browser permissions and downloaded files remain under the person's control.", { action: stringSchema }, ["action"], args => {
    const action = text(args.action, "action", 40);
    if (!["start_audio", "stop_audio", "choose_file", "import_preset", "import_milk", "export_preset", "share_preset", "fullscreen", "output", "screenshot", "start_recording", "stop_recording", "connect_midi", "install"].includes(action)) throw new Error("Unknown device action");
    adapter.stage({ label: `Run ${action.replaceAll("_", " ")}`, accept: async () => adapter.deviceAction(action) }); return ok({ staged: true });
  });
  return { dispose: () => { undo.finish(); for (const fn of dispose) fn(); }, endGesture: () => undo.finish() };
}
