/**
 * 立绘提供者（GAME_DESIGN §8.2）。
 *
 * 第一阶段：`staticPortraitProvider` 读取构建期 manifest，命中 10 位已出图人物；
 * 未命中时返回占位，零网络请求，缺图也不会破图。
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
  base: string;
  avatar: string;
}

const PORTRAITS = (portraitManifest as { portraits: Record<string, PortraitEntry> }).portraits;

/** 第一阶段静态清单：只覆盖已有立绘的 10 人，其余人物自动回落占位；差分未出时统一用 base。 */
export const staticPortraitProvider: PortraitProvider = {
  get: (officerId) => {
    const entry = PORTRAITS[officerId];
    if (entry === undefined) {
      return { kind: 'placeholder', seed: officerId };
    }
    return { kind: 'image', url: entry.base, avatarUrl: entry.avatar };
  }
};

/** MVP 占位：只返回稳定 seed，具体图形由 OfficerPortrait 本地渲染。 */
export const placeholderProvider: PortraitProvider = {
  get: (officerId) => ({ kind: 'placeholder', seed: officerId })
};
