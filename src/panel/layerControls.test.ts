import { describe, expect, it } from "vitest";
import { FIRST_LIGHT, newProceduralLayer, parsePreset, PROCEDURAL_TYPES, type Layer } from "../visual/preset";
import { parameters } from "../visual/modulation";
import { describeParameter, layerVisible, LAYER_ICONS, LAYER_NAMES, macroTargets, moveLayer } from "./layerControls";

describe("clear layer controls", () => {
  it("maps every layer's simple macros to real bounded parameters", () => {
    const shader: Layer = { id: "custom", type: "shader", enabled: true, blend: "normal", source: "void main(){gl_FragColor=vec4(0.0);}", params: { intensity: .5, scale: 1, motion: 1 } };
    const layers = [...FIRST_LIGHT.layers, shader, ...PROCEDURAL_TYPES.map((type, i) => newProceduralLayer(type, `p-${i}`))];
    for (const layer of layers) {
      const scene = { ...FIRST_LIGHT, layers: [layer] }, available = new Set(parameters(scene).map(p => p.target)), macros = macroTargets(layer);
      expect(available.has(macros.size), layer.type).toBe(true); expect(available.has(macros.energy), layer.type).toBe(true); expect(available.has(macros.response), layer.type).toBe(true);
      if (macros.motion) expect(available.has(macros.motion), layer.type).toBe(true);
      expect(LAYER_NAMES[layer.type]).toBeTruthy(); expect(LAYER_ICONS[layer.type]).toBeTruthy();
      for (const p of parameters(scene)) { const text = describeParameter(p); expect(text.label).toBeTruthy(); expect(text.hint).toBeTruthy(); }
    }
  });
  it("moves layers without losing settings or changing the original scene", () => {
    const before = parsePreset(FIRST_LIGHT), after = moveLayer(before, "ring", -1);
    expect(after.layers.map(layer => layer.id)).toEqual(["orb", "ring", "swarm"]);
    expect(before.layers.map(layer => layer.id)).toEqual(["orb", "swarm", "ring"]);
    expect(moveLayer(before, "orb", -1)).toBe(before); expect(moveLayer(before, "missing", 1)).toBe(before);
    expect(parsePreset(after)).toEqual(after);
  });
  it("isolates and previews without changing muted layers", () => {
    expect(layerVisible("a", true, "", "")).toBe(true);
    expect(layerVisible("a", false, "a", "a")).toBe(false);
    expect(layerVisible("a", true, "b", "")).toBe(false);
    expect(layerVisible("a", true, "b", "a")).toBe(true);
    expect(layerVisible("b", true, "b", "a")).toBe(true);
  });
});
