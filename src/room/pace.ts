/** An update must finish within this time, in milliseconds, to feel live. */
export const LIVE_BUDGET = 50;

const RECENT = 5;

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

/** Decides whether the room can follow every change, or should wait to be asked. */
export class Pace {
  private times: number[] = [];
  private chosen: boolean | null = null;
  private fast = false;

  get live(): boolean {
    return this.chosen ?? this.fast;
  }

  /** The person's own choice, which measurements never override. */
  choose(live: boolean): void {
    this.chosen = live;
  }

  /** Set the starting pace from a benchmark. */
  start(times: readonly number[]): void {
    this.fast = median(times) <= LIVE_BUDGET;
    this.times = [];
  }

  /** Record an update. Returns true if it has just made the room fall back to on demand. */
  record(time: number): boolean {
    this.times = [...this.times, time].slice(-RECENT);
    if (!this.live || this.chosen !== null || this.times.length < RECENT) return false;
    if (median(this.times) <= LIVE_BUDGET) return false;
    this.fast = false;
    return true;
  }
}
