/**
 * 可复现随机数（01-architecture §10：禁止 Math.random/Date.now 参与规则）。
 * 纯函数式：next 不突变输入，返回 [值, 新 Rng]；同一 (seed,counter) 永远得到同一值。
 */
import type { Rng } from './types';

/** xmur3 风格哈希：把任意种子/标签字符串折叠成 32 位整数，用于派生独立随机流。 */
export function hashSeed(parts: Array<string | number>): number {
  const input = parts.join('|');
  let h = 1779033703 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    h = Math.imul(h ^ input.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

/** mulberry32：由 seed 生成 [0,1) 伪随机序列。 */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 下一个 [0,1) 随机数，返回 [值, 推进后的 Rng]。 */
export function nextFloat(rng: Rng): [number, Rng] {
  const value = mulberry32(hashSeed([rng.seed, rng.counter]))();
  return [value, { ...rng, counter: rng.counter + 1 }];
}

/** 下一个 [0, maxExclusive) 整数，返回 [值, 推进后的 Rng]。 */
export function nextInt(rng: Rng, maxExclusive: number): [number, Rng] {
  const [value, next] = nextFloat(rng);
  return [Math.floor(value * maxExclusive), next];
}

/**
 * 派生独立随机流（05-backend-interactions §8.3：weather/battle/events 各自 fork）。
 * fork 流以 label 哈希为新 seed，并记录独立计数器；不消耗主流的 counter。
 */
export function fork(rng: Rng, label: string): Rng {
  const counter = rng.forks[label] ?? 0;
  return {
    seed: hashSeed([rng.seed, label]),
    counter,
    forks: { ...rng.forks, [label]: counter + 1 }
  };
}
