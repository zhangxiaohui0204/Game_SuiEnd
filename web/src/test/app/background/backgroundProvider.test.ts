// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearBackgroundFailures,
  getActiveBackgroundUrl,
  loadBackground,
  prefetchSceneBackgrounds,
  resetBackgroundCache,
  subscribeBackgroundUrl
} from '../../../app/background/backgroundProvider';
import { createManifestFixture } from './manifestFixture';

/** 记录被请求的 URL；`failing` 里的 URL 触发 onerror，其余触发 onload。 */
const requested: string[] = [];
const failing = new Set<string>();

class FakeImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  private value = '';

  set src(next: string) {
    this.value = next;
    requested.push(next);
    queueMicrotask(() => {
      if (failing.has(next)) {
        this.onerror?.();
      } else {
        this.onload?.();
      }
    });
  }

  get src(): string {
    return this.value;
  }
}

function stubFetch(body: unknown, ok = true): void {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve({
        ok,
        status: ok ? 200 : 404,
        json: () => Promise.resolve(body)
      })
    )
  );
}

beforeEach(() => {
  requested.length = 0;
  failing.clear();
  resetBackgroundCache();
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetBackgroundCache();
});

describe('backgroundProvider', () => {
  it('manifest 校验失败时降级为无图，不抛异常', async () => {
    stubFetch({ version: 1 });

    await expect(loadBackground('main')).resolves.toEqual({ kind: 'none' });
  });

  it('manifest 404 时降级为无图', async () => {
    stubFetch({}, false);

    await expect(loadBackground('city', { terrain: 'plain' })).resolves.toEqual({ kind: 'none' });
  });

  it('单张图失败时跳过该路径并改用下一条', async () => {
    stubFetch(createManifestFixture());
    failing.add('/backgrounds/city/city_river.webp');

    const handle = await loadBackground('city', { terrain: 'river' });

    expect(handle).toEqual({ kind: 'image', url: '/backgrounds/city/city_plain.webp' });
    expect(requested).toContain('/backgrounds/city/city_river.webp');
    expect(requested).toContain('/backgrounds/city/city_plain.webp');
  });

  it('clearBackgroundFailures 后再次请求会重试之前失败的图', async () => {
    stubFetch(createManifestFixture());
    failing.add('/backgrounds/city/city_river.webp');

    const first = await loadBackground('city', { terrain: 'river' });
    expect(first).toEqual({ kind: 'image', url: '/backgrounds/city/city_plain.webp' });

    failing.clear();
    clearBackgroundFailures();
    const second = await loadBackground('city', { terrain: 'river' });

    expect(second).toEqual({ kind: 'image', url: '/backgrounds/city/city_river.webp' });
  });

  it('解码成功的图再次请求时不再创建新的 Image', async () => {
    stubFetch(createManifestFixture());

    const first = await loadBackground('city', { terrain: 'hill' });
    const second = await loadBackground('city', { terrain: 'hill' });

    expect(first).toEqual(second);
    expect(requested.filter((url) => url.endsWith('city_hill.webp'))).toHaveLength(1);
  });

  it('预取六种地形 + 四个默认场景，每个 URL 只请求一次', async () => {
    stubFetch(createManifestFixture());
    const idle = vi.fn((callback: () => void) => callback());
    vi.stubGlobal('requestIdleCallback', idle);

    prefetchSceneBackgrounds();
    await vi.waitFor(() => {
      expect(requested.length).toBeGreaterThan(0);
    });

    expect(idle).toHaveBeenCalledTimes(1);
    expect(requested.filter((url) => url.endsWith('city_mountain.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('city_pass.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('city_desert.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('battle_default.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('event_default.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('diplomacy_default.webp'))).toHaveLength(1);
    expect(requested.filter((url) => url.endsWith('ending_default.webp'))).toHaveLength(1);
    // 6 张地形 + 4 张场景默认图，地址互不重复。
    expect(requested).toHaveLength(10);
    expect(requested.filter((url) => url.endsWith('city_plain.webp'))).toHaveLength(1);
  });

  it('解码成功后广播当前背景，订阅方可拿到 URL', async () => {
    stubFetch(createManifestFixture());
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeBackgroundUrl((url) => seen.push(url));

    const handle = await loadBackground('city', { terrain: 'river' });

    expect(getActiveBackgroundUrl()).toBe('/backgrounds/city/city_river.webp');
    expect(seen).toEqual(['/backgrounds/city/city_river.webp']);
    unsubscribe();
    expect(handle).toEqual({ kind: 'image', url: '/backgrounds/city/city_river.webp' });
  });

  it('无可用图时把当前背景广播为 null', async () => {
    stubFetch({ version: 1 });
    const seen: Array<string | null> = [];
    subscribeBackgroundUrl((url) => seen.push(url));

    await loadBackground('main');

    expect(getActiveBackgroundUrl()).toBeNull();
    expect(seen.length).toBe(0);
  });
});
