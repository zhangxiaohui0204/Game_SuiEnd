/**
 * 游戏内背景场景选择（P6-01 P2）：纯函数，便于单测锁定优先级。
 *
 * 优先级：战报 > 终局 > 事件 > 外交 > 城池。
 * 战报天气模块尚未落地，先固定 clear；非平原/非 clear 由解析链回落 battle_default。
 */
import type { BackgroundScene } from '../background/manifestSchema';
import type { BackgroundContext } from '../background/resolveBackground';

export interface GameBackgroundInput {
  /** 有战报且战报城市可解析时传地形；无战报传 null。 */
  battleCityTerrain: string | null;
  /** 终局类型；未终局传 null。 */
  outcomeKind: string | null;
  /** 事件弹窗打开且有事件 id 时传 id；关闭或无事传 null。 */
  eventId: string | null;
  activeView: string;
  /** 当前选中城池地形；未选中传 plain。 */
  cityTerrain: string;
}

export interface GameBackground {
  scene: BackgroundScene;
  context: BackgroundContext;
}

export function resolveGameBackground(input: GameBackgroundInput): GameBackground {
  if (input.battleCityTerrain !== null) {
    return { scene: 'battle', context: { terrain: input.battleCityTerrain, weather: 'clear' } };
  }
  if (input.outcomeKind !== null) {
    return { scene: 'ending', context: { endingId: input.outcomeKind } };
  }
  if (input.eventId !== null) {
    return { scene: 'event', context: { eventId: input.eventId } };
  }
  if (input.activeView === 'diplomacy') {
    return { scene: 'diplomacy', context: {} };
  }
  return { scene: 'city', context: { terrain: input.cityTerrain } };
}
