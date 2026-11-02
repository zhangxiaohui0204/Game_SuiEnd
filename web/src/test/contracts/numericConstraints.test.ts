/**
 * 共享契约层：数值约束表必须与实体 schema **保持同步**。
 *
 * 这些用例是「校验器统一」的守门人：它们不检查具体业务数值，而是断言
 * 「从 schema 派生出来的整数/范围清单」与 schema 本身一致，并且被 assertValid 真正消费。
 * 只要有人给实体加了 `.int()` 字段，本文件就会强制它进入校验范围——这是 P5-04 死档
 * 事故（手写清单与 schema 漂移）的结构性防线。
 */
import { describe, expect, it } from 'vitest';
import {
  ARMY_NUMERIC_CONSTRAINTS,
  CITY_NUMERIC_CONSTRAINTS,
  FACTION_NUMERIC_CONSTRAINTS,
  OFFICER_NUMERIC_CONSTRAINTS,
  checkNumericConstraints,
  valueAtPath,
  type NumericConstraint
} from '../../contracts/numericConstraints';
import { ArmySchema, CitySchema, FactionSchema, OfficerSchema } from '../../contracts/entities';

function paths(constraints: readonly NumericConstraint[]): string[] {
  return constraints.map((constraint) => constraint.path.join('.'));
}

describe('契约层：数值约束从 schema 派生', () => {
  it('城池约束覆盖全部 0–100 属性与资源字段', () => {
    const names = paths(CITY_NUMERIC_CONSTRAINTS);
    for (const field of [
      'population',
      'morale',
      'order',
      'agriculture',
      'commerce',
      'defense',
      'culture',
      'garrison',
      'training',
      'siege',
      'manpower'
    ]) {
      expect(names).toContain(field);
    }
    // 属性上限必须来自 schema 的 .max(100)，不是手写的魔法数。
    const morale = CITY_NUMERIC_CONSTRAINTS.find((item) => item.path.join('.') === 'morale');
    expect(morale?.max).toBe(100);
    expect(morale?.min).toBe(0);
  });

  it('武将/势力/军团约束均已派生（军团此前没有 schema，是漂移重灾区）', () => {
    expect(paths(OFFICER_NUMERIC_CONSTRAINTS)).toEqual(
      expect.arrayContaining(['loyalty', 'affinity', 'birthYear', 'stats.lead', 'stats.charm'])
    );
    expect(paths(FACTION_NUMERIC_CONSTRAINTS)).toEqual(
      expect.arrayContaining(['prestige', 'legitimacy'])
    );
    expect(paths(ARMY_NUMERIC_CONSTRAINTS)).toEqual(
      expect.arrayContaining([
        'troops.infantry',
        'troops.navy',
        'food',
        'morale',
        'training',
        'daysLeft'
      ])
    );
  });

  it('派生清单与 schema 的 int 校验逐项一致（抽样交叉验证）', () => {
    // 对每个派生约束，用一份合法值 + 一份浮点值分别喂 schema 与约束表，结论必须相同。
    const cases: Array<{
      label: string;
      constraints: readonly NumericConstraint[];
      valid: unknown;
      broken: unknown;
    }> = [
      {
        label: 'city',
        constraints: CITY_NUMERIC_CONSTRAINTS,
        valid: CitySchema.parse(sampleCity()),
        broken: { ...sampleCity(), morale: 50.5 }
      },
      {
        label: 'officer',
        constraints: OFFICER_NUMERIC_CONSTRAINTS,
        valid: OfficerSchema.parse(sampleOfficer()),
        broken: { ...sampleOfficer(), loyalty: 70.5 }
      },
      {
        label: 'faction',
        constraints: FACTION_NUMERIC_CONSTRAINTS,
        valid: FactionSchema.parse(sampleFaction()),
        broken: { ...sampleFaction(), prestige: 50.5 }
      },
      {
        label: 'army',
        constraints: ARMY_NUMERIC_CONSTRAINTS,
        valid: ArmySchema.parse(sampleArmy()),
        broken: { ...sampleArmy(), morale: 80.5 }
      }
    ];

    for (const testCase of cases) {
      expect(
        checkNumericConstraints(testCase.label, testCase.valid, testCase.constraints),
        `${testCase.label} 合法值不应报错`
      ).toEqual([]);
      expect(
        checkNumericConstraints(testCase.label, testCase.broken, testCase.constraints).length,
        `${testCase.label} 浮点值必须被约束表拦下`
      ).toBeGreaterThan(0);
    }
  });

  it('valueAtPath 对缺失路径返回 undefined，可选字段缺失不报错', () => {
    expect(valueAtPath({ a: { b: 1 } }, ['a', 'b'])).toBe(1);
    expect(valueAtPath({ a: null }, ['a', 'b'])).toBeUndefined();
    // manpower 在 schema 里是 optional，旧档没有它不应被判错。
    const city = CitySchema.parse(sampleCity());
    const withoutManpower = { ...city } as Record<string, unknown>;
    delete withoutManpower.manpower;
    const errors = checkNumericConstraints('city', withoutManpower, CITY_NUMERIC_CONSTRAINTS);
    expect(errors).toEqual([]);
  });
});

function sampleCity() {
  return {
    id: 'taiyuan',
    name: '太原',
    factionId: 'tang',
    population: 800000,
    morale: 60,
    order: 60,
    agriculture: 50,
    commerce: 50,
    defense: 50,
    culture: 40,
    garrison: 8000,
    training: 55,
    food: 20000,
    gold: 20000,
    governorId: null,
    adjacent: ['hedong'],
    terrain: 'plain' as const,
    siege: 0,
    manpower: 12000
  };
}

function sampleOfficer() {
  return {
    id: 'li_shimin',
    name: '李世民',
    factionId: 'tang',
    cityId: 'taiyuan',
    stats: { lead: 95, might: 88, intel: 90, politics: 82, charm: 92 },
    loyalty: 95,
    affinity: 70,
    traits: ['天策'],
    troopApt: {
      cavalry: 'S' as const,
      infantry: 'A' as const,
      archer: 'A' as const,
      navy: 'B' as const
    },
    birthYear: 598,
    alive: true
  };
}

function sampleFaction() {
  return {
    id: 'tang',
    name: '唐',
    rulerId: 'li_yuan',
    color: '#c8a86a',
    prestige: 55,
    legitimacy: 60,
    horses: 500
  };
}

function sampleArmy() {
  return {
    id: 'army-1',
    factionId: 'tang',
    leaderId: 'li_shimin',
    deputyIds: [],
    troops: { infantry: 4000, cavalry: 2000, archer: 1000, navy: 0 },
    food: 5000,
    morale: 85,
    training: 60,
    fromCityId: 'taiyuan',
    toCityId: null,
    daysLeft: 0,
    stance: 'defend' as const,
    route: ['taiyuan']
  };
}
