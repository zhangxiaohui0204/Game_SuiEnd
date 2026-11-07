/**
 * 当前背景图 URL 的订阅 hook（P6-01）。
 *
 * 地图这类需要在自身容器内再铺一层同一张图的组件用它，避免把 URL 一路透传
 * 经过 GameShell 的 state —— 那会让每次背景切换都重渲染整个外壳。
 */
import { useSyncExternalStore } from 'react';
import { getActiveBackgroundUrl, subscribeBackgroundUrl } from './backgroundProvider';

export function useBackgroundUrl(): string | null {
  return useSyncExternalStore(subscribeBackgroundUrl, getActiveBackgroundUrl, () => null);
}
