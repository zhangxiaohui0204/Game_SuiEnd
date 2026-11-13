/**
 * 立绘提供者（GAME_DESIGN §8.2）。
 *
 * `staticPortraitProvider` 读取构建期 manifest，命中已出图人物；未命中返回占位，
 * 零网络请求，缺图也不会破图。manifest v2 为每人带 `rev`（产物内容 hash），
 * URL 拼成 `?v=rev`：换图即换 URL，绕开 `/portraits/*` 的一年 immutable 缓存。
 * 后续接入图集时实现新的 PortraitProvider 并注入 OfficerPortrait，UI 无需修改。
 */
import portraitManifest from './portraitManifest.json';

export type PortraitVariant = 'base' | 'smile' | 'angry' | 'old';

export type PortraitHandle =
  { kind: 'image'; url: string; avatarUrl?: string } | { kind: 'placeholder'; seed: string };

export interface PortraitProvider {
  get: (officerId: string, variant?: PortraitVariant) => PortraitHandle;
}

interface PortraitEntry {
  name: string;
  born: number;
  ageAtStart: number;
  rev: string;
  base: string;
  avatar: string;
}

const PORTRAITS = (portraitManifest as { portraits: Record<string, PortraitEntry> }).portraits;

/** 带内容版本的资源 URL；rev 缺失时回退原路径（旧 manifest 仍可显示）。 */
function versioned(url: string, rev: string | undefined): string {
  return rev === undefined || rev === '' ? url : `${url}?v=${rev}`;
}

/** 静态清单：覆盖已有立绘的人物，其余人物自动回落占位；差分未出时统一用 base。 */
export const staticPortraitProvider: PortraitProvider = {
  get: (officerId) => {
    const entry = PORTRAITS[officerId];
    if (entry === undefined) {
      return { kind: 'placeholder', seed: officerId };
    }
    return {
      kind: 'image',
      url: versioned(entry.base, entry.rev),
      avatarUrl: versioned(entry.avatar, entry.rev)
    };
  }
};

/** MVP 占位：只返回稳定 seed，具体图形由 OfficerPortrait 本地渲染。 */
export const placeholderProvider: PortraitProvider = {
  get: (officerId) => ({ kind: 'placeholder', seed: officerId })
};
