import { FIRST_LIGHT, parsePreset, type Preset } from "../visual/preset";
import { parameters, setParameter } from "../visual/modulation";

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
export const STARTERS: Preset[] = looks.map(([name,hue,saturation,lightness,orb,ring,bloom,bars,tag]) => {
  const p = structuredClone(FIRST_LIGHT); p.name = name; p.tags = ["starter", tag];
  p.colour = { hue, saturation, lightness }; p.layers[0].enabled = !!orb; p.layers[2].enabled = !!ring;
  if (p.layers[2].type === "spectrum") p.layers[2].params.bars = bars;
  if (p.post[0].type === "bloom") p.post[0].params.strength = bloom;
  return parsePreset(p);
});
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
