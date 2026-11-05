/**
 * 背景图解析（P6-01）：纯函数，无 React、无 DOM、无 IO、不读 `import.meta`。
 *
 * 优先级（spec §3.6）：精确 key（byEvent / byEnding）→ 组合 key（battle 的地形+天气）
 * → 分类（main 的季节 / city 的地形）→ 场景默认 → manifest 全局默认 → 无图。
 * `skip` 里的路径视为不可用，用于单图 404 后改试下一条。
 */
import type { BackgroundManifest, BackgroundScene } from './manifestSchema';

export interface BackgroundContext {
  season?: string;
  terrain?: string;
  weather?: string;
  eventId?: string;
  endingId?: string;
}

export interface BackgroundResolution {
  /** 相对 `backgrounds/` 的路径；无可用图时为 undefined。 */
  url?: string;
  /** CSS 渐变兜底，恒为 `manifest.fallback`。 */
  fallback: string;
}

/** 按优先级列出候选路径，最后统一过滤 `skip`。 */
function candidatePaths(
  scene: BackgroundScene,
  context: BackgroundContext,
  manifest: BackgroundManifest
): Array<string | undefined> {
  const candidates: Array<string | undefined> = [];
  // manifest 校验通过时每个场景都有 default；这里的可选链只为手写对象与旧 manifest 兜底。
  const entry: Partial<BackgroundManifest['scenes'][BackgroundScene]> | undefined =
    manifest.scenes[scene];

  if (context.eventId !== undefined) {
    candidates.push(entry?.byEvent?.[context.eventId]);
  }
  if (context.endingId !== undefined) {
    candidates.push(entry?.byEnding?.[context.endingId]);
  }
  if (scene === 'battle' && context.terrain !== undefined && context.weather !== undefined) {
    candidates.push(entry?.byTerrainWeather?.[`${context.terrain}_${context.weather}`]);
  }
  if (scene === 'main' && context.season !== undefined) {
    candidates.push(manifest.scenes.main?.bySeason?.[context.season]);
  }
  if (scene === 'city' && context.terrain !== undefined) {
    const byTerrain: Partial<Record<string, string>> | undefined =
      manifest.scenes.city?.byTerrain;
    candidates.push(byTerrain?.[context.terrain]);
  }

  candidates.push(entry?.default, manifest.default);
  return candidates;
}

export function resolveBackground(
  scene: BackgroundScene,
  context: BackgroundContext,
  manifest: BackgroundManifest,
  skip?: ReadonlySet<string>
): BackgroundResolution {
  for (const candidate of candidatePaths(scene, context, manifest)) {
    if (candidate !== undefined && !(skip?.has(candidate) ?? false)) {
      return { url: candidate, fallback: manifest.fallback };
    }
  }
  return { fallback: manifest.fallback };
}
