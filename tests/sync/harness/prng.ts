// Deterministic PRNG of the sync harness (mulberry32). Nothing in a scenario
// may depend on Math.random or on the real clock: a seed must replay exactly.

export class Prng {
  private s: number

  constructor(seed: number) {
    this.s = seed >>> 0
  }

  /** Float in [0, 1). */
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0
    let t = this.s
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }

  /** Integer in [0, n). */
  int(n: number): number {
    return Math.floor(this.next() * n)
  }

  /** Integer in [lo, hi]. */
  range(lo: number, hi: number): number {
    return lo + this.int(hi - lo + 1)
  }

  chance(p: number): boolean {
    return this.next() < p
  }

  pick<T>(items: readonly T[]): T {
    return items[this.int(items.length)]
  }

  /** Picks by weight: [[item, weight], …]. */
  weighted<T>(items: ReadonlyArray<readonly [T, number]>): T {
    const total = items.reduce((n, [, w]) => n + w, 0)
    let at = this.next() * total
    for (const [item, w] of items) {
      at -= w
      if (at < 0) return item
    }
    return items[items.length - 1][0]
  }

  /** `n` pseudo-random bytes (the CLI's ids and lock tokens come from here). */
  bytes(n: number): Buffer {
    const out = Buffer.alloc(n)
    for (let i = 0; i < n; i++) out[i] = this.int(256)
    return out
  }

  /** Short lowercase id. */
  id(len = 5): string {
    const abc = 'abcdefghijklmnopqrstuvwxyz0123456789'
    let out = ''
    for (let i = 0; i < len; i++) out += abc[this.int(abc.length)]
    return out
  }
}
