import type { Signals } from "../audio/SignalSource";
import { compileWarpExpression, type Expression } from "./expression";
import type { WarpField } from "./preset";
import type { Preset } from "./preset";
import type { Performer } from "../perform/performer";

const clamp = (value: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, value));
const finite = (value: number, fallback: number) => Number.isFinite(value) ? value : fallback;
export function protectPresetOutput(preset: Pick<Preset, "alwaysLimit" | "feedback"> & Partial<Pick<Preset, "modulation">>, performer: Pick<Performer, "protect">) {
  if (preset.alwaysLimit || preset.feedback.warpField || preset.feedback.warpAxes || preset.modulation?.some(link => link.target.startsWith("feedback.warpAxes.") && link.source !== "none")) performer.protect();
}

/** A bounded 8×8 displacement mesh. Expressions and buffers are reused across frames. */
export class WarpGrid {
  readonly data = new Float32Array(8 * 8 * 2);
  private previous?: WarpField;
  private dx?: Expression; private dy?: Expression; private zoom?: Expression; private rot?: Expression;
  private context = { bass: 0, mid: 0, treble: 0, level: 0, beat: 0, beatPhase: 0, bpm: 0, bpmConfidence: 0, kick: 0, snare: 0, hat: 0, brightness: 0, flux: 0, x: 0, y: 0, rad: 0, ang: 0 };
  configure(field?: WarpField) {
    const old = this.previous;
    if (old?.dx === field?.dx && old?.dy === field?.dy && old?.zoom === field?.zoom && old?.rot === field?.rot) return;
    this.previous = field;
    this.dx = field ? compileWarpExpression(field.dx) : undefined;
    this.dy = field ? compileWarpExpression(field.dy) : undefined;
    this.zoom = field ? compileWarpExpression(field.zoom) : undefined;
    this.rot = field ? compileWarpExpression(field.rot) : undefined;
    if (!field) this.data.fill(0);
  }
  update(signals: Readonly<Signals>, time: number, dt: number, reduced: boolean) {
    if (!this.dx || !this.dy || !this.zoom || !this.rot || reduced) { this.data.fill(0); return; }
    const c = this.context; Object.assign(c, signals);
    const rate = clamp(dt * 60, 0, 2);
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const x = col / 7, y = row / 7, px = x - .5, py = y - .5;
      c.x = x; c.y = 1 - y; c.rad = Math.hypot(px, py) * Math.SQRT2; c.ang = (Math.atan2(py, px) + Math.PI * 2) % (Math.PI * 2);
      const dx = clamp(finite(this.dx(c, time), 0), -.1, .1), dy = clamp(finite(this.dy(c, time), 0), -.1, .1);
      const zoom = clamp(finite(this.zoom(c, time), 1), .9, 1.1), rotation = clamp(finite(this.rot(c, time), 0), -.1, .1);
      const cosine = Math.cos(rotation), sine = Math.sin(rotation), inverse = 1 / zoom;
      const index = (row * 8 + col) * 2;
      this.data[index] = clamp(((cosine * px - sine * py) * inverse - px - dx) * rate, -.1, .1);
      this.data[index + 1] = clamp(((sine * px + cosine * py) * inverse - py + dy) * rate, -.1, .1);
    }
  }
}
