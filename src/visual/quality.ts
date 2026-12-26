export type QualityMode = "battery" | "balanced" | "max";
export type Tier = 0 | 1 | 2 | 3;
export interface QualityTier { scale: number; particles: number; detail: number; bloom: boolean; kaleidoscope: boolean; shaderSteps: number }
export const TIERS: readonly QualityTier[] = [
  { scale: .55, particles: 150, detail: 6, bloom: false, kaleidoscope: false, shaderSteps: 8 },
  { scale: .7, particles: 350, detail: 12, bloom: false, kaleidoscope: true, shaderSteps: 16 },
  { scale: .85, particles: 1000, detail: 20, bloom: true, kaleidoscope: true, shaderSteps: 32 },
  { scale: 1, particles: 3000, detail: 32, bloom: true, kaleidoscope: true, shaderSteps: 48 },
];
const ceiling: Record<QualityMode, Tier> = { battery: 1, balanced: 2, max: 3 };
export interface GpuCheck { webgl2: boolean; initial: Tier; mobile: boolean; weak: boolean; maxTexture: number }
/** Capability check on first render, without collecting a renderer or device identity. */
export function checkGpu(): GpuCheck {
  const mobile = matchMedia("(pointer: coarse)").matches || matchMedia("(max-width: 640px)").matches;
  const canvas = document.createElement("canvas");
  let gl: WebGL2RenderingContext | null = null;
  try { gl = canvas.getContext("webgl2"); } catch { /* Unsupported or blocked. */ }
  if (!gl) return { webgl2: false, initial: 0, mobile, weak: true, maxTexture: 0 };
  const maxTexture = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
  const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  const weak = maxTexture < 4096 || (mobile && ((memory !== undefined && memory <= 4) || (navigator.hardwareConcurrency > 0 && navigator.hardwareConcurrency <= 4)));
  const initial: Tier = weak ? 1 : maxTexture < 8192 ? 2 : 3;
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return { webgl2: true, initial, mobile, weak, maxTexture };
}
/** Sustained overload reduces quality; longer sustained headroom and a cooldown restore it. */
export class QualityGovernor {
  tier: Tier; mode: QualityMode = "balanced";
  readonly targetFps: 30 | 60;
  private elapsed = 0; private sum = 0; private samples = 0;
  private slow = 0; private fast = 0; private cooldown = 0;
  constructor(initial: Tier, weakPhone: boolean) {
    this.tier = Math.min(initial, ceiling[this.mode]) as Tier;
    this.targetFps = weakPhone ? 30 : 60;
  }
  get settings(): QualityTier { return TIERS[this.tier]; }
  setMode(mode: QualityMode) {
    this.mode = mode; this.tier = Math.min(this.tier, ceiling[mode]) as Tier;
    this.reset();
  }
  reset() { this.elapsed = 0; this.sum = 0; this.samples = 0; this.slow = 0; this.fast = 0; this.cooldown = 0; }
  /** Real frame interval, in milliseconds. Returns true only when the tier changes. */
  observe(ms: number): boolean {
    if (!Number.isFinite(ms) || ms <= 0 || ms > 2000) { this.reset(); return false; }
    this.elapsed += ms; this.sum += ms; this.samples++;
    if (this.elapsed < 1000) return false;
    const average = this.sum / this.samples, budget = 1000 / this.targetFps;
    this.cooldown = Math.max(0, this.cooldown - this.elapsed);
    this.elapsed = 0; this.sum = 0; this.samples = 0;
    if (average > budget * 1.2) { this.slow++; this.fast = 0; }
    else if (average < budget * 1.08) { this.fast++; this.slow = 0; }
    else { this.slow = 0; this.fast = 0; }
    if (this.slow >= 3 && this.cooldown === 0 && this.tier > 0) {
      this.tier = (this.tier - 1) as Tier; this.slow = 0; this.cooldown = 5000; return true;
    }
    if (this.fast >= 10 && this.cooldown === 0 && this.tier < ceiling[this.mode]) {
      this.tier = (this.tier + 1) as Tier; this.fast = 0; this.cooldown = 5000; return true;
    }
    return false;
  }
}
