import {
  troopTotal
} from '../battle';
import type {
  Army,
  City,
  ErrorCode,
  GameState,
  Officer,
  QualityMix,
  TroopMix
} from '../types';
import type { MarchRoute } from './route';

export const MAX_DEPUTIES = 2;
export const INITIAL_ARMY_MORALE = 80;

export function addMix(a: TroopMix, b: TroopMix): TroopMix {
  return {
    infantry: a.infantry + b.infantry,
    cavalry: a.cavalry + b.cavalry,
    archer: a.archer + b.archer,
    navy: a.navy + b.navy
  };
}

export function addQuality(a: QualityMix, b: QualityMix): QualityMix {
  return {
    rookie: a.rookie + b.rookie,
    veteran: a.veteran + b.veteran,
    elite: a.elite + b.elite
  };
}

export function subtractMix(a: TroopMix, b: TroopMix): TroopMix {
  return {
    infantry: Math.max(0, a.infantry - b.infantry),
    cavalry: Math.max(0, a.cavalry - b.cavalry),
    archer: Math.max(0, a.archer - b.archer),
    navy: Math.max(0, a.navy - b.navy)
  };
}

export function subtractQuality(a: QualityMix, b: QualityMix): QualityMix {
  return {
    rookie: Math.max(0, a.rookie - b.rookie),
    veteran: Math.max(0, a.veteran - b.veteran),
    elite: Math.max(0, a.elite - b.elite)
  };
}

export function normalizeMix(mix: TroopMix, total: number): TroopMix {
  const next = { ...mix };
  const diff = total - troopTotal(next);
  if (diff >= 0) {
    next.infantry += diff;
    return next;
  }
  let remove = -diff;
  for (const key of ['infantry', 'cavalry', 'archer', 'navy'] as const) {
    const cut = Math.min(next[key], remove);
    next[key] -= cut;
    remove -= cut;
    if (remove === 0) {
      break;
    }
  }
  return next;
}

export function normalizeQuality(quality: QualityMix, total: number): QualityMix {
  const next = { ...quality };
  const diff = total - (next.rookie + next.veteran + next.elite);
  if (diff >= 0) {
    next.veteran += diff;
    return next;
  }
  let remove = -diff;
  for (const key of ['rookie', 'veteran', 'elite'] as const) {
    const cut = Math.min(next[key], remove);
    next[key] -= cut;
    remove -= cut;
    if (remove === 0) {
      break;
    }
  }
  return next;
}

export type MilitaryFailure = { ok: false; code: ErrorCode; message: string };

export interface CreatePlan {
  ok: true;
  city: City;
  leader: Officer;
  deputies: Officer[];
  total: number;
}

export interface MarchPlan {
  ok: true;
  army: Army;
  target: City;
  route: MarchRoute;
}

export function fail(code: ErrorCode, message: string): MilitaryFailure {
  return { ok: false, code, message };
}

export function armyIdFor(state: GameState, cityId: string): string {
  return `army-${state.date.year}-${state.date.month}-${cityId}`;
}

export function isOfficerAvailable(
  state: GameState,
  officer: Officer,
  cityId: string,
  factionId: string
): boolean {
  return (
    officer.alive &&
    officer.factionId === factionId &&
    officer.cityId === cityId &&
    !Object.values(state.armies).some(
      (army) => army.leaderId === officer.id || army.deputyIds.includes(officer.id)
    )
  );
}

export function withoutArmy(armies: Record<string, Army>, armyId: string): Record<string, Army> {
  const next = { ...armies };
  delete next[armyId];
  return next;
}

/** 编成校验；createArmy 与 can 共用，保证按钮禁用原因与执行结果一致。 */
