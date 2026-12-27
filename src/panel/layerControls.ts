import type { Layer, Preset } from "../visual/preset";
import type { Parameter } from "../visual/modulation";

export const LAYER_NAMES: Record<Layer["type"], string> = {
  geometry: "Shape", particles: "Particle swarm", spectrum: "Spectrum ring", shader: "Shader",
  fountain: "Fountain", ribbons: "Ribbons", tunnel: "Tunnel", terrain: "Terrain", grid: "Grid", oscilloscope: "Oscilloscope", lissajous: "Lissajous", starfield: "Starfield", branching: "Branches", cellular: "Cells", advection: "Flow field", glyphs: "Glyphs",
};
export const LAYER_ICONS: Record<Layer["type"], string> = {
  geometry: "◉", particles: "⁙", spectrum: "◌", shader: "◇", fountain: "✺", ribbons: "≈", tunnel: "◎", terrain: "⌁", grid: "▦", oscilloscope: "∿", lissajous: "∞", starfield: "✦", branching: "⑂", cellular: "⬡", advection: "〰", glyphs: "⌘",
};

const PRESENTATION: Record<string, [string, string]> = {
  detail: ["Surface detail", "Controls how smooth the shape appears."], bass: ["Bass movement", "Sets how strongly low sounds reshape the layer."], pulse: ["Beat pulse", "Sets how much the shape grows on each beat."],
  count: ["Amount", "Sets how many particles or segments are drawn."], size: ["Particle size", "Changes the size of each visible point."], speed: ["Motion speed", "Sets how quickly this layer moves."], spread: ["Size", "Expands or contracts the layer."], react: ["Sound response", "Sets how strongly this layer reacts to sound."],
  bars: ["Number of bars", "Sets how many bars make up the ring."], radius: ["Size", "Changes the size or distance of this element."], opacity: ["Visibility", "Sets how visible this layer is."], intensity: ["Intensity", "Sets how bright this effect appears."], scale: ["Size", "Changes the scale of this effect."], motion: ["Motion", "Sets the speed of the shader's movement."],
  hue: ["Colour", "Changes the shared scene colour."], saturation: ["Colour richness", "Moves between muted and vivid colour."], lightness: ["Brightness", "Changes the shared scene brightness."], orbitSpeed: ["Orbit speed", "Sets how quickly the camera travels around the scene."],
  zoom: ["Trail zoom", "Moves the previous image inward or outward."], rotate: ["Trail rotation", "Turns the previous image each frame."], swirl: ["Trail swirl", "Twists the previous image around its centre."], decay: ["Trail length", "Sets how long previous images remain visible."], offsetX: ["Trail shift X", "Moves the trail left or right."], offsetY: ["Trail shift Y", "Moves the trail up or down."], centerX: ["Trail centre X", "Moves the centre of the trail horizontally."], centerY: ["Trail centre Y", "Moves the centre of the trail vertically."],
  strength: ["Glow strength", "Controls how much light blooms around bright areas."], threshold: ["Glow threshold", "Sets how bright an area must be to glow."], segments: ["Mirror segments", "Sets the number of mirrored wedges."], red: ["Trail red", "Sets the red component of the trail tint."], green: ["Trail green", "Sets the green component of the trail tint."], blue: ["Trail blue", "Sets the blue component of the trail tint."],
};
const AXIS_HINTS: Record<string, string> = { scale: "Stretches the layer along this axis.", shear: "Slants the layer along this axis.", rotate: "Turns the layer around this axis.", twist: "Twists the layer along this axis.", wave: "Bends the layer in waves along this axis.", zoom: "Changes trail zoom along this axis.", swirl: "Twists the trail along this axis.", ripple: "Adds waves to the trail along this axis.", tile: "Repeats the trail along this axis.", fold: "Mirrors the trail along this axis." };
export function describeParameter(p: Parameter): { label: string; hint: string } {
  const parts = p.target.split("."), key = parts.at(-1)!;
  const match = /^(scale|shear|rotate|twist|wave|zoom|swirl|ripple|tile|fold)([XYZ])$/.exec(key);
  if (match) { const word = match[1] === "scale" ? "Stretch" : match[1][0].toUpperCase() + match[1].slice(1); return { label: `${word} ${match[2]}`, hint: AXIS_HINTS[match[1]] }; }
  if (p.target === "camera.radius") return { label: "Camera distance", hint: "Moves the camera closer to or farther from the scene." };
  if (p.target === "post.bloom.params.radius") return { label: "Glow spread", hint: "Sets how far the glow spreads." };
  const known = PRESENTATION[key];
  return known ? { label: known[0], hint: known[1] } : { label: p.label.replace(/([a-z])([A-Z])/g, "$1 $2"), hint: "Adjusts this part of the scene." };
}

export function moveLayer(preset: Preset, id: string, direction: -1 | 1): Preset {
  const from = preset.layers.findIndex(layer => layer.id === id), to = from + direction;
  if (from < 0 || to < 0 || to >= preset.layers.length) return preset;
  const layers = [...preset.layers]; [layers[from], layers[to]] = [layers[to], layers[from]];
  return { ...preset, layers };
}
/** Solo and preview are temporary and never change a layer's saved mute state. */
export function layerVisible(id: string, enabled: boolean, solo: string, preview: string): boolean {
  return enabled && (!solo || solo === id || preview === id);
}

export function macroTargets(layer: Layer) {
  const prefix = `layers.${layer.id}.`;
  if (layer.type === "geometry") return { size: `${prefix}transform.scaleX`, motion: `${prefix}params.pulse`, energy: `${prefix}params.bass`, response: `${prefix}params.bass`, uniformScale: true };
  if (layer.type === "particles") return { size: `${prefix}params.size`, motion: `${prefix}params.speed`, energy: `${prefix}params.count`, response: `${prefix}params.size`, uniformScale: false };
  if (layer.type === "spectrum") return { size: `${prefix}params.radius`, motion: null, energy: `${prefix}params.opacity`, response: `${prefix}params.radius`, uniformScale: false };
  if (layer.type === "shader") return { size: `${prefix}params.scale`, motion: `${prefix}params.motion`, energy: `${prefix}params.intensity`, response: `${prefix}params.intensity`, uniformScale: false };
  return { size: `${prefix}params.spread`, motion: `${prefix}params.speed`, energy: `${prefix}params.react`, response: `${prefix}params.react`, uniformScale: false };
}
