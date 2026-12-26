import { blendPresets } from "../presets/blend";
import type { Preset } from "../visual/preset";
export function crossfadePresets(a: Preset, b: Preset, amount: number) {
  return blendPresets(a, b, Number.isFinite(amount) ? Math.max(0, Math.min(1, amount)) : 0);
}
