import { describe, expect, it, vi } from "vitest";
import { FIRST_LIGHT, parsePreset } from "./preset";
import { defaultLink, flashingTarget, ModulationEvaluator, parameters, setParameter } from "./modulation";
import type { Signals } from "../audio/SignalSource";
const signals: Signals = { bass: .5, mid: 0, treble: 0, level: 0, beat: 0, beatPhase: 0, bpm: 0, bpmConfidence: 0, kick: 0, snare: 0, hat: 0, brightness: 0, flux: 0 };
const target = "colour.hue";
const descriptor = parameters(FIRST_LIGHT).find(p => p.target === target)!;
function evaluator(changes: Partial<ReturnType<typeof defaultLink>>) {
  const preset = structuredClone(FIRST_LIGHT);
  preset.modulation = [{ ...defaultLink(descriptor), source: "bass", amount: 1, smooth: 0, ...changes }];
  const mod = new ModulationEvaluator(); mod.configure(parsePreset(preset));
  return { mod, preset, binding: mod.bind(target) };
}
describe("modulation", () => {
  it("marks brightness, colour, feedback, bloom and layer outputs as flashing", () => {
    for (const target of ["colour.hue", "colour.lightness", "feedback.tint.red", "feedback.decay", "post.bloom.params.strength", "layers.any.params.intensity", "layers.any.params.opacity"]) expect(flashingTarget(target), target).toBe(true);
    expect(flashingTarget("camera.radius")).toBe(false);
  });
  it("keeps the fancy-audio light cap across scene reconfiguration", () => {
    const { mod, binding, preset } = evaluator({ source: "beat", amount: -.4, smooth: 0 });
    const active = { ...signals, beat: 0 }; const values: number[] = [];
    for (let i = 0; i < 12; i++) { active.beat = i % 2; mod.configure(preset); mod.evaluate(active, .05); values.push(binding.value); }
    let changes = 0; for (let i = 1; i < values.length; i++) if (Math.abs(values[i] - values[i - 1]) > .01) changes++;
    expect(changes).toBeLessThanOrEqual(3);
  });
  it("applies signed amount, curves and output limits", () => {
    const { mod, binding } = evaluator({ curve: "ease-in", amount: -.8, min: .4, max: .9 });
    mod.evaluate(signals, 1 / 60); expect(binding.value).toBeCloseTo(.5);
    const limited = evaluator({ amount: 1, min: .1, max: .8 });
    limited.mod.evaluate(signals, 1 / 60); expect(limited.binding.value).toBe(.8);
    const eased = evaluator({ curve: "ease-out", amount: -.4 });
    eased.mod.evaluate(signals, 1 / 60); expect(eased.binding.value).toBeCloseTo(.4);
    const smooth = evaluator({ curve: "smoothstep", amount: -.4 });
    smooth.mod.evaluate(signals, 1 / 60); expect(smooth.binding.value).toBeCloseTo(.5);
  });
  it("smooths consistently over time and reuses bindings", () => {
    const one = evaluator({ amount: -.5, smooth: 1 });
    const many = evaluator({ amount: -.5, smooth: 1 });
    one.mod.evaluate(signals, 1);
    for (let i = 0; i < 60; i++) many.mod.evaluate(signals, 1 / 60);
    expect(one.binding.value).toBeCloseTo(many.binding.value, 10);
    expect(one.mod.bind(target)).toBe(one.binding);
    one.mod.configure(one.preset); expect(one.mod.bind(target)).toBe(one.binding);
  });
  it("round-trips links and rejects unknown targets or unsafe values", () => {
    const { preset } = evaluator({ amount: -.4, smooth: .2 });
    expect(parsePreset(JSON.parse(JSON.stringify(preset))).modulation).toEqual(preset.modulation);
    expect(() => parsePreset({ ...preset, modulation: [{ ...preset.modulation[0], target: "missing" }] })).toThrow(/target/);
    expect(() => parsePreset({ ...preset, modulation: [{ ...preset.modulation[0], amount: Infinity }] })).toThrow(/settings/);
    const combined = parsePreset({ ...preset, modulation: [preset.modulation[0], { ...preset.modulation[0], smooth: 0 }] });
    const mod = new ModulationEvaluator(); mod.configure(combined); mod.evaluate(signals, 1);
    expect(mod.bind(target).value).toBeLessThan(.5);
  });
  it("edits base values without mutating the saved scene", () => {
    const updated = setParameter(FIRST_LIGHT, "feedback.tint.red", 0);
    expect(updated.feedback.tint).toBe("#00a4ff");
    expect(FIRST_LIGHT.feedback.tint).toBe("#b8a4ff");
    expect(setParameter(FIRST_LIGHT, "layers.orb.params.detail", 500).layers[0].params).toHaveProperty("detail", 32);
  });
  it("applies expressions directly, clamps output and falls back for non-finite results", () => {
    const expression = evaluator({ source: "expression", expression: "bass + sin(time)", amount: 1, smooth: 0 });
    expression.mod.evaluate(signals, 1 / 60, Math.PI / 2); expect(expression.binding.value).toBe(1);
    expression.mod.evaluate(signals, 1 / 60, 0); expect(expression.binding.value).toBe(.5);
    const broken = evaluator({ source: "expression", expression: "1 / (bass - .5)", min: .8, amount: 1 });
    broken.mod.evaluate(signals, 1 / 60); expect(broken.binding.value).toBe(descriptor.value);
    expect(() => parsePreset({ ...broken.preset, modulation: [{ ...broken.preset.modulation[0], expression: "constructor" }] })).toThrow(/expression/);
    expect(() => parsePreset({ ...broken.preset, modulation: [{ ...broken.preset.modulation[0], expression: undefined }] })).toThrow(/expression/);
  });
  it("reports numerical errors only on changes and recovers the live value", () => {
    const preset = structuredClone(FIRST_LIGHT), report = vi.fn();
    preset.modulation = [{ ...defaultLink(descriptor), source: "expression", expression: "1 / (bass - .5)", amount: 1 }];
    const mod = new ModulationEvaluator(report); mod.configure(parsePreset(preset));
    mod.evaluate(signals, .01); mod.evaluate(signals, .01);
    expect(report).toHaveBeenCalledTimes(1); expect(report).toHaveBeenLastCalledWith(target, true);
    mod.evaluate({ ...signals, bass: 1 }, .01);
    expect(report).toHaveBeenLastCalledWith(target, false); expect(mod.bind(target).value).toBe(1);
  });
});
