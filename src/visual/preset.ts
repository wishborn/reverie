import { parameters, validateModulation, type ModulationEntry } from "./modulation";
import { validateShaderSource } from "./shader";
import { compileWarpExpression } from "./expression";
import { validateSceneGraph } from "./graph";
import type { ModulationGraph } from "@particle-academy/fancy-audio/modulate";
export type WarpField = { dx: string; dy: string; zoom: string; rot: string };
export type WarpAxes = { zoomX: number; zoomY: number; swirlX: number; swirlY: number; rippleX: number; rippleY: number; tileX: number; tileY: number; foldX: number; foldY: number };
export const DEFAULT_WARP_AXES: WarpAxes = { zoomX: 1, zoomY: 1, swirlX: 0, swirlY: 0, rippleX: 0, rippleY: 0, tileX: 1, tileY: 1, foldX: 0, foldY: 0 };
export type Blend = "normal" | "add";
export const PROCEDURAL_TYPES = ["fountain", "ribbons", "tunnel", "terrain", "grid", "oscilloscope", "lissajous", "starfield", "branching", "cellular", "advection", "glyphs"] as const;
export type ProceduralType = typeof PROCEDURAL_TYPES[number];
export type AxisTransform = { scaleX: number; scaleY: number; scaleZ: number; shearX: number; shearY: number; shearZ: number; rotateX: number; rotateY: number; rotateZ: number; twistX: number; twistY: number; twistZ: number; waveX: number; waveY: number; waveZ: number };
export const DEFAULT_TRANSFORM: AxisTransform = { scaleX: 1, scaleY: 1, scaleZ: 1, shearX: 0, shearY: 0, shearZ: 0, rotateX: 0, rotateY: 0, rotateZ: 0, twistX: 0, twistY: 0, twistZ: 0, waveX: 0, waveY: 0, waveZ: 0 };
export type ProceduralLayer = { id: string; type: ProceduralType; enabled: boolean; blend: Blend; params: { count: number; size: number; speed: number; spread: number; react: number } };
export type Layer = (
  | { id: string; type: "geometry"; enabled: boolean; blend: Blend; params: { detail: number; bass: number; pulse: number } }
  | { id: string; type: "particles"; enabled: boolean; blend: Blend; params: { count: number; size: number; speed: number } }
  | { id: string; type: "spectrum"; enabled: boolean; blend: Blend; tintFromFeedback?: boolean; params: { bars: number; radius: number; opacity: number } }
  | { id: string; type: "shader"; enabled: boolean; blend: Blend; source: string; params: { intensity: number; scale: number; motion: number } }
  | ProceduralLayer
) & { transform?: AxisTransform };
export type PostEffect =
  | { type: "bloom"; enabled: boolean; params: { strength: number; radius: number; threshold: number } }
  | { type: "kaleidoscope"; enabled: boolean; params: { segments: number } };
export interface Preset {
  version: 2; name: string; tags: string[]; palette: { source: "fixed"; stops: string[] }; locks: string[]; layers: Layer[]; alwaysLimit?: boolean;
  feedback: { enabled: boolean; blend: "under" | "over"; zoom: number; rotate: number; swirl: number; decay: number; tint: string; offsetX: number; offsetY: number; centerX: number; centerY: number; warpField?: WarpField; warpAxes?: WarpAxes };
  post: PostEffect[];
  camera: { radius: number; orbitSpeed: number };
  colour: { hue: number; saturation: number; lightness: number };
  modulation: ModulationEntry[];
  audioGraph?: ModulationGraph;
}

/** Plain JSON: later preset storage can save this without serializing renderer objects. */
export const FIRST_LIGHT: Preset = {
  version: 2, name: "First light", tags: ["classic"], palette: { source: "fixed", stops: ["#b8a4ff"] }, locks: [],
  camera: { radius: 5.5, orbitSpeed: 0.35 },
  colour: { hue: 0.70, saturation: 0.65, lightness: 0.38 }, modulation: [],
  layers: [
    { id: "orb", type: "geometry", enabled: true, blend: "normal", params: { detail: 20, bass: 0.14, pulse: 0.10 } },
    { id: "swarm", type: "particles", enabled: true, blend: "add", params: { count: 900, size: 0.028, speed: 0.32 } },
    { id: "ring", type: "spectrum", enabled: true, blend: "add", params: { bars: 48, radius: 1.75, opacity: .42 } },
  ],
  feedback: { enabled: true, blend: "under", zoom: 1.004, rotate: 0.002, swirl: 0.004, decay: 0.94, tint: "#b8a4ff", offsetX: 0, offsetY: 0, centerX: .5, centerY: .5 },
  post: [
    { type: "bloom", enabled: true, params: { strength: 0.32, radius: 0.35, threshold: 0.58 } },
    { type: "kaleidoscope", enabled: false, params: { segments: 6 } },
  ],
};

type Rule = { min: number; max: number; integer?: boolean };
const PROCEDURAL_RULES = { count: { min: 16, max: 3000, integer: true }, size: { min: .005, max: .15 }, speed: { min: 0, max: 2 }, spread: { min: .25, max: 3 }, react: { min: 0, max: 1 } };
export const TRANSFORM_RULES: Record<keyof AxisTransform, Rule> = Object.fromEntries(Object.keys(DEFAULT_TRANSFORM).map(key => [key, key.startsWith("scale") ? { min: .1, max: 3 } : key.startsWith("rotate") ? { min: -3.14, max: 3.14 } : { min: -1, max: 1 }])) as Record<keyof AxisTransform, Rule>;
export const WARP_AXES_RULES: Record<keyof WarpAxes, Rule> = Object.fromEntries(Object.keys(DEFAULT_WARP_AXES).map(key => [key, key.startsWith("zoom") ? { min: .9, max: 1.1 } : key.startsWith("tile") ? { min: 1, max: 4 } : key.startsWith("fold") ? { min: 0, max: 1 } : key.startsWith("ripple") ? { min: -.05, max: .05 } : { min: -.1, max: .1 }])) as Record<keyof WarpAxes, Rule>;
export const LAYER_REGISTRY = {
  geometry: { detail: { min: 4, max: 32, integer: true }, bass: { min: 0, max: 0.3 }, pulse: { min: 0, max: 0.2 } },
  particles: { count: { min: 1, max: 3000, integer: true }, size: { min: 0.005, max: 0.1 }, speed: { min: 0, max: 1 } },
  spectrum: { bars: { min: 8, max: 128, integer: true }, radius: { min: 1.4, max: 3 }, opacity: { min: 0, max: 1 } },
  shader: { intensity: { min: 0, max: 1 }, scale: { min: 0.5, max: 2 }, motion: { min: 0, max: 2 } },
  fountain: PROCEDURAL_RULES, ribbons: PROCEDURAL_RULES, tunnel: PROCEDURAL_RULES, terrain: PROCEDURAL_RULES, grid: PROCEDURAL_RULES,
  oscilloscope: PROCEDURAL_RULES, lissajous: PROCEDURAL_RULES, starfield: PROCEDURAL_RULES, branching: PROCEDURAL_RULES, cellular: PROCEDURAL_RULES, advection: PROCEDURAL_RULES, glyphs: PROCEDURAL_RULES,
} satisfies Record<Layer["type"], Record<string, Rule>>;

export function newProceduralLayer(type: ProceduralType, id: string): Layer {
  return { id, type, enabled: true, blend: "add", params: { count: 1200, size: .035, speed: .5, spread: 1, react: .6 }, transform: { ...DEFAULT_TRANSFORM } };
}

function object(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${label} must be an object`);
  return value as Record<string, unknown>;
}
function keys(value: Record<string, unknown>, allowed: string[], label: string) {
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new Error(`unknown ${label}.${key}`);
}
function numeric(value: unknown, rule: Rule, label: string): void {
  if (typeof value !== "number" || !Number.isFinite(value) || value < rule.min || value > rule.max || (rule.integer && !Number.isInteger(value))) throw new Error(`${label} is out of range`);
}
function flag(value: unknown, label: string) { if (typeof value !== "boolean") throw new Error(`${label} must be boolean`); }
function fields(value: unknown, rules: Record<string, Rule>, label: string) {
  const params = object(value, label);
  for (const [key, rule] of Object.entries(rules)) numeric(params[key], rule, `${label}.${key}`);
  for (const key of Object.keys(params)) if (!Object.hasOwn(rules, key)) throw new Error(`unknown ${label}.${key}`);
}

/** Reject bad saved data before it can allocate GPU resources or reach shaders. */
export function parsePreset(input: unknown): Preset {
  const p = { ...object(input, "preset") };
  // Version 1 includes both the original and modulation-era scene formats.
  if (p.version === 1) {
    p.camera ??= FIRST_LIGHT.camera; p.colour ??= FIRST_LIGHT.colour; p.modulation ??= [];
    p.tags = []; p.palette = { source: "fixed", stops: ["#b8a4ff"] }; p.locks = []; p.version = 2;
  }
  keys(p, ["version", "name", "tags", "palette", "locks", "layers", "feedback", "post", "camera", "colour", "modulation", "audioGraph", "alwaysLimit"], "preset");
  if (p.alwaysLimit !== undefined) flag(p.alwaysLimit, "alwaysLimit");
  if (p.version !== 2 || typeof p.name !== "string" || !p.name.trim() || p.name.length > 100) throw new Error("invalid preset identity");
  if (!Array.isArray(p.layers) || p.layers.length > 12) throw new Error("invalid layers");
  const layerList = p.layers.map(raw => ({ ...object(raw, "layer") })); p.layers = layerList;
  const ids = new Set<string>();
  for (const raw of layerList) {
    const l = object(raw, "layer");
    if (l.type === "spectrum") { const params = { ...object(l.params, "spectrum") }; params.opacity ??= .42; l.params = params; }
    keys(l, l.type === "shader" ? ["id", "type", "enabled", "blend", "params", "source", "transform"] : l.type === "spectrum" ? ["id", "type", "enabled", "blend", "params", "tintFromFeedback", "transform"] : ["id", "type", "enabled", "blend", "params", "transform"], "layer");
    if (l.type === "spectrum" && l.tintFromFeedback !== undefined) flag(l.tintFromFeedback, "layer.tintFromFeedback");
    if (typeof l.id !== "string" || !/^[a-zA-Z0-9_-]{1,64}$/.test(l.id) || ids.has(l.id)) throw new Error("invalid or duplicate layer id");
    ids.add(l.id); flag(l.enabled, "layer.enabled");
    if (l.blend !== "normal" && l.blend !== "add") throw new Error("invalid layer blend");
    if (typeof l.type !== "string" || !Object.hasOwn(LAYER_REGISTRY, l.type)) throw new Error("unknown layer type");
    if (l.type === "shader") {
      if (typeof l.source !== "string") throw new Error("shader source must be text");
      const error = validateShaderSource(l.source);
      if (error) throw new Error(error);
    }
    fields(l.params, LAYER_REGISTRY[l.type as keyof typeof LAYER_REGISTRY], `layer.${l.type}`);
    if (l.transform !== undefined) fields(l.transform, TRANSFORM_RULES, "layer.transform");
  }
  const f = { ...object(p.feedback, "feedback") }; p.feedback = f;
  f.offsetX ??= 0; f.offsetY ??= 0; f.centerX ??= .5; f.centerY ??= .5;
  keys(f, ["enabled", "blend", "zoom", "rotate", "swirl", "decay", "tint", "offsetX", "offsetY", "centerX", "centerY", "warpField", "warpAxes"], "feedback"); flag(f.enabled, "feedback.enabled");
  if (f.blend !== "under" && f.blend !== "over") throw new Error("invalid feedback blend");
  for (const [key, rule] of Object.entries({ zoom: { min: 0.98, max: 1.02 }, rotate: { min: -0.02, max: 0.02 }, swirl: { min: -0.03, max: 0.03 }, decay: { min: 0, max: 0.98 } })) numeric(f[key], rule, `feedback.${key}`);
  for (const [key, rule] of Object.entries({ offsetX: { min: -.1, max: .1 }, offsetY: { min: -.1, max: .1 }, centerX: { min: 0, max: 1 }, centerY: { min: 0, max: 1 } })) numeric(f[key], rule, `feedback.${key}`);
  if (f.warpField !== undefined) {
    const field = object(f.warpField, "warpField"); keys(field, ["dx", "dy", "zoom", "rot"], "warpField");
    for (const key of ["dx", "dy", "zoom", "rot"]) {
      if (typeof field[key] !== "string") throw new Error("invalid warp expression");
      try { compileWarpExpression(field[key] as string); } catch { throw new Error("invalid warp expression"); }
    }
  }
  if (f.warpAxes !== undefined) fields(f.warpAxes, WARP_AXES_RULES, "feedback.warpAxes");
  if (typeof f.tint !== "string" || !/^#[0-9a-f]{6}$/i.test(f.tint)) throw new Error("invalid feedback tint");
  if (!Array.isArray(p.post) || p.post.length !== 2) throw new Error("invalid post chain");
  const types = new Set<string>();
  for (const raw of p.post) {
    const effect = object(raw, "effect"); keys(effect, ["type", "enabled", "params"], "effect"); flag(effect.enabled, "effect.enabled");
    if (typeof effect.type !== "string" || types.has(effect.type)) throw new Error("invalid effect type");
    types.add(effect.type);
    if (effect.type === "bloom") fields(effect.params, { strength: { min: 0, max: 0.5 }, radius: { min: 0, max: 1 }, threshold: { min: 0, max: 1 } }, "bloom");
    else if (effect.type === "kaleidoscope") fields(effect.params, { segments: { min: 2, max: 12, integer: true } }, "kaleidoscope");
    else throw new Error("unknown effect type");
  }
  fields(p.camera, { radius: { min: 3, max: 9 }, orbitSpeed: { min: 0, max: 2 } }, "camera");
  fields(p.colour, { hue: { min: 0, max: 1 }, saturation: { min: 0, max: 1 }, lightness: { min: 0.05, max: 0.8 } }, "colour");
  if (!Array.isArray(p.tags) || p.tags.length > 20 || p.tags.some(t => typeof t !== "string" || !t.trim() || t.length > 40)) throw new Error("invalid tags");
  const palette = object(p.palette, "palette"); keys(palette, ["source", "stops"], "palette");
  if (palette.source !== "fixed" || !Array.isArray(palette.stops) || palette.stops.length < 1 || palette.stops.length > 12 || palette.stops.some(c => typeof c !== "string" || !/^#[0-9a-f]{6}$/i.test(c))) throw new Error("invalid palette");
  if (!Array.isArray(p.locks) || p.locks.length > 256 || p.locks.some(t => typeof t !== "string")) throw new Error("invalid locks");
  const targets = new Set(parameters(p as unknown as Preset).map(item => item.target));
  if (p.locks.some(t => !targets.has(t)) || new Set(p.locks).size !== p.locks.length) throw new Error("invalid lock target");
  validateModulation(p as unknown as Preset);
  if (p.audioGraph !== undefined) {
    const graph = validateSceneGraph(p.audioGraph, p as unknown as Preset);
    if (!graph.ok) throw new Error(`invalid modulation graph: ${graph.errors.map(error => `${error.path}: ${error.message}`).join("; ")}`);
    p.audioGraph = graph.graph;
  }
  return structuredClone(p) as unknown as Preset;
}
