import { LAYER_REGISTRY, type Preset } from "./preset";
import type { Signals } from "../audio/SignalSource";
import { compileExpression, type Expression } from "./expression";

export const SOURCES = ["none", "bass", "mid", "treble", "level", "kick", "snare", "hat", "beat", "brightness", "expression"] as const;
export const CURVES = ["linear", "ease-in", "ease-out", "smoothstep"] as const;
export type ModulationEntry = { target: string; source: typeof SOURCES[number]; amount: number; curve: typeof CURVES[number]; min: number; max: number; smooth: number; expression?: string };
export type Parameter = { target: string; label: string; group: string; value: number; min: number; max: number; step: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

/** The registry is also the single source of bounds for the editor and evaluator. */
export function parameters(preset: Preset): Parameter[] {
  const out: Parameter[] = [];
  const add = (target: string, label: string, group: string, value: number, min: number, max: number, integer = false) =>
    out.push({ target, label, group, value, min, max, step: integer ? 1 : Number(((max - min) / 200).toPrecision(2)) });
  for (const layer of preset.layers) {
    const rules = LAYER_REGISTRY[layer.type] as Record<string, { min: number; max: number; integer?: boolean }>;
    for (const [key, value] of Object.entries(layer.params)) {
      const rule = rules[key]; add(`layers.${layer.id}.params.${key}`, key, layer.id, value, rule.min, rule.max, rule.integer);
    }
  }
  add("camera.radius", "Distance", "camera", preset.camera.radius, 3, 9);
  add("camera.orbitSpeed", "Orbit speed", "camera", preset.camera.orbitSpeed, 0, 2);
  add("colour.hue", "Hue", "colour", preset.colour.hue, 0, 1);
  add("colour.saturation", "Saturation", "colour", preset.colour.saturation, 0, 1);
  add("colour.lightness", "Lightness", "colour", preset.colour.lightness, 0.05, 0.8);
  for (const [key, min, max] of [["zoom", .98, 1.02], ["rotate", -.02, .02], ["swirl", -.03, .03], ["decay", 0, .98], ["offsetX", -.1, .1], ["offsetY", -.1, .1], ["centerX", 0, 1], ["centerY", 0, 1]] as const)
    add(`feedback.${key}`, key, "feedback", preset.feedback[key], min, max);
  for (const [index, channel] of ["red", "green", "blue"].entries())
    add(`feedback.tint.${channel}`, `Tint ${channel}`, "feedback", parseInt(preset.feedback.tint.slice(1 + index * 2, 3 + index * 2), 16) / 255, 0, 1);
  for (const effect of preset.post) {
    if (effect.type === "bloom") {
      add("post.bloom.params.strength", "Strength", "bloom", effect.params.strength, 0, .5);
      add("post.bloom.params.radius", "Radius", "bloom", effect.params.radius, 0, 1);
      add("post.bloom.params.threshold", "Threshold", "bloom", effect.params.threshold, 0, 1);
    } else add("post.kaleidoscope.params.segments", "Segments", "kaleidoscope", effect.params.segments, 2, 12, true);
  }
  return out;
}
export function defaultLink(p: Parameter): ModulationEntry {
  return { target: p.target, source: "none", amount: 0, curve: "linear", min: p.min, max: p.max, smooth: 0.1 };
}
export function validateModulation(preset: Preset) {
  if (!Array.isArray(preset.modulation) || preset.modulation.length > 256) throw new Error("invalid modulation array");
  const descriptors = new Map(parameters(preset).map(p => [p.target, p]));
  for (const link of preset.modulation) {
    if (!link || typeof link !== "object" || Object.keys(link).some(k => !["target", "source", "amount", "curve", "min", "max", "smooth", "expression"].includes(k))) throw new Error("invalid modulation");
    const p = descriptors.get(link.target);
    if (!p) throw new Error("invalid modulation target");
    if (!SOURCES.includes(link.source) || !CURVES.includes(link.curve) || !Number.isFinite(link.amount) || link.amount < -1 || link.amount > 1 || !Number.isFinite(link.min) || !Number.isFinite(link.max) || link.min < p.min || link.max > p.max || link.min > link.max || !Number.isFinite(link.smooth) || link.smooth < 0 || link.smooth > 5) throw new Error("invalid modulation settings");
    if (link.source === "expression" && typeof link.expression !== "string") throw new Error("missing expression");
    if (link.expression !== undefined) {
      if (typeof link.expression !== "string") throw new Error("invalid expression");
      try { compileExpression(link.expression); } catch (error) { throw new Error(`invalid expression: ${error instanceof Error ? error.message : "syntax error"}`); }
    }
  }
}
export function setParameter(preset: Preset, target: string, value: number): Preset {
  const p = parameters(preset).find(item => item.target === target);
  if (!p || !Number.isFinite(value)) return preset;
  const next = structuredClone(preset); value = clamp(value, p.min, p.max);
  if (p.step === 1) value = Math.round(value);
  const parts = target.split(".");
  if (parts[0] === "layers") {
    const layer = next.layers.find(l => l.id === parts[1])!;
    (layer.params as unknown as Record<string, number>)[parts[3]] = value;
  } else if (parts[0] === "post") {
    const effect = next.post.find(e => e.type === parts[1])!;
    (effect.params as unknown as Record<string, number>)[parts[3]] = value;
  } else if (parts[0] === "feedback" && parts[1] === "tint") {
    const i = ["red", "green", "blue"].indexOf(parts[2]);
    const hex = Math.round(value * 255).toString(16).padStart(2, "0");
    next.feedback.tint = next.feedback.tint.slice(0, 1 + i * 2) + hex + next.feedback.tint.slice(3 + i * 2);
  } else {
    const section = next[parts[0] as "camera" | "colour" | "feedback"] as unknown as Record<string, number>;
    section[parts[1]] = value;
  }
  return next;
}
type RuntimeLink = { link: ModulationEntry; current: number; expression?: Expression; valid: boolean };
export type Binding = { value: number; base: number; p: Parameter; links: RuntimeLink[]; expressionFailed: boolean };
/** Bindings and signal reads are reused. Allocation happens only when the scene JSON changes. */
export class ModulationEvaluator {
  private readonly byTarget = new Map<string, Binding>();
  private readonly expressions = new Map<string, Expression>();
  private bindings: Binding[] = [];
  constructor(private readonly reportExpression?: (target: string, failed: boolean) => void) {}
  configure(preset: Preset) {
    this.bindings = parameters(preset).map(p => {
      let b = this.byTarget.get(p.target);
      if (!b) { b = { value: p.value, base: p.value, p, links: [], expressionFailed: false }; this.byTarget.set(p.target, b); }
      b.base = p.value; b.p = p;
      const previous = b.links;
      b.links = preset.modulation.filter(link => link.target === p.target).map((link, index) => {
        let expression: Expression | undefined;
        if (link.source === "expression" && typeof link.expression === "string") {
          expression = this.expressions.get(link.expression);
          if (!expression) {
            try { expression = compileExpression(link.expression); if (this.expressions.size >= 512) this.expressions.clear(); this.expressions.set(link.expression, expression); } catch { /* Invalid in-memory data falls back to base. */ }
          }
        }
        return { link, current: previous[index]?.current ?? 0, expression, valid: false };
      });
      return b;
    });
  }
  bind(target: string): Binding {
    const b = this.byTarget.get(target);
    if (!b) throw new Error(`Unknown parameter ${target}`);
    return b;
  }
  evaluate(signals: Readonly<Signals>, dt: number, time = 0) {
    for (let i = 0; i < this.bindings.length; i++) {
      const b = this.bindings[i], p = b.p;
      let value = b.base;
      let expressionFailed = false;
      for (let j = 0; j < b.links.length; j++) {
        const state = b.links[j], m = state.link;
        if (m.source === "none") { state.current = 0; continue; }
        if (m.source === "expression") {
          const result = state.expression?.(signals, time);
          state.valid = result !== undefined && Number.isFinite(result);
          if (state.valid) value += (result! - b.base) * m.amount;
          else expressionFailed = true;
          continue;
        }
        let s = clamp(signals[m.source], 0, 1);
        if (m.curve === "ease-in") s *= s;
        else if (m.curve === "ease-out") s = 1 - (1 - s) * (1 - s);
        else if (m.curve === "smoothstep") s = s * s * (3 - 2 * s);
        const delta = s * m.amount * (p.max - p.min);
        const alpha = m.smooth <= 0 ? 1 : 1 - Math.exp(-Math.max(0, dt) / m.smooth);
        state.current += (delta - state.current) * alpha;
        value += state.current;
      }
      if (b.expressionFailed !== expressionFailed) {
        b.expressionFailed = expressionFailed;
        this.reportExpression?.(p.target, expressionFailed);
      }
      if (expressionFailed) { b.value = b.base; continue; }
      for (let j = 0; j < b.links.length; j++) {
        const state = b.links[j], m = state.link;
        if (m.source !== "none" && (m.source !== "expression" || state.valid)) value = clamp(value, m.min, m.max);
      }
      value = clamp(value, p.min, p.max);
      b.value = p.step === 1 ? Math.round(value) : value;
    }
  }
}
