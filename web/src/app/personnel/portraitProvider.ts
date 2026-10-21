/**
 * 立绘提供者（GAME_DESIGN §8.2）。
 *
 * P1 使用 PlaceholderProvider：本地生成占位，零网络请求，缺图也不会破图。
 * 后续接入图集时实现新的 PortraitProvider 并注入 OfficerPortrait，UI 无需修改。
 */
export type PortraitVariant = 'base' | 'smile' | 'angry' | 'old';

export type PortraitHandle = { kind: 'image'; url: string } | { kind: 'placeholder'; seed: string };

export interface PortraitProvider {
  get: (officerId: string, variant?: PortraitVariant) => PortraitHandle;
}

/** MVP 占位：只返回稳定 seed，具体图形由 OfficerPortrait 本地渲染。 */
export const placeholderProvider: PortraitProvider = {
  get: (officerId) => ({ kind: 'placeholder', seed: officerId })
};
