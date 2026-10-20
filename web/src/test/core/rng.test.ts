import { describe, expect, it } from 'vitest';
import { fork, hashSeed, nextFloat, nextInt } from '../../core/rng';
import type { Rng } from '../../core/types';

function makeRng(seed: number): Rng {
  return { seed, counter: 0, forks: {} };
}

describe('rng 确定性', () => {
  it('同 seed 产生的序列完全一致', () => {
    const seq = (rng: Rng): number[] => {
      const out: number[] = [];
      for (let i = 0; i < 10; i++) {
        const [value, next] = nextFloat(rng);
        out.push(value);
        rng = next;
      }
      return out;
    };
    expect(seq(makeRng(42))).toEqual(seq(makeRng(42)));
  });

  it('不同 seed 产生的序列不同', () => {
    const first = (rng: Rng): number => {
      const [value, next] = nextFloat(rng);
      void next;
      return value;
    };
    expect(first(makeRng(1))).not.toBe(first(makeRng(2)));
  });

  it('nextFloat 值域 [0,1)', () => {
    let rng = makeRng(2026);
    for (let i = 0; i < 100; i++) {
      const [value, next] = nextFloat(rng);
      rng = next;
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
  });

  it('nextInt 值域 [0,max)', () => {
    let rng = makeRng(7);
    for (let i = 0; i < 100; i++) {
      const [value, next] = nextInt(rng, 6);
      rng = next;
      expect(Number.isInteger(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(6);
    }
  });

  it('不消耗 rng：同一 counter 结果恒等', () => {
    const rng = makeRng(1);
    const [a] = nextFloat(rng);
    const [b] = nextFloat(rng);
    expect(a).toBe(b);
  });

  it('advance 后 counter 递增', () => {
    const rng = makeRng(1);
    const [, next] = nextFloat(rng);
    expect(next.counter).toBe(rng.counter + 1);
    expect(next.seed).toBe(rng.seed);
  });
});

describe('fork 独立随机流', () => {
  it('hashSeed 对相同输入恒定、对不同输入不同', () => {
    expect(hashSeed(['weather', 0])).toBe(hashSeed(['weather', 0]));
    expect(hashSeed(['weather', 0])).not.toBe(hashSeed(['battle', 0]));
  });

  it('不同 label 的 fork 流序列不同', () => {
    const base = makeRng(1);
    const [a] = nextFloat(fork(base, 'weather'));
    const [b] = nextFloat(fork(base, 'battle'));
    expect(a).not.toBe(b);
  });

  it('同 label 同 counter 的 fork 流一致且记录计数器', () => {
    const base = makeRng(1);
    const f1 = fork(base, 'weather');
    const f2 = fork(base, 'weather');
    expect(f1.seed).toBe(f2.seed);
    expect(f1.forks['weather']).toBe(f2.forks['weather']);
    // forks[label] 表示该流已派发次数：首次派发后为 1
    expect(f1.forks['weather']).toBe(1);
  });

  it('fork 不污染主流（主流 counter 不变）', () => {
    const base = makeRng(7);
    void nextFloat(fork(base, 'weather'));
    expect(base.counter).toBe(0);
  });
});
