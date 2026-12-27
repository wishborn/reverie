import { describe, expect, it } from "vitest";
import { DEFAULT_TRANSFORM, FIRST_LIGHT, LAYER_REGISTRY, PROCEDURAL_TYPES, newProceduralLayer, parsePreset } from "./preset";
import { LAYER_FACTORIES, createLayer } from "./layers";
import { defaultLink, ModulationEvaluator, parameters, setParameter } from "./modulation";
import { TIERS } from "./quality";
import { FakeSource } from "../audio/FakeSource";
import { Performer } from "../perform/performer";
import { protectPresetOutput } from "./warpField";

describe("layer registry and saved preset validation", () => {
  it("round-trips the complete plain JSON preset without sharing its mutable objects", () => {
    const parsed = parsePreset(JSON.parse(JSON.stringify(FIRST_LIGHT)));
    expect(parsed).toEqual(FIRST_LIGHT);
    expect(parsed.layers).not.toBe(FIRST_LIGHT.layers);
    expect(PROCEDURAL_TYPES.length).toBeGreaterThanOrEqual(10);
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
    const orbMesh = orb.object.children[0], particleMesh = particles.object.children[0], ringMesh = ring.object.children[0];
    const source = new FakeSource(120);
    const signal = source.read(0);
    orb.update(signal, 0, 1 / 60, false);
    particles.update(signal, 0, 1 / 60, false);
    ring.update(signal, 0, 1 / 60, false);
    expect(orbMesh.scale.x).toBeGreaterThan(1);
    expect(particleMesh.geometry.attributes.position.count).toBe(1000);
    expect(particleMesh.material.uniforms.uBurst.value).toBe(0);
    particles.update(signal, 1, 1 / 60, false, TIERS[0]);
    expect(particleMesh.geometry.drawRange.count).toBe(150);
    orb.update(signal, 1, 1 / 60, false, TIERS[0]);
    expect(orbMesh.geometry.parameters.detail).toBe(6);
    orb.update(signal, 1, 1 / 60, true, TIERS[0]); particles.update(signal, 1, 1 / 60, true); ring.update(signal, 1, 1 / 60, true);
    const still = orbMesh.geometry.attributes.position.array.slice(), rotation = orbMesh.rotation.y;
    const stillRing = ringMesh.instanceMatrix.array.slice();
    orb.update(source.read(2), 2, 1, true, TIERS[0]); particles.update(signal, 2, 1, true); ring.update(signal, 2, 1, true);
    expect(Array.from(orbMesh.geometry.attributes.position.array)).toEqual(Array.from(still));
    expect(orbMesh.rotation.y).toBe(rotation); expect(orbMesh.scale.x).toBe(1);
    expect(particleMesh.material.uniforms.uReduced.value).toBe(1);
    expect(Array.from(ringMesh.instanceMatrix.array)).toEqual(Array.from(stillRing));
    ring.update(signal, 0, 1 / 60, false);
    const first = ringMesh.instanceMatrix.array.slice();
    ring.update(source.read(0.25), 0.25, 0.25, false);
    expect(Array.from(ringMesh.instanceMatrix.array)).not.toEqual(Array.from(first));
    orb.dispose(); particles.dispose(); ring.dispose(); source.dispose();
  });
  it("validates and instantiates every new type with quality-bounded geometry", () => {
    for (const type of PROCEDURAL_TYPES) {
      const scene = parsePreset({ ...FIRST_LIGHT, layers: [newProceduralLayer(type, "new")] });
      const mod = new ModulationEvaluator(); mod.configure(scene);
      const runtime = createLayer(scene.layers[0], true, mod);
      runtime.update(new FakeSource().read(0), 0, .016, false, TIERS[0]);
      expect(runtime.object.children[0].geometry.drawRange.count).toBeLessThanOrEqual(TIERS[0].particles * 2);
      runtime.dispose();
    }
  });
  it("applies the scene colour control to particles and the spectrum ring", () => {
    const scene = parsePreset(FIRST_LIGHT), mod = new ModulationEvaluator();
    mod.configure(scene);
    const particles = createLayer(scene.layers[1], false, mod), ring = createLayer(scene.layers[2], false, mod);
    const signal = new FakeSource().read(0);
    mod.evaluate(signal, .016); particles.update(signal, 0, .016, false); ring.update(signal, 0, .016, false);
    const particleColor = particles.object.children[0].material.uniforms.uColor.value.clone();
    const ringColor = ring.object.children[0].material.color.clone();
    mod.configure(setParameter(scene, "colour.hue", (scene.colour.hue + .5) % 1));
    mod.evaluate(signal, .016); particles.update(signal, 0, .016, false); ring.update(signal, 0, .016, false);
    expect(particles.object.children[0].material.uniforms.uColor.value.equals(particleColor)).toBe(false);
    expect(ring.object.children[0].material.color.equals(ringColor)).toBe(false);
    particles.dispose(); ring.dispose();
  });
  it("validates axis transforms and keeps old presets compatible", () => {
    const scene = structuredClone(FIRST_LIGHT); scene.layers[0].transform = { ...DEFAULT_TRANSFORM, scaleX: 2, rotateZ: .5, twistY: .3 };
    expect(parsePreset(scene).layers[0].transform?.scaleX).toBe(2);
    scene.layers[0].transform!.scaleX = 100;
    expect(() => parsePreset(scene)).toThrow(/transform/);
    expect(parsePreset(FIRST_LIGHT).layers[0].transform).toBeUndefined();
  });
  it("applies modulatable per-axis transforms and bounded feedback warps", () => {
    let scene = setParameter(FIRST_LIGHT, "layers.orb.transform.scaleX", 2);
    scene = setParameter(scene, "feedback.warpAxes.rippleY", .03);
    const target = parameters(scene).find(p => p.target === "layers.orb.transform.waveY")!;
    scene.modulation = [{ ...defaultLink(target), source: "bass", amount: .5, smooth: 0 }];
    const parsed = parsePreset(scene), mod = new ModulationEvaluator(); mod.configure(parsed);
    const signal = new FakeSource().read(0); mod.evaluate(signal, .016);
    const runtime = createLayer(parsed.layers[0], false, mod); runtime.update(signal, 0, .016, false);
    expect(runtime.object.matrix.elements[0]).toBeCloseTo(2);
    const shader = { uniforms: {}, vertexShader: "#include <project_vertex>" }; runtime.object.children[0].material.onBeforeCompile(shader);
    expect(shader.vertexShader).toContain("axisDeform(mvPosition.xyz)");
    expect((shader.uniforms as any).uAxisWave.value.y).toBeGreaterThan(0);
    runtime.update(signal, 0, .016, true); expect((shader.uniforms as any).uAxisWave.value.y).toBe(0);
    expect(parsed.feedback.warpAxes?.rippleY).toBe(.03);
    const performer = new Performer(); performer.setSafe(false, 0); protectPresetOutput(parsed, performer); expect(performer.limited()).toBe(true);
    expect(() => parsePreset({ ...parsed, feedback: { ...parsed.feedback, warpAxes: { ...parsed.feedback.warpAxes, tileX: 100 } } })).toThrow(/warpAxes/);
    runtime.dispose();
  });
});
