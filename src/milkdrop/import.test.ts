import { describe, expect, it } from "vitest";
import { importMilk, MAX_MILK_BYTES, parseMilk, translateMilkExpression } from "./import";
import { compileExpression } from "../visual/expression";
import { ModulationEvaluator } from "../visual/modulation";
import { protectPresetOutput, WarpGrid } from "../visual/warpField";
import { decodePreset, encodePreset } from "../presets/share";
import { parsePreset } from "../visual/preset";
import { blendPresets } from "../presets/blend";
import { FIRST_LIGHT } from "../visual/preset";
import type { Signals } from "../audio/SignalSource";
import { Performer } from "../perform/performer";
import { FinalLimiter, MAX_OUTPUT_CHANGE_PER_SECOND } from "../visual/FinalLimiter";

// Original, deliberately small fixtures written for these tests; not community presets.
const classic = `[preset00]
MILKDROP_PRESET_VERSION=201
fZoom=1.01
fRot=0.01
fDecay=0.95
fWarp=0.5
cx=0.4
dx=0.01
wave_r=0.8
wave_g=0.2
wave_b=0.4
fWaveAlpha=0.65
shapecode_0_enabled=1
wavecode_0_enabled=1
per_frame_1=zoom=zoom+0.005*sin(time); q1=above(bass,0.5);
per_frame_2=wave_r=if(q1,0.9,0.2); decay=clamp(decay+0.01*treb,0,1);
per_pixel_1=dx=0.02*sin(y*6+time); dy=0.01*cos(x*6);
per_pixel_2=zoom=zoom+0.01*q1*rad;
warp_1=\`shader_body {
warp_2=\`ret=float3(0.2,0.4,0.8);
warp_3=\`}
`;
const signals: Signals = { bass: .8, mid: .2, treble: .4, level: .5, beat: .5, beatPhase: 0, bpm: 100, bpmConfidence: 1, kick: 0, snare: 0, hat: 0, brightness: .5, flux: 0 };

describe("MilkDrop import", () => {
  it("translates original classic fixture into bounded layers, equations and a feedback mesh", () => {
    const { preset, report } = importMilk(classic, "Home experiment.milk");
    expect(preset.name).toBe("Home experiment"); expect(preset.alwaysLimit).toBe(true);
    expect(preset.feedback.zoom).toBeCloseTo(1 / 1.01); expect(preset.feedback.rotate).toBe(.01);
    expect(preset.feedback.centerX).toBe(.4); expect(preset.feedback.offsetX).toBe(.01);
    expect(preset.feedback.tint).toBe("#cc3366");
    expect(preset.layers[0]).toMatchObject({ params: { opacity: .65 }, tintFromFeedback: true });
    expect(preset.layers.map(l => l.type)).toEqual(["spectrum", "geometry", "spectrum", "shader"]);
    expect(preset.modulation.some(m => m.target === "feedback.zoom")).toBe(true);
    expect(preset.modulation.some(m => m.target === "feedback.tint.red")).toBe(true);
    const mod = new ModulationEvaluator(); mod.configure(preset); mod.evaluate(signals, 1 / 60, 0);
    expect(mod.bind("feedback.tint.red").value).toBeCloseTo(.9);
    expect(mod.bind("feedback.zoom").value).toBeCloseTo(1 / 1.01);
    const grid = new WarpGrid(); grid.configure(preset.feedback.warpField); grid.update(signals, 0, 1 / 60, false);
    expect(Array.from(grid.data).some(n => Math.abs(n) > .0001)).toBe(true);
    expect(Math.max(...Array.from(grid.data).map(Math.abs))).toBeLessThanOrEqual(.1);
    grid.update(signals, 1, 1 / 60, true); expect(Array.from(grid.data).every(n => n === 0)).toBe(true);
    expect(report.exact.length).toBeGreaterThan(0); expect(report.approximated.join(" ")).toMatch(/per-pixel/);
  });
  it("maps nested MilkDrop functions and safely resolves only known identifiers", () => {
    const out = translateMilkExpression("if(above(treb,0.3),sqr(bass),pow(2,3))+1e-3", Object.create(null));
    expect(compileExpression(out)(signals, 0)).toBeCloseTo(.641);
    expect(compileExpression(translateMilkExpression("asin(0)+acos(1)+atan(0)+log(1)+log10(100)", Object.create(null)))(signals, 0)).toBeCloseTo(2);
    expect(() => translateMilkExpression("constructor.constructor(1)", Object.create(null))).toThrow();
    expect(() => translateMilkExpression("rand(10)", Object.create(null))).toThrow(/unsupported/);
    expect(() => compileExpression("x")).toThrow(/Unknown/);
  });
  it("records unsupported HLSL, stateful code and unknown fields without executing them", () => {
    const { preset, report } = importMilk(`[preset00]\nper_frame_1=q1=q1+1; zoom=constructor.constructor(1);\nunknown_setting=7\ncomp_1=\`shader_body { ret=malicious(); }`);
    expect(report.skipped.join(" ")).toMatch(/unsupported variable q1/);
    expect(report.skipped.join(" ")).toMatch(/unsupported variable constructor|unsupported function constructor/);
    expect(report.skipped.join(" ")).toMatch(/unsupported HLSL/);
    expect(preset.layers.some(l => l.type === "shader")).toBe(false);
    expect(preset.modulation.length).toBe(0);
  });
  it("translates only a strictly recognized feedback shader and skips malformed shader bodies", () => {
    const translated = importMilk("[preset00]\ncomp_1=`shader_body { ret=tex2D(sampler_main,uv).xyz; }");
    expect(translated.preset.layers.find(layer => layer.type === "shader")).toMatchObject({ source: expect.stringContaining("uFeedback") });
    const malformed = importMilk("[preset00]\ncomp_1=`shader_body { ret=float3(.1,.2,.3);");
    expect(malformed.preset.layers.some(layer => layer.type === "shader")).toBe(false);
    expect(malformed.report.skipped.join(" ")).toMatch(/unsupported HLSL/);
  });
  it("does not keep an earlier equation when a later replacement is unsupported", () => {
    const { preset, report } = importMilk("[preset00]\nper_frame_1=zoom=1+0.01*bass; zoom=rand(1);\nper_pixel_1=dx=0.01*x; dx=unknown;");
    expect(preset.modulation.some(link => link.target === "feedback.zoom")).toBe(false);
    expect(preset.feedback.warpField).toBeUndefined();
    expect(report.skipped.join(" ")).toMatch(/unsupported/);
  });
  it("rejects malformed and oversized files, unsafe saved warp expressions and duplicate shapes of data", () => {
    expect(() => parseMilk("zoom=1")).toThrow(/section/);
    expect(() => parseMilk("[preset00]\nnot a pair")).toThrow(/Malformed/);
    expect(() => parseMilk("[preset00]\nzoom=1\n[preset01]\nzoom=2")).toThrow(/multiple/);
    expect(() => importMilk("[preset00]\nshapecode_0_enabled=bad")).toThrow(/numeric/);
    expect(() => parseMilk(`[preset00]\n${"a".repeat(MAX_MILK_BYTES)}`)).toThrow(/256 KiB/);
    const { preset } = importMilk(classic);
    expect(() => parsePreset({ ...preset, feedback: { ...preset.feedback, warpField: { ...preset.feedback.warpField, dx: "constructor" } } })).toThrow(/warp expression/);
  });
  it("round-trips the translated preset through JSON and share links, preserving the limiter in blends", async () => {
    const { preset } = importMilk(classic);
    expect(parsePreset(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    expect(await decodePreset(await encodePreset(preset))).toEqual(preset);
    expect(blendPresets(preset, FIRST_LIGHT, .5).preset.alwaysLimit).toBe(true);
    const performer = new Performer(); performer.setSafe(false, 0); protectPresetOutput(preset, performer);
    expect(performer.limited()).toBe(true);
    expect(new FinalLimiter(true).advance(.05, performer.limited())).toBeCloseTo(.05 * MAX_OUTPUT_CHANGE_PER_SECOND);
    const old = structuredClone(FIRST_LIGHT) as unknown as { feedback: Record<string, unknown> };
    delete old.feedback.offsetX; delete old.feedback.offsetY; delete old.feedback.centerX; delete old.feedback.centerY;
    expect(parsePreset(old).feedback.centerX).toBe(.5);
    const oldSpectrum = structuredClone(FIRST_LIGHT) as unknown as { layers: Array<{ type: string; params: Record<string, number> }> };
    delete oldSpectrum.layers.find(layer => layer.type === "spectrum")!.params.opacity;
    expect(parsePreset(oldSpectrum).layers[2].params).toHaveProperty("opacity", .42);
    expect(oldSpectrum.layers[2].params).not.toHaveProperty("opacity");
  });
});
