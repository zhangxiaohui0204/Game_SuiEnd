/**
 * 通用 LRU 缓存（P4-07）：按条目上限淘汰最久未使用项。
 * 用 Map 的插入顺序维护 LRU 次序——命中或写入后先删再插即刷新为最新。
 */
export class LruCache<K, V> {
  private readonly maxEntries: number;
  private readonly entries = new Map<K, V>();

  constructor(maxEntries = 120) {
    this.maxEntries = Math.max(1, Math.floor(maxEntries));
  }

  /** 当前缓存条目数。 */
  get size(): number {
    return this.entries.size;
  }

  /** 是否存在且不刷新次序。 */
  has(key: K): boolean {
    return this.entries.has(key);
  }

  /** 读取并刷新为最近使用；未命中返回 undefined。 */
  get(key: K): V | undefined {
    if (!this.entries.has(key)) {
      return undefined;
    }
    const value = this.entries.get(key) as V;
    this.entries.delete(key);
    this.entries.set(key, value);
    return value;
  }

  /** 写入并刷新为最近使用；超过上限时淘汰最久未使用的条目。 */
  set(key: K, value: V): void {
    if (this.entries.has(key)) {
      this.entries.delete(key);
    }
    this.entries.set(key, value);
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next();
      if (oldest.done === true) {
        break;
      }
      this.entries.delete(oldest.value);
    }
  }

  delete(key: K): boolean {
    return this.entries.delete(key);
  }

  clear(): void {
    this.entries.clear();
  }
}
