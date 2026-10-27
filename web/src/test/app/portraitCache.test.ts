// @vitest-environment jsdom
/**
 * 立绘 LRU 缓存单测（P4-07）：用假 Image 统计实例创建次数，
 * 断言命中不重复创建、未命中预载、clear() 可清空。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPortraitCache,
  getPortraitImage,
  portraitCacheSize
} from '../../app/personnel/portraitCache';

let created: Array<{ src: string }> = [];

beforeEach(() => {
  created = [];
  class FakeImage {
    src = '';
    onerror: (() => void) | null = null;

    constructor() {
      created.push(this);
    }
  }
  vi.stubGlobal('Image', FakeImage);
  clearPortraitCache();
});

afterEach(() => {
  vi.unstubAllGlobals();
  clearPortraitCache();
});

describe('portraitCache', () => {
  it('未命中时新建 Image 并预载 src', () => {
    const image = getPortraitImage('li_shimin', 'base', '/portraits/a.webp');

    expect(created).toHaveLength(1);
    expect(image.src).toBe('/portraits/a.webp');
    expect(portraitCacheSize()).toBe(1);
  });

  it('同一 key 命中缓存，不重复创建 Image', () => {
    const first = getPortraitImage('li_shimin', 'base', '/portraits/a.webp');
    const second = getPortraitImage('li_shimin', 'base', '/portraits/a.webp');

    expect(second).toBe(first);
    expect(created).toHaveLength(1);
  });

  it('officerId / variant / url 任一不同即为不同 key', () => {
    getPortraitImage('li_shimin', 'base', '/portraits/a.webp');
    getPortraitImage('li_shimin', 'smile', '/portraits/a.webp');
    getPortraitImage('li_shimin', 'base', '/portraits/b.webp');
    getPortraitImage('li_yuan', 'base', '/portraits/a.webp');

    expect(created).toHaveLength(4);
    expect(portraitCacheSize()).toBe(4);
  });

  it('clear() 清空缓存，之后重新创建', () => {
    getPortraitImage('li_shimin', 'base', '/portraits/a.webp');
    clearPortraitCache();

    expect(portraitCacheSize()).toBe(0);

    getPortraitImage('li_shimin', 'base', '/portraits/a.webp');
    expect(created).toHaveLength(2);
  });

  it('图片加载失败时移出缓存，下次重新创建', () => {
    const image = getPortraitImage('li_shimin', 'base', '/portraits/missing.webp') as unknown as {
      onerror: (() => void) | null;
    };
    expect(portraitCacheSize()).toBe(1);

    image.onerror?.();

    expect(portraitCacheSize()).toBe(0);
    getPortraitImage('li_shimin', 'base', '/portraits/missing.webp');
    expect(created).toHaveLength(2);
  });
});
