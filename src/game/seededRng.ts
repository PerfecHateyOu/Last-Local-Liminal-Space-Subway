/**
 * Deterministic independent seeded PRNG streams (Mulberry32 + FNV-1a domain derivation).
 *
 * Each subsystem ('passengers', 'horror', 'environment', etc.) derives its own independent stream
 * from a base ride seed so changing call counts in one subsystem (e.g. passenger animations)
 * can NEVER alter the deterministic sequence of another subsystem (e.g. ambient horror).
 */

export interface SeededRng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform float in [min, max). */
  range(min: number, max: number): number;
  /** Uniform integer in [min, max] inclusive. */
  int(min: number, max: number): number;
  /** Pick a random element from a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** Pick an element proportionally to positive numeric weights. */
  pickWeighted<T>(items: readonly { item: T; weight: number }[]): T;
}

/** FNV-1a 32-bit hash mixing a base integer seed and domain identifier string. */
export function hashDomainSeed(baseSeed: number, domain: string): number {
  let h = (0x811c9dc5 ^ (baseSeed >>> 0)) >>> 0;
  for (let i = 0; i < domain.length; i++) {
    h ^= domain.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  // Ensure non-zero avalanche mixing
  h ^= h >>> 16;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  h ^= h >>> 16;
  return (h >>> 0) || 0x9e3779b9;
}

/** Create a standalone Mulberry32 PRNG from a 32-bit seed. */
export function createSeededRng(seed: number): SeededRng {
  let state = (seed >>> 0) || 0x9e3779b9;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range(min: number, max: number): number {
      return min + next() * (max - min);
    },
    int(min: number, max: number): number {
      const lo = Math.ceil(min);
      const hi = Math.floor(max);
      if (hi <= lo) return lo;
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    pick<T>(items: readonly T[]): T {
      return items[Math.floor(next() * items.length)];
    },
    pickWeighted<T>(items: readonly { item: T; weight: number }[]): T {
      let total = 0;
      for (let i = 0; i < items.length; i++) {
        total += Math.max(0, items[i].weight);
      }
      if (total <= 0) return items[0].item;
      let cursor = next() * total;
      for (let i = 0; i < items.length; i++) {
        cursor -= Math.max(0, items[i].weight);
        if (cursor <= 0) return items[i].item;
      }
      return items[items.length - 1].item;
    },
  };
}

/** Derive an independent deterministic PRNG stream for a named subsystem. */
export function deriveSeededStream(baseSeed: number, domain: string): SeededRng {
  return createSeededRng(hashDomainSeed(baseSeed, domain));
}
