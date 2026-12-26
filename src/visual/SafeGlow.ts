/** Bound brightness and limit changes of direction to less than three per second. */
export class SafeGlow {
  private value = 0.32;
  private direction = 0;
  private lastTurn = -Infinity;
  update(brightness: number, time: number, dt: number): number {
    const target = 0.28 + Math.max(0, Math.min(1, brightness)) * 0.12;
    const diff = target - this.value;
    const direction = Math.sign(diff);
    if (direction && this.direction && direction !== this.direction) {
      if (time - this.lastTurn < 0.5) return this.value;
      this.lastTurn = time;
    }
    if (direction) this.direction = direction;
    const maxChange = Math.max(0, Math.min(0.1, dt)) * 0.08;
    this.value += Math.max(-maxChange, Math.min(maxChange, diff));
    return this.value;
  }
}
