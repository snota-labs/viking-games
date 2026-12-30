import { describe, expect, it } from 'vitest';
import { createRng } from './rng.ts';

describe('createRng (Mulberry32)', () => {
  it('produces identical sequences for identical seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('produces distinct sequences for different seeds and forks', () => {
    const a = createRng(1);
    const b = createRng(2);
    expect(a.next()).not.toEqual(b.next());
    const f1 = a.fork(10);
    const f2 = a.fork(20);
    expect(f1.next()).not.toEqual(f2.next());
  });

  it('respects range, int bounds, and shuffle without mutating input', () => {
    const rng = createRng(999);
    for (let i = 0; i < 200; i++) {
      const v = rng.range(5, 10);
      expect(v).toBeGreaterThanOrEqual(5);
      expect(v).toBeLessThan(10);
      const n = rng.int(1, 4);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(4);
    }

    const src = [1, 2, 3, 4, 5, 6];
    const shuffled = rng.shuffle(src);
    expect(src).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shuffled.slice().sort((x, y) => x - y)).toEqual(src);
  });
});
