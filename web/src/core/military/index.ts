/**
 * 军团与行军（P1-09，02-module-spec §2.10）。
 *
 * P1 范围：
 * - 每城最多 1 支军团，统率上限 = 主将统率 × 100；
 * - 出征只能打相邻敌城，每月移动 1 跳；
 * - 月底行军 → 单场战斗 → 城池易主/残军返回；
 * - 阵法/战法/兵种相克/俘获/围城留到 P2。
 *
 * battle 保持纯函数；本模块负责把战报结果落盘为新的 GameState。
 *
 * 2026-10-29 拆分：route（路线）/ formations（编成）/ orders（机动与军令）/
 * estimate（战斗预估）/ preview（出征预览）/ movement（回合行军结算），
 * 共享辅助在 internal.ts；barrel 保持 `from '.../military'` 导入兼容。
 */
export { scaleTroops, troopTotal } from '../battle';
export * from './route';
export * from './formations';
export * from './orders';
export * from './estimate';
export * from './preview';
export * from './movement';
