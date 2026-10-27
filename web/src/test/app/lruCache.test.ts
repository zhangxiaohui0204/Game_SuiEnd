import { describe, expect, it } from 'vitest';
import { LruCache } from '../../app/common/lruCache';

describe('LruCache', () => {
  it('get/set/has/delete/size 基本语义', () => {
    const cache = new LruCache<string, number>(3);
    expect(cache.get('a')).toBeUndefined();
    cache.set('a', 1);
    expect(cache.has('a')).toBe(true);
    expect(cache.get('a')).toBe(1);
    expect(cache.size).toBe(1);
    expect(cache.delete('a')).toBe(true);
    expect(cache.has('a')).toBe(false);
    expect(cache.size).toBe(0);
  });

  it('超过上限时淘汰最久未使用项', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);

    expect(cache.has('a')).toBe(false);
    expect(cache.has('b')).toBe(true);
    expect(cache.has('c')).toBe(true);
    expect(cache.size).toBe(2);
  });

  it('get 命中会刷新 LRU 次序', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    expect(cache.get('a')).toBe(1); // a 变为最近使用

    cache.set('c', 3); // 应淘汰 b

    expect(cache.has('a')).toBe(true);
    expect(cache.has('b')).toBe(false);
    expect(cache.has('c')).toBe(true);
  });

  it('set 已存在的 key 只刷新次序，不新增条目', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('a', 10); // a 刷新为最近使用

    cache.set('c', 3); // 淘汰 b

    expect(cache.get('a')).toBe(10);
    expect(cache.has('b')).toBe(false);
    expect(cache.size).toBe(2);
  });

  it('clear 清空全部条目', () => {
    const cache = new LruCache<string, number>(2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.clear();

    expect(cache.size).toBe(0);
    expect(cache.has('a')).toBe(false);
  });

  it('默认上限为 120', () => {
    const cache = new LruCache<number, number>();
    for (let index = 0; index < 130; index += 1) {
      cache.set(index, index);
    }

    expect(cache.size).toBe(120);
    expect(cache.has(0)).toBe(false);
    expect(cache.has(129)).toBe(true);
  });
});
