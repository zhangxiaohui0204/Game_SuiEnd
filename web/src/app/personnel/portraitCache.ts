/**
 * 立绘图片缓存（P4-07）：缓存已预载/解码的 HTMLImageElement，重挂载不重新请求与解码。
 * 读档/换局时调用 clearPortraitCache()，避免跨局残留。
 */
import { LruCache } from '../common/lruCache';
import type { PortraitVariant } from './portraitProvider';

const MAX_PORTRAIT_ENTRIES = 120;

const imageCache = new LruCache<string, HTMLImageElement>(MAX_PORTRAIT_ENTRIES);

function cacheKey(officerId: string, variant: PortraitVariant, url: string): string {
  return `${officerId}|${variant}|${url}`;
}

/**
 * 命中则返回缓存中的图片元素；未命中则新建 Image 预载并入缓存。
 * 同一 (officerId, variant, url) 只会创建一个 Image 实例。
 */
export function getPortraitImage(
  officerId: string,
  variant: PortraitVariant,
  url: string
): HTMLImageElement {
  const key = cacheKey(officerId, variant, url);
  const cached = imageCache.get(key);
  if (cached !== undefined) {
    return cached;
  }
  const image = new Image();
  // 加载失败（404/损坏）时立刻移出缓存：否则该 key 会永久钉住一张坏图，
  // 后续挂载即便资源已恢复也拿不到新请求。
  image.onerror = () => {
    imageCache.delete(key);
  };
  image.src = url;
  imageCache.set(key, image);
  return image;
}

/** 清空立绘缓存；读档/换局时调用一次即可。 */
export function clearPortraitCache(): void {
  imageCache.clear();
}

/** 当前缓存条目数（测试与诊断用）。 */
export function portraitCacheSize(): number {
  return imageCache.size;
}
