/**
 * 背景图 provider（P6-01）：拉 manifest、按解析结果预载图片、记录失败 URL。
 *
 * 与立绘的差别（spec §3.8）：立绘 provider 是同步占位 handle，解码缓存在另一个模块；
 * 这里把「拿 manifest + 解码 + 失败重试」放在一处，组件只认 handle。
 * 失败一律降级为 `{ kind: 'none' }`，不抛异常、不弹提示。
 */
import { joinBackgroundUrl } from './backgroundUrl';
import { backgroundManifestSchema, TERRAIN_KEYS } from './manifestSchema';
import type { BackgroundManifest, BackgroundScene } from './manifestSchema';
import { resolveBackground } from './resolveBackground';
import type { BackgroundContext } from './resolveBackground';

export type BackgroundHandle = { kind: 'image'; url: string } | { kind: 'none' };

const MANIFEST_PATH = 'manifest.json';
/** 图片解码缓存上限：本期 5 张 + P2 十余张，16 条够用。 */
const MAX_DECODED_IMAGES = 16;
/** 解析链最多尝试几条，防 skip 链异常时死循环。 */
const MAX_ATTEMPTS = 8;

const decodedImages = new Map<string, HTMLImageElement>();
const failedPaths = new Set<string>();
let manifestPromise: Promise<BackgroundManifest | null> | null = null;

function baseUrl(): string {
  return import.meta.env.BASE_URL;
}

function fetchManifest(): Promise<BackgroundManifest | null> {
  const url = joinBackgroundUrl(baseUrl(), MANIFEST_PATH);
  return fetch(url)
    .then(async (response) => {
      if (!response.ok) {
        throw new Error(`manifest 请求失败：${response.status}`);
      }
      const parsed = backgroundManifestSchema.safeParse(await response.json());
      if (!parsed.success) {
        throw new Error(`manifest 校验失败：${parsed.error.issues[0]?.message ?? '未知原因'}`);
      }
      return parsed.data;
    })
    .catch((error: unknown) => {
      // 记一条 debug 后长期降级为渐变：不重试、不弹窗。
      console.debug('[background] manifest 不可用，回落 CSS 渐变', error);
      return null;
    });
}

function loadManifest(): Promise<BackgroundManifest | null> {
  if (manifestPromise === null) {
    manifestPromise = fetchManifest();
  }
  return manifestPromise;
}

function trimDecodedImages(): void {
  while (decodedImages.size > MAX_DECODED_IMAGES) {
    const oldest = decodedImages.keys().next();
    if (oldest.done === true) {
      return;
    }
    decodedImages.delete(oldest.value);
  }
}

/** 解码一张图；命中缓存直接复用，失败时移出缓存。 */
function decodeImage(url: string): Promise<HTMLImageElement> {
  const cached = decodedImages.get(url);
  if (cached !== undefined) {
    decodedImages.delete(url);
    decodedImages.set(url, cached);
    return Promise.resolve(cached);
  }
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      decodedImages.set(url, image);
      trimDecodedImages();
      resolve(image);
    };
    image.onerror = () => {
      decodedImages.delete(url);
      reject(new Error(`背景图加载失败：${url}`));
    };
    image.src = url;
  });
}

/**
 * 解析并预载当前场景的背景图。整条解析链都不可用时返回 `none`，
 * 调用方据此不渲染 `<img>`，露出 `body` 渐变。
 */
export async function loadBackground(
  scene: BackgroundScene,
  context: BackgroundContext = {}
): Promise<BackgroundHandle> {
  const manifest = await loadManifest();
  if (manifest === null) {
    return { kind: 'none' };
  }
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { url } = resolveBackground(scene, context, manifest, failedPaths);
    if (url === undefined) {
      return { kind: 'none' };
    }
    const absolute = joinBackgroundUrl(baseUrl(), url);
    try {
      await decodeImage(absolute);
      return { kind: 'image', url: absolute };
    } catch (error: unknown) {
      failedPaths.add(url);
      console.debug('[background] 单张图不可用，改试下一条', error);
    }
  }
  return { kind: 'none' };
}

/**
 * 空闲预取全部已发布地形图（spec §3.7 对 §10.4「只预取当前场景」的明确偏离）：
 * 本机 `127.0.0.1` 分发、4 张合计 ≤1.2MB，换来切城零等待。
 */
export function prefetchCityBackgrounds(): void {
  const run = (): void => {
    void loadManifest().then((manifest) => {
      if (manifest === null) {
        return;
      }
      // pass/desert 指向与 mountain/plain 相同的文件，先按 URL 去重，避免并发时创建重复的 Image。
      const urls = new Set<string>();
      for (const terrain of TERRAIN_KEYS) {
        const { url } = resolveBackground('city', { terrain }, manifest, failedPaths);
        if (url !== undefined) {
          urls.add(url);
        }
      }
      for (const url of urls) {
        void decodeImage(joinBackgroundUrl(baseUrl(), url)).catch(() => undefined);
      }
    });
  };
  const requestIdle = (
    globalThis as {
      requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => void;
    }
  ).requestIdleCallback;
  if (typeof requestIdle === 'function') {
    requestIdle(run, { timeout: 2000 });
    return;
  }
  window.setTimeout(run, 800);
}

/** 清空 manifest 与解码缓存；测试与换局诊断用。 */
export function resetBackgroundCache(): void {
  manifestPromise = null;
  failedPaths.clear();
  decodedImages.clear();
}
