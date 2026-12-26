import { DEFAULT_TRANSFORM, DEFAULT_WARP_AXES, type AxisTransform, type Preset, type WarpAxes } from "../visual/preset";
import { parameters } from "../visual/modulation";
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mixHex = (a: string, b: string, t: number) => "#" + [1,3,5].map(i => Math.round(lerp(parseInt(a.slice(i,i+2),16), parseInt(b.slice(i,i+2),16),t)).toString(16).padStart(2,"0")).join("");
export interface BlendFrame { preset: Preset; weights: Record<string, number> }
/** Interpolate numeric settings and cross-dissolve layers. Final output still passes through the safety limiter. */
export function blendPresets(from: Preset, to: Preset, progress: number): BlendFrame {
  const t = Math.max(0, Math.min(1, progress));
  if (t === 0) return { preset: structuredClone(from), weights: Object.fromEntries(from.layers.map(l => [l.id, l.enabled ? 1 : 0])) };
  if (t === 1) return { preset: structuredClone(to), weights: Object.fromEntries(to.layers.map(l => [l.id, l.enabled ? 1 : 0])) };
  const result = structuredClone(to), weights: Record<string, number> = {};
  if (from.alwaysLimit || to.alwaysLimit) result.alwaysLimit = true;
  const source = new Map(from.layers.map(l => [l.id, l]));
  const used = new Set([...from.layers, ...to.layers].map(layer => layer.id));
  const renamed = new Map<string, string>();
  result.layers = [];
  for (const target of to.layers) {
    const old = source.get(target.id);
    if (old && old.type === target.type && old.blend === target.blend && !(old.type === "shader" && target.type === "shader" && old.source !== target.source)) {
      source.delete(target.id);
      const layer = structuredClone(target); layer.enabled = old.enabled || target.enabled;
      const params = layer.params as unknown as Record<string, number>;
      const a = old.params as unknown as Record<string, number>;
      for (const key of Object.keys(params)) { const v = lerp(a[key], params[key], t); params[key] = ["detail", "count", "bars"].includes(key) ? Math.round(v) : v; }
      if (layer.type !== "shader" && (old.transform || layer.transform)) {
        const sourceTransform = old.transform ?? DEFAULT_TRANSFORM, destTransform = layer.transform ?? DEFAULT_TRANSFORM;
        layer.transform = Object.fromEntries((Object.keys(DEFAULT_TRANSFORM) as (keyof AxisTransform)[]).map(key => [key, lerp(sourceTransform[key], destTransform[key], t)])) as AxisTransform;
      }
      result.layers.push(layer); weights[layer.id] = lerp(old.enabled ? 1 : 0, target.enabled ? 1 : 0, t);
    } else {
      const layer = structuredClone(target); result.layers.push(layer); weights[layer.id] = target.enabled ? t : 0;
      if (old) {
        source.delete(target.id);
        const outgoing = structuredClone(old);
        const stem = `${old.id.slice(0, 45)}__out`; let id = stem, suffix = 1;
        while (used.has(id)) id = `${stem}_${suffix++}`;
        used.add(id); renamed.set(old.id, id); outgoing.id = id;
        result.layers.unshift(outgoing); weights[outgoing.id] = old.enabled ? 1 - t : 0;
      }
    }
  }
  for (const old of source.values()) { result.layers.unshift(structuredClone(old)); weights[old.id] = old.enabled ? 1 - t : 0; }
  // A transition can temporarily contain both scenes. Keep all incoming layers
  // and only as many outgoing layers as the preset/renderer limit allows.
  if (result.layers.length > 12) {
    const incoming = new Set(to.layers.map(layer => layer.id));
    const outgoing = result.layers.filter(layer => !incoming.has(layer.id));
    const capacity = 12 - to.layers.length;
    const keep = new Set((capacity > 0 ? outgoing.slice(-capacity) : []).map(layer => layer.id));
    result.layers = result.layers.filter(layer => incoming.has(layer.id) || keep.has(layer.id));
  }
  for (const key of ["radius", "orbitSpeed"] as const) result.camera[key] = lerp(from.camera[key], to.camera[key], t);
  for (const key of ["hue", "saturation", "lightness"] as const) result.colour[key] = lerp(from.colour[key], to.colour[key], t);
  for (const key of ["zoom", "rotate", "swirl", "decay", "offsetX", "offsetY", "centerX", "centerY"] as const) result.feedback[key] = lerp(from.feedback[key], to.feedback[key], t);
  if (from.feedback.warpAxes || to.feedback.warpAxes) {
    const a = from.feedback.warpAxes ?? DEFAULT_WARP_AXES, b = to.feedback.warpAxes ?? DEFAULT_WARP_AXES;
    result.feedback.warpAxes = Object.fromEntries((Object.keys(DEFAULT_WARP_AXES) as (keyof WarpAxes)[]).map(key => [key, lerp(a[key], b[key], t)])) as WarpAxes;
  }
  result.feedback.tint = mixHex(from.feedback.tint, to.feedback.tint, t);
  result.feedback.decay = lerp(from.feedback.enabled ? from.feedback.decay : 0, to.feedback.enabled ? to.feedback.decay : 0, t);
  result.feedback.enabled = from.feedback.enabled || to.feedback.enabled;
  result.feedback.blend = t < .5 ? from.feedback.blend : to.feedback.blend;
  for (const target of result.post) {
    const old = from.post.find(p => p.type === target.type);
    if (!old || old.type !== target.type) continue;
    if (old.type === "bloom" && target.type === "bloom") {
      target.params.strength = lerp(old.enabled ? old.params.strength : 0, target.enabled ? target.params.strength : 0, t);
      target.params.radius = lerp(old.params.radius, target.params.radius, t); target.params.threshold = lerp(old.params.threshold, target.params.threshold, t);
      target.enabled = old.enabled || target.enabled;
    } else if (old.type === "kaleidoscope" && target.type === "kaleidoscope") {
      target.params.segments = Math.round(lerp(old.params.segments, target.params.segments, t)); target.enabled = t < .5 ? old.enabled : target.enabled;
    }
  }
  // Fade independent signal links in and out; matching links interpolate their settings.
  const remaining = structuredClone(from.modulation).map(link => {
    const parts = link.target.split("."); const id = parts[0] === "layers" ? renamed.get(parts[1]) : undefined;
    if (id) { parts[1] = id; link.target = parts.join("."); }
    return link;
  });
  const bounds = new Map(parameters(result).map(parameter => [parameter.target, parameter]));
  const links = to.modulation.map(link => {
    const index = remaining.findIndex(old => old.target === link.target && old.source === link.source && old.curve === link.curve && (link.source !== "expression" || old.expression === link.expression));
    if (index < 0) {
      const bound = bounds.get(link.target);
      return { ...link, amount: link.amount * t, min: lerp(bound?.min ?? link.min, link.min, t), max: lerp(bound?.max ?? link.max, link.max, t) };
    }
    const old = remaining.splice(index, 1)[0];
    return { ...link, amount: lerp(old.amount, link.amount, t), min: lerp(old.min, link.min, t), max: lerp(old.max, link.max, t), smooth: lerp(old.smooth, link.smooth, t) };
  });
  const ids = new Set(result.layers.map(l => l.id));
  for (const old of remaining) {
    if (!old.target.startsWith("layers.") || ids.has(old.target.split(".")[1])) {
      const bound = bounds.get(old.target);
      links.push({ ...old, amount: old.amount * (1 - t), min: lerp(bound?.min ?? old.min, old.min, 1 - t), max: lerp(bound?.max ?? old.max, old.max, 1 - t) });
    }
  }
  result.modulation = links;
  return { preset: result, weights };
}
export function nextIndex(current: number, length: number, random: boolean, rng: () => number = Math.random): number {
  if (length < 2) return 0;
  if (current < 0 || current >= length) return random ? Math.floor(rng() * length) : 0;
  if (!random) return (current + 1) % length;
  const offset = 1 + Math.floor(rng() * (length - 1));
  return (current + offset) % length;
}
