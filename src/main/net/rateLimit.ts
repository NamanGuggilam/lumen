/** Allows at most `max` events per `windowMs`; used so a crash-looping UI view isn't reloaded forever. */
export class RecoveryLimiter {
  private stamps: number[] = []
  constructor(
    private readonly max: number,
    private readonly windowMs: number,
  ) {}
  tryAcquire(now = Date.now()): boolean {
    this.stamps = this.stamps.filter((t) => now - t < this.windowMs)
    if (this.stamps.length >= this.max) return false
    this.stamps.push(now)
    return true
  }
}
