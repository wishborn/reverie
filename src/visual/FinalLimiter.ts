/** Maximum per-channel linear-light change per second for the final composite. */
export const MAX_OUTPUT_CHANGE_PER_SECOND = 0.12;

/** Return this frame's allowed change, or null when an 8-bit target must hold its previous frame. */
export class FinalLimiter {
  private accumulated = 0;
  constructor(private readonly highPrecision: boolean) {}
  advance(dt: number, safe = true): number | null {
    if (!safe) { this.accumulated = 0; return 1; }
    this.accumulated = Math.min(0.1, this.accumulated + Math.max(0, dt));
    if (!this.highPrecision && this.accumulated < 1 / 30) return null;
    const limit = this.accumulated * MAX_OUTPUT_CHANGE_PER_SECOND;
    this.accumulated = 0;
    return limit;
  }
}
