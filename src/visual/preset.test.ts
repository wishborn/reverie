import { describe, expect, it } from "vitest";
import { FIRST_LIGHT, LAYER_REGISTRY, parsePreset } from "./preset";
import { LAYER_FACTORIES, createLayer } from "./layers";
import { ModulationEvaluator } from "./modulation";
import { TIERS } from "./quality";
import { FakeSource } from "../audio/FakeSource";

describe("layer registry and saved preset validation", () => {
  it("round-trips the complete plain JSON preset without sharing its mutable objects", () => {
    const parsed = parsePreset(JSON.parse(JSON.stringify(FIRST_LIGHT)));
    expect(parsed).toEqual(FIRST_LIGHT);
    expect(parsed.layers).not.toBe(FIRST_LIGHT.layers);
    expect(Object.keys(LAYER_REGISTRY).sort()).toEqual(["geometry", "particles", "shader", "spectrum"]);
    expect(Object.keys(LAYER_FACTORIES).sort()).toEqual(Object.keys(LAYER_REGISTRY).sort());
    const mod = new ModulationEvaluator(); mod.configure(parsed);
    for (const definition of parsed.layers) {
      const runtime = createLayer(definition, true, mod);
      expect(runtime.object).toBeTruthy();
      runtime.dispose();
    }
  });
  it("rejects unknown layers, duplicate ids, invalid blends and unsafe allocation sizes", () => {
    const bad = structuredClone(FIRST_LIGHT);
    bad.layers[1].id = bad.layers[0].id;
    expect(() => parsePreset(bad)).toThrow(/duplicate/);
    expect(() => parsePreset({ ...FIRST_LIGHT, layers: [{ ...FIRST_LIGHT.layers[0], type: "unknown" }] })).toThrow(/unknown layer/);
    expect(() => parsePreset({ ...FIRST_LIGHT, layers: [{ ...FIRST_LIGHT.layers[1], params: { count: 1e9, size: 0.02, speed: 0.2 } }] })).toThrow(/range/);
    expect(() => parsePreset({ ...FIRST_LIGHT, layers: [{ ...FIRST_LIGHT.layers[0], blend: "screen" }] })).toThrow(/blend/);
  });
  it("rejects malformed or unbounded shader parameters", () => {
    expect(() => parsePreset({ ...FIRST_LIGHT, feedback: { ...FIRST_LIGHT.feedback, decay: 1 } })).toThrow(/feedback.decay/);
    expect(() => parsePreset({ ...FIRST_LIGHT, feedback: { ...FIRST_LIGHT.feedback, tint: "url(x)" } })).toThrow(/tint/);
    expect(() => parsePreset({ ...FIRST_LIGHT, post: [{ ...FIRST_LIGHT.post[0], params: { strength: NaN, radius: 0, threshold: 0 } }, FIRST_LIGHT.post[1]] })).toThrow(/range/);
    expect(() => parsePreset({ ...FIRST_LIGHT, surprise: () => {} })).toThrow(/unknown preset/);
  });
  it("drives the geometry, mobile particle burst, and ring from the same beat", () => {
    const [geometryDefinition, particleDefinition, ringDefinition] = parsePreset(FIRST_LIGHT).layers;
    const mod = new ModulationEvaluator(); mod.configure(FIRST_LIGHT);
    const orb = createLayer(geometryDefinition, false, mod), particles = createLayer(particleDefinition, true, mod), ring = createLayer(ringDefinition, false, mod);
    const source = new FakeSource(120);
    const signal = source.read(0);
    orb.update(signal, 0, 1 / 60, false);
    particles.update(signal, 0, 1 / 60, false);
    ring.update(signal, 0, 1 / 60, false);
    expect(orb.object.scale.x).toBeGreaterThan(1);
    expect(particles.object.geometry.attributes.position.count).toBe(1000);
    expect(particles.object.material.uniforms.uBurst.value).toBe(0);
    particles.update(signal, 1, 1 / 60, false, TIERS[0]);
    expect(particles.object.geometry.drawRange.count).toBe(150);
    orb.update(signal, 1, 1 / 60, false, TIERS[0]);
    expect(orb.object.geometry.parameters.detail).toBe(6);
    orb.update(signal, 1, 1 / 60, true, TIERS[0]); particles.update(signal, 1, 1 / 60, true); ring.update(signal, 1, 1 / 60, true);
    const still = orb.object.geometry.attributes.position.array.slice(), rotation = orb.object.rotation.y;
    const stillRing = ring.object.instanceMatrix.array.slice();
    orb.update(source.read(2), 2, 1, true, TIERS[0]); particles.update(signal, 2, 1, true); ring.update(signal, 2, 1, true);
    expect(Array.from(orb.object.geometry.attributes.position.array)).toEqual(Array.from(still));
    expect(orb.object.rotation.y).toBe(rotation); expect(orb.object.scale.x).toBe(1);
    expect(particles.object.material.uniforms.uReduced.value).toBe(1);
    expect(Array.from(ring.object.instanceMatrix.array)).toEqual(Array.from(stillRing));
    ring.update(signal, 0, 1 / 60, false);
    const first = ring.object.instanceMatrix.array.slice();
    ring.update(source.read(0.25), 0.25, 0.25, false);
    expect(Array.from(ring.object.instanceMatrix.array)).not.toEqual(Array.from(first));
    orb.dispose(); particles.dispose(); ring.dispose(); source.dispose();
  });
});
