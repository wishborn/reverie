/** Tap times are monotonic milliseconds; discard pauses and implausible double taps. */
export class TapTempo {
  private last: number | null = null;
  private intervals: number[] = [];
  tap(now: number): number | null {
    if (!Number.isFinite(now)) return null;
    if (this.last === null || now < this.last || now - this.last > 1500) { this.last = now; this.intervals = []; return null; }
    const interval = now - this.last;
    if (interval < 300) return null;
    this.last = now; this.intervals.push(interval);
    if (this.intervals.length > 4) this.intervals.shift();
    const sorted = [...this.intervals].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return Math.max(40, Math.min(200, Math.round(60000 / median)));
  }
  reset() { this.last = null; this.intervals = []; }
  snapshot() { return { last: this.last, intervals: [...this.intervals] }; }
  restore(snapshot: { last: number | null; intervals: number[] }) { this.last = snapshot.last; this.intervals = [...snapshot.intervals]; }
}
