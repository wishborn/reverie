import { FIRST_LIGHT, newProceduralLayer, parsePreset, PROCEDURAL_TYPES, type Preset, type ProceduralType } from "../visual/preset";
import { defaultLink, parameters, setParameter } from "../visual/modulation";

const looks = [
  ["First light", .70, .65, .38, 1, 1, .32, 48, "classic"],
  ["Ember", .03, .95, .34, 1, 1, .45, 32, "warm"],
  ["Ocean", .56, .75, .32, 1, 1, .30, 96, "cool"],
  ["Aurora", .38, .82, .4, 1, 1, .38, 72, "nature"],
  ["Rose glass", .91, .8, .48, 1, 0, .28, 64, "soft"],
  ["Solar", .13, 1, .42, 1, 1, .5, 24, "warm"],
  ["Night drive", .78, .95, .22, 0, 1, .4, 128, "neon"],
  ["Moon dust", .58, .18, .55, 1, 0, .16, 16, "soft"],
] as const;
const classics: Preset[] = looks.map(([name,hue,saturation,lightness,orb,ring,bloom,bars,tag]) => {
  const p = structuredClone(FIRST_LIGHT); p.name = name; p.tags = ["starter", tag];
  p.colour = { hue, saturation, lightness }; p.layers[0].enabled = !!orb; p.layers[2].enabled = !!ring;
  if (p.layers[2].type === "spectrum") p.layers[2].params.bars = bars;
  if (p.post[0].type === "bloom") p.post[0].params.strength = bloom;
  return parsePreset(p);
});

// Original compositions: each recipe changes the layer topology, not just the palette.
const recipes: readonly [string, ProceduralType, ProceduralType, number, string][] = [
  ["Violet rain", "fountain", "starfield", .77, "cosmic"], ["Magma spray", "fountain", "terrain", .03, "warm"], ["Crystal spring", "fountain", "cellular", .53, "water"],
  ["Orbit ribbons", "ribbons", "starfield", .66, "cosmic"], ["Silk garden", "ribbons", "branching", .35, "nature"], ["Copper current", "ribbons", "advection", .08, "flow"],
  ["Neon passage", "tunnel", "grid", .86, "architecture"], ["Deep corridor", "tunnel", "starfield", .58, "cosmic"], ["Honeycomb gate", "tunnel", "cellular", .13, "architecture"],
  ["Dune horizon", "terrain", "starfield", .10, "landscape"], ["Electric hills", "terrain", "oscilloscope", .47, "landscape"], ["Luminous forest", "terrain", "branching", .31, "nature"],
  ["Blueprint orbit", "grid", "lissajous", .55, "geometry"], ["Circuit canopy", "grid", "branching", .40, "nature"], ["Matrix letters", "grid", "glyphs", .28, "glyphs"],
  ["Twin traces", "oscilloscope", "lissajous", .88, "wave"], ["Signal rain", "oscilloscope", "fountain", .61, "wave"], ["Pulse script", "oscilloscope", "glyphs", .02, "glyphs"],
  ["Orbital knot", "lissajous", "starfield", .73, "geometry"], ["Loop garden", "lissajous", "branching", .32, "nature"], ["Phase lattice", "lissajous", "cellular", .50, "geometry"],
  ["Stellar drift", "starfield", "advection", .57, "cosmic"], ["Stellar code", "starfield", "glyphs", .16, "glyphs"], ["Meteor echo", "starfield", "oscilloscope", .04, "cosmic"],
  ["Coral currents", "branching", "advection", .96, "nature"], ["Geometric roots", "branching", "cellular", .12, "nature"], ["Tree of signs", "branching", "glyphs", .34, "glyphs"],
  ["Cellular flux", "cellular", "advection", .45, "flow"], ["Cellular script", "cellular", "glyphs", .81, "glyphs"], ["Prism cells", "cellular", "ribbons", .91, "geometry"],
  ["Whirlpool", "advection", "tunnel", .56, "flow"], ["Flow traces", "advection", "oscilloscope", .19, "flow"], ["Flow script", "advection", "glyphs", .76, "glyphs"],
  ["Glyph cascade", "glyphs", "fountain", .32, "glyphs"], ["Glyph tunnel", "glyphs", "tunnel", .06, "architecture"], ["Glyph ribbons", "glyphs", "ribbons", .68, "glyphs"],
];

export const NEW_STARTERS: Preset[] = recipes.map(([name, primary, secondary, hue, tag], index) => {
  const scene = structuredClone(FIRST_LIGHT);
  scene.name = name; scene.tags = ["starter", tag, primary];
  scene.layers = [newProceduralLayer(primary, "lead"), newProceduralLayer(secondary, "accent")];
  const lead = scene.layers[0], accent = scene.layers[1];
  if (lead.type !== "geometry" && lead.type !== "particles" && lead.type !== "spectrum" && lead.type !== "shader") {
    lead.params.speed = .22 + (index % 4) * .18; lead.params.spread = .7 + (index % 5) * .18; lead.params.react = .35 + (index % 3) * .2;
    lead.transform!.rotateZ = (index % 5 - 2) * .15; lead.transform!.scaleX = .8 + (index % 4) * .14;
  }
  if (accent.type !== "geometry" && accent.type !== "particles" && accent.type !== "spectrum" && accent.type !== "shader") {
    accent.params.count = 350 + (index % 4) * 150; accent.params.spread = .75 + (index % 3) * .25; accent.params.speed = .15 + (index % 5) * .14;
    accent.transform!.rotateZ = (index % 3 - 1) * .4; accent.transform!.scaleY = .65 + (index % 4) * .18;
  }
  scene.colour = { hue, saturation: .68 + (index % 4) * .08, lightness: .27 + (index % 4) * .045 };
  scene.camera.radius = 4 + (index % 4) * .75; scene.camera.orbitSpeed = .08 + (index % 5) * .12;
  scene.feedback.enabled = index % 3 !== 0; scene.feedback.decay = .76 + (index % 4) * .05;
  scene.post[0].enabled = index % 5 !== 0; scene.post[1].enabled = index % 7 === 0;
  const p = parameters(scene).find(item => item.target === "layers.lead.params.react")!;
  scene.modulation = [{ ...defaultLink(p), source: index % 2 ? "mid" : "bass", amount: .15, smooth: .2 }];
  return parsePreset(scene);
});
export const STARTERS: Preset[] = [...classics, ...NEW_STARTERS];

/** Compose new layers while preserving every layer containing a locked parameter. */
export function compose(preset: Preset, random: () => number = Math.random): Preset {
  let next = parsePreset(preset);
  const index = (length: number) => Math.max(0, Math.min(length - 1, Math.floor(random() * length)));
  const protectedIds = new Set(next.locks.filter(target => target.startsWith("layers.")).map(target => target.split(".")[1]));
  const protectedLayers = next.layers.filter(layer => protectedIds.has(layer.id));
  const room = 12 - protectedLayers.length;
  if (room > 0) {
    const types = [...PROCEDURAL_TYPES], amount = Math.min(room, 1 + index(3));
    const layers = [...protectedLayers], used = new Set(layers.map(layer => layer.id));
    for (let i = 0; i < amount; i++) {
      const type = types.splice(index(types.length), 1)[0]; let id = `surprise-${i + 1}`, suffix = 1;
      while (used.has(id)) id = `surprise-${i + 1}-${suffix++}`;
      used.add(id);
      const layer = newProceduralLayer(type, id);
      if (layer.type !== "geometry" && layer.type !== "particles" && layer.type !== "spectrum" && layer.type !== "shader") {
        layer.params.speed = .2 + index(7) * .15; layer.params.spread = .7 + index(8) * .2; layer.params.react = .25 + index(7) * .1;
        layer.transform!.scaleX = .65 + index(8) * .15; layer.transform!.rotateZ = (index(9) - 4) * .2;
      }
      layers.push(layer);
    }
    next.layers = layers;
    next.modulation = next.modulation.filter(link => !link.target.startsWith("layers.") || protectedIds.has(link.target.split(".")[1]));
    if (next.audioGraph) next.audioGraph.outputs = next.audioGraph.outputs.filter(output => !output.name.startsWith("layers.") || protectedIds.has(output.name.split(".")[1]));
  }
  for (const [target, value] of [["colour.hue", index(100) / 100], ["colour.saturation", .6 + index(5) * .08], ["camera.radius", 4 + index(5) * .7], ["camera.orbitSpeed", index(6) * .12]] as const) {
    if (!next.locks.includes(target)) next = setParameter(next, target, value);
  }
  next.alwaysLimit = true;
  return parsePreset(next);
}
/** Variation only changes bounded numeric values, and never changes locked targets. */
export function vary(preset: Preset, scale: number, random: () => number = Math.random): Preset {
  let next = parsePreset(preset);
  for (const p of parameters(preset)) {
    if (preset.locks.includes(p.target)) continue;
    const delta = (random() * 2 - 1) * scale * (p.max - p.min);
    next = setParameter(next, p.target, p.value + delta);
  }
  return parsePreset(next);
}
