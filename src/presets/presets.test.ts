import { describe, expect, it } from "vitest";
import { FIRST_LIGHT, parsePreset } from "../visual/preset";
import { defaultLink, parameters, setParameter } from "../visual/modulation";
import { decodePreset, encodePreset } from "./share";
import { blendPresets, nextIndex } from "./blend";
import { compose, STARTERS, vary } from "./starters";
import { PROCEDURAL_TYPES, newProceduralLayer } from "../visual/preset";
import { SHADER_LOOKS } from "../visual/shaderSources";

describe("preset migration and sharing", () => {
  it("validates and round-trips a sound graph through JSON and share links", async () => {
    const preset = parsePreset({ ...FIRST_LIGHT, audioGraph: { version: 1, nodes: [{ id: "low", type: "signal", signal: "band.low" }], outputs: [{ name: "colour.hue", from: "low", flashing: true }] } });
    expect(parsePreset(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    expect(await decodePreset(await encodePreset(preset))).toEqual(preset);
    expect(() => parsePreset({ ...preset, audioGraph: { ...preset.audioGraph!, outputs: [{ name: "colour.hue", from: "low", flashing: false }] } })).toThrow(/flashing/);
    expect(() => parsePreset({ ...preset, audioGraph: { ...preset.audioGraph!, outputs: [{ name: "missing", from: "low", flashing: true }] } })).toThrow(/Unknown scene parameter/);
  });
  it("removes graph outputs for layers replaced by Surprise", () => {
    const preset = parsePreset({ ...FIRST_LIGHT, audioGraph: { version: 1, nodes: [{ id: "low", type: "signal", signal: "band.low" }], outputs: [{ name: "layers.orb.params.bass", from: "low", flashing: true }] } });
    const next = compose(preset, () => .2);
    expect(next.audioGraph?.outputs).toEqual([]);
    expect(() => parsePreset(next)).not.toThrow();
  });
  it("migrates both older v1 shapes and rejects future versions", () => {
    const { tags: _tags, palette: _palette, locks: _locks, ...v1 } = FIRST_LIGHT;
    const older = { ...v1, version: 1 };
    expect(parsePreset(older)).toMatchObject({ version: 2, tags: [], locks: [], colour: FIRST_LIGHT.colour });
    const { camera: _camera, colour: _colour, modulation: _modulation, ...original } = older;
    expect(parsePreset(original)).toMatchObject({ version: 2, camera: FIRST_LIGHT.camera, colour: FIRST_LIGHT.colour, modulation: [] });
    expect(() => parsePreset({ ...FIRST_LIGHT, version: 999 })).toThrow(/identity/);
    expect(() => parsePreset({ ...FIRST_LIGHT, locks: ["bad"] })).toThrow(/lock/);
  });
  it("round-trips unicode, modulation, tags and locks in a URL-safe fragment", async () => {
    const preset = structuredClone(FIRST_LIGHT); preset.name = "夜 ✨"; preset.tags = ["soft", "夜"];
    preset.locks = ["colour.hue"]; preset.modulation = [{ target: "colour.hue", source: "bass", amount: .3, curve: "ease-in", min: 0, max: 1, smooth: .1 }];
    const encoded = await encodePreset(preset);
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(await decodePreset(encoded)).toEqual(preset);
    await expect(decodePreset("?invalid")).rejects.toThrow(/link/);
  });
  it("round-trips expressions in preset JSON and links, rejecting invalid saved expressions", async () => {
    const preset = structuredClone(FIRST_LIGHT);
    preset.modulation = [{ target: "colour.hue", source: "expression", expression: "beat > .8 ? 1 : .2", amount: 1, curve: "linear", min: 0, max: 1, smooth: 0 }];
    expect(parsePreset(JSON.parse(JSON.stringify(preset)))).toEqual(preset);
    expect(await decodePreset(await encodePreset(preset))).toEqual(preset);
    const bad = structuredClone(preset); bad.modulation[0].expression = "constructor";
    await expect(encodePreset(bad)).rejects.toThrow(/expression/);
    const compressed = await new Response(new Blob([JSON.stringify(bad)]).stream().pipeThrough(new CompressionStream("deflate"))).arrayBuffer();
    const untrusted = Buffer.from(compressed).toString("base64url");
    await expect(decodePreset(untrusted)).rejects.toThrow(/expression/);
  });
});
describe("preset changes", () => {
  it("interpolates numbers and cross-dissolves layers with exact endpoints", () => {
    const target = structuredClone(STARTERS[1]); target.layers[2].enabled = false;
    const middle = blendPresets(FIRST_LIGHT, target, .5);
    expect(middle.preset.colour.hue).toBeCloseTo((FIRST_LIGHT.colour.hue + target.colour.hue) / 2);
    expect(middle.weights.ring).toBe(.5);
    expect(blendPresets(FIRST_LIGHT, target, 0).preset).toEqual(FIRST_LIGHT);
    expect(blendPresets(FIRST_LIGHT, target, 1).preset).toEqual(target);
    const removed = structuredClone(target); removed.layers = removed.layers.filter(l => l.id !== "ring");
    expect(blendPresets(FIRST_LIGHT, removed, .25).weights.ring).toBe(.75);
    const differentType = structuredClone(target);
    const withLink = structuredClone(FIRST_LIGHT);
    withLink.modulation = [{ target: "layers.orb.params.bass", source: "bass", amount: .5, curve: "linear", min: 0, max: .3, smooth: 0 }];
    differentType.layers[0] = { id: "orb", type: "particles", enabled: true, blend: "add", params: { count: 100, size: .03, speed: .3 } };
    const cross = blendPresets(withLink, parsePreset(differentType), .25);
    expect(cross.weights.orb).toBe(.25); expect(cross.weights.orb__out).toBe(.75);
    expect(cross.preset.layers.some(layer => layer.id === "orb__out")).toBe(true);
    expect(cross.preset.modulation[0].target).toBe("layers.orb__out.params.bass");
  });
  it("fades modulation contributions as looks change", () => {
    const from = structuredClone(FIRST_LIGHT), to = structuredClone(FIRST_LIGHT);
    from.modulation = [{ target: "colour.hue", source: "bass", amount: .8, curve: "linear", min: 0, max: 1, smooth: .1 }];
    to.modulation = [{ ...from.modulation[0], amount: .2 }];
    expect(blendPresets(from, to, .5).preset.modulation[0].amount).toBeCloseTo(.5);
  });
  it("crossfades different expressions rather than replacing them at the start", () => {
    const from = structuredClone(FIRST_LIGHT), to = structuredClone(FIRST_LIGHT);
    from.modulation = [{ target: "colour.hue", source: "expression", expression: "bass", amount: 1, curve: "linear", min: 0, max: 1, smooth: 0 }];
    to.modulation = [{ ...from.modulation[0], expression: "treble" }];
    const links = blendPresets(from, to, .25).preset.modulation;
    expect(links.find(link => link.expression === "bass")?.amount).toBe(.75);
    expect(links.find(link => link.expression === "treble")?.amount).toBe(.25);
  });
  it("cross-dissolves different shader sources with the same layer id", () => {
    const from = structuredClone(FIRST_LIGHT), to = structuredClone(FIRST_LIGHT);
    from.layers.push({ id: "custom", type: "shader", enabled: true, blend: "normal", source: SHADER_LOOKS.Metaballs, params: { intensity: .8, scale: 1, motion: 1 } });
    to.layers.push({ id: "custom", type: "shader", enabled: true, blend: "normal", source: SHADER_LOOKS.Fractal, params: { intensity: .8, scale: 1, motion: 1 } });
    const frame = blendPresets(from, to, .25);
    expect(frame.weights.custom).toBe(.25); expect(frame.weights.custom__out).toBe(.75);
    expect(frame.preset.layers.find(layer => layer.id === "custom__out")).toMatchObject({ source: SHADER_LOOKS.Metaballs });
  });
  it("provides eight distinct looks and variations respect every lock", () => {
    expect(new Set(STARTERS.map(p => JSON.stringify(p.colour))).size).toBeGreaterThanOrEqual(8);
    let preset = setParameter(FIRST_LIGHT, "colour.hue", .4); preset.locks = ["colour.hue", "layers.orb.params.detail"];
    const varied = vary(preset, .5, () => 1);
    for (const target of preset.locks) expect(parameters(varied).find(p => p.target === target)?.value).toBe(parameters(preset).find(p => p.target === target)?.value);
    expect(varied.colour.saturation).not.toBe(preset.colour.saturation);
    expect(parsePreset(varied)).toEqual(varied);
  });
  it("ships more than thirty structurally distinct starter compositions", () => {
    expect(STARTERS.length).toBeGreaterThanOrEqual(38);
    const authored = STARTERS.slice(8);
    expect(new Set(authored.map(p => p.layers.map(l => l.type).join("/"))).size).toBeGreaterThanOrEqual(30);
    expect(new Set(authored.flatMap(p => p.layers.map(l => l.type)))).toEqual(new Set(PROCEDURAL_TYPES));
    expect(new Set(STARTERS.map(p => p.name)).size).toBe(STARTERS.length);
    for (const p of STARTERS) expect(parsePreset(p)).toEqual(p);
  });
  it("composes varied scenes while retaining locked layers and global values", () => {
    const base = structuredClone(FIRST_LIGHT); base.locks = ["colour.hue", "layers.orb.params.detail"];
    const locked = parameters(base).find(p => p.target === "layers.orb.params.detail")!;
    base.modulation = [{ ...defaultLink(locked), source: "bass", amount: .2 }];
    const results = [];
    for (let seed = 1; seed <= 20; seed++) {
      let n = Math.imul(seed, 2654435761) >>> 0; const random = () => { n = (Math.imul(n, 1664525) + 1013904223) >>> 0; return n / 4294967296; };
      const next = compose(base, random); results.push(next.layers.map(layer => layer.type).join("/"));
      expect(next.layers.find(layer => layer.id === "orb")).toEqual(base.layers[0]);
      expect(next.modulation).toEqual(base.modulation);
      expect(next.colour.hue).toBe(base.colour.hue); expect(next.alwaysLimit).toBe(true);
      expect(next.layers.length).toBeLessThanOrEqual(12); expect(parsePreset(next)).toEqual(next);
    }
    expect(new Set(results).size).toBeGreaterThan(8);
  });
  it("keeps all locked layers when no composition slots remain", () => {
    const scene = structuredClone(FIRST_LIGHT);
    scene.layers = PROCEDURAL_TYPES.map((type, i) => newProceduralLayer(type, `layer-${i}`));
    scene.locks = scene.layers.map(layer => `layers.${layer.id}.params.count`);
    const composed = compose(parsePreset(scene), () => .5);
    expect(composed.layers).toEqual(scene.layers); expect(composed.locks).toEqual(scene.locks);
  });
  it("bounds a crossfade when both scenes have twelve different layers", () => {
    const from = parsePreset({ ...FIRST_LIGHT, layers: PROCEDURAL_TYPES.map((type, i) => newProceduralLayer(type, `from-${i}`)) });
    const to = parsePreset({ ...FIRST_LIGHT, layers: PROCEDURAL_TYPES.map((type, i) => newProceduralLayer(type, `to-${i}`)) });
    const frame = blendPresets(from, to, .5);
    expect(frame.preset.layers.length).toBeLessThanOrEqual(12);
    expect(() => parsePreset(frame.preset)).not.toThrow();
  });
  it("never repeats the current random playlist entry", () => {
    for (let current = 0; current < 8; current++) for (const value of [0, .5, .999]) expect(nextIndex(current, 8, true, () => value)).not.toBe(current);
    expect(nextIndex(2, 4, false)).toBe(3); expect(nextIndex(3, 4, false)).toBe(0);
  });
});
