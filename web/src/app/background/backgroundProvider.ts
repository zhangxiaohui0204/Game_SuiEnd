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
/** 图片解码缓存上限：P2 共 18 张，留 6 条余量避免场景切换时互相驱逐。 */
const MAX_DECODED_IMAGES = 24;
/** 解析链最多尝试几条，防 skip 链异常时死循环。 */
const MAX_ATTEMPTS = 8;

const decodedImages = new Map<string, HTMLImageElement>();
const failedPaths = new Set<string>();
let manifestPromise: Promise<BackgroundManifest | null> | null = null;

/**
 * 当前生效的背景图 URL（供地图等局部容器复用同一张图）。
 *
 * 由 provider 在解码成功后广播，不经过 GameShell 的 state：
 * 否则每切一次场景都要重渲染整个外壳，而外壳是连接 111 个节点的聚合点。
 */
let activeUrl: string | null = null;
const activeUrlListeners = new Set<(url: string | null) => void>();

function publishActiveUrl(url: string | null): void {
  if (activeUrl === url) {
    return;
  }
  activeUrl = url;
  for (const listener of activeUrlListeners) {
    listener(url);
  }
}

/** 当前背景图；无图或尚未解析时为 null。 */
export function getActiveBackgroundUrl(): string | null {
  return activeUrl;
}

/** 订阅背景图变化；返回取消订阅函数。 */
export function subscribeBackgroundUrl(listener: (url: string | null) => void): () => void {
  activeUrlListeners.add(listener);
  return () => {
    activeUrlListeners.delete(listener);
  };
}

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
    publishActiveUrl(null);
    return { kind: 'none' };
  }
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
    const { url } = resolveBackground(scene, context, manifest, failedPaths);
    if (url === undefined) {
      publishActiveUrl(null);
      return { kind: 'none' };
    }
    const absolute = joinBackgroundUrl(baseUrl(), url);
    try {
      await decodeImage(absolute);
      // 解码完成后才广播：订阅方拿到的是可直接绘制的图，不会先白后亮。
      publishActiveUrl(absolute);
      return { kind: 'image', url: absolute };
    } catch (error: unknown) {
      failedPaths.add(url);
      console.debug('[background] 单张图不可用，改试下一条', error);
    }
  }
  publishActiveUrl(null);
  return { kind: 'none' };
}

/** 除城池外只需一张默认图、且都由弹窗突发进入的场景。 */
const DEFAULT_ONLY_SCENES = ['battle', 'event', 'diplomacy', 'ending'] as const;

/**
 * 空闲预取全部「可预知」的场景背景（spec §3.7 对 §10.4「只预取当前场景」的明确偏离）：
 * 城池 6 张地形图 + 4 个默认场景图，合计约 1.6MB。由本机 `127.0.0.1` 分发，
 * 换来切城与开战/事件弹窗零等待——这几种进入方式都是突发的，最不适合现拉。
 */
export function prefetchSceneBackgrounds(): void {
  const run = (): void => {
    void loadManifest().then((manifest) => {
      if (manifest === null) {
        return;
      }
      // 按 URL 去重：地形别名与场景默认图可能指向同一文件，不并发创建重复 Image。
      const urls = new Set<string>();
      for (const terrain of TERRAIN_KEYS) {
        const { url } = resolveBackground('city', { terrain }, manifest, failedPaths);
        if (url !== undefined) {
          urls.add(url);
        }
      }
      for (const scene of DEFAULT_ONLY_SCENES) {
        const { url } = resolveBackground(scene, {}, manifest, failedPaths);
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

/**
 * 清空失败路径记录；换局时调用。
 *
 * `failedPaths` 会把一次瞬时 404（宿主刚重启、静态资源临时缺失）永久钉死在本局，
 * 与立绘缓存同样需要随换局复位。只清失败记录，不动已解码的图片与 manifest。
 */
export function clearBackgroundFailures(): void {
  failedPaths.clear();
}

/** 清空 manifest、解码缓存与当前背景；测试与换局诊断用。 */
export function resetBackgroundCache(): void {
  manifestPromise = null;
  failedPaths.clear();
  decodedImages.clear();
  publishActiveUrl(null);
}
