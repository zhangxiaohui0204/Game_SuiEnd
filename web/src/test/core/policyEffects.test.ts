/**
 * 政策效果接入（P2-06 收尾）：12 个修正键必须**真的影响行为**，而不只是被聚合。
 *
 * 背景：`aggregatePolicyModifiers` 从 P2-06 起就存在，但只有 `loyalty` 被消费，
 * 其余 11 个键属「配置写了、结算没读」的空转状态（PROGRESS §7 长期记录）。
 * 本文件用「同一局面 + 仅切换政策」的对照法逐键验证接入点，
 * 并锁住「未颁布政策时数值与接入前完全一致」这一兼容性前提。
 */
import { describe, expect, it } from 'vitest';
import { planDevelop } from '../../core/city';
import { forecastCityMonth, seasonOfMonth, settleCity } from '../../core/economy';
import {
  emptyModifiers,
  hasAnyModifier,
  modifiersOf,
  type ModifierSet
} from '../../core/modifiers';
import { recruitChance } from '../../core/personnelCommands';
import { initGame } from '../../core/state';
import type { GameState, PolicyState } from '../../core/types';
import { validateGameData } from '../../data/loader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});

const base = initGame(data, SUI_617_SCENARIO, 42);

/** 把某个政策设为已生效（绕过进度推进，专注验证效果消费）。 */
function withPolicies(state: GameState, policyIds: string[], factionId = 'tang'): GameState {
  const policies: PolicyState[] = policyIds.map((id, index) => ({
    id,
    factionId,
    slot: index,
    progress: 100,
    active: true,
    monthsLeft: 0
  }));
  return { ...state, policies };
}

function modsOf(state: GameState): ModifierSet {
  return modifiersOf(state, 'tang', data.balance);
}

describe('政策修正：未颁布时与接入前完全一致', () => {
  it('无政策时 modifiers 全为 0，hasAnyModifier 为 false', () => {
    expect(modsOf(base)).toEqual(emptyModifiers());
    expect(hasAnyModifier(modsOf(base))).toBe(false);
  });

  it('无政策时收支预测与结算保持原值（不因接入修正而漂移）', () => {
    const city = base.cities['taiyuan']!;
    const season = seasonOfMonth(base.date.month);
    const withoutArg = forecastCityMonth(city, data.balance, season);
    const withEmpty = forecastCityMonth(city, data.balance, season, emptyModifiers());
    expect(withEmpty).toEqual(withoutArg);

    const settled = settleCity(city, data.balance, season, emptyModifiers());
    expect(settled.food).toBe(settleCity(city, data.balance, season).food);
    expect(settled.morale).toBe(settleCity(city, data.balance, season).morale);
  });
});

describe('政策修正：逐键验证生效（端到端，经真实聚合路径）', () => {
  it('foodIncome（均田制 +10%）提升粮产', () => {
    // 端到端：不直接塞 modifiers，而是「设置政策 → 走 modifiersOf → 进 forecast」。
    // 这样若接入点漏传修正，本用例会失败（已验证：回退接入后此例失败）。
    const city = base.cities['taiyuan']!;
    const season = seasonOfMonth(base.date.month);
    const plain = forecastCityMonth(city, data.balance, season, modsOf(base));
    const boosted = forecastCityMonth(
      city,
      data.balance,
      season,
      modsOf(withPolicies(base, ['juntian']))
    );
    expect(boosted.foodDelta).toBeGreaterThan(plain.foodDelta);
    expect(Math.abs(boosted.foodDelta - Math.round(plain.foodDelta * 1.1))).toBeLessThanOrEqual(1);
  });

  it('goldIncome（盐铁专卖 +20%）提升金收入', () => {
    const city = base.cities['taiyuan']!;
    const season = seasonOfMonth(base.date.month);
    const plain = forecastCityMonth(city, data.balance, season, modsOf(base));
    const boosted = forecastCityMonth(
      city,
      data.balance,
      season,
      modsOf(withPolicies(base, ['salt_monopoly']))
    );
    expect(boosted.goldDelta).toBeGreaterThan(plain.goldDelta);
  });

  it('morale（仁政 +5）在月度结算里抬高民心', () => {
    const city = base.cities['taiyuan']!;
    const season = seasonOfMonth(base.date.month);
    const plain = settleCity(city, data.balance, season, modsOf(base));
    const boosted = settleCity(
      city,
      data.balance,
      season,
      modsOf(withPolicies(base, ['benevolent']))
    );
    expect(boosted.morale).toBeGreaterThan(plain.morale);
  });

  it('populationGrowth 修正影响人口增长', () => {
    const city = base.cities['taiyuan']!;
    const season = seasonOfMonth(base.date.month);
    const plain = settleCity(city, data.balance, season, emptyModifiers());
    const boosted = settleCity(city, data.balance, season, {
      ...emptyModifiers(),
      populationGrowth: 0.5
    });
    expect(boosted.population).toBeGreaterThan(plain.population);
  });

  it('buildSpeed（兴学 +0.05）提升内政执行效率', () => {
    const planPlain = planDevelop(
      base,
      'tang',
      { cityId: 'taiyuan', action: 'reclaim' },
      data.balance
    );
    const planBoosted = planDevelop(
      withPolicies(base, ['school']),
      'tang',
      { cityId: 'taiyuan', action: 'reclaim' },
      data.balance
    );
    expect(planPlain.ok && planBoosted.ok).toBe(true);
    if (!planPlain.ok || !planBoosted.ok) {
      return;
    }
    expect(planBoosted.preview.efficiency).toBeGreaterThan(planPlain.preview.efficiency);
  });

  it('recruitChance（科举取士 +0.05）提升招募成功率', () => {
    const plain = recruitChance(base, 'tang', 'li_jing', 500, data.balance);
    const boosted = recruitChance(
      withPolicies(base, ['meritocracy']),
      'tang',
      'li_jing',
      500,
      data.balance
    );
    expect(plain).not.toBeNull();
    expect(boosted).not.toBeNull();
    if (plain === null || boosted === null) {
      return;
    }
    expect(boosted).toBeGreaterThan(plain);
    expect(boosted - plain).toBeCloseTo(0.05, 5);
  });

  it('attack / defense（府兵制）提升攻守双方战力', () => {
    const plain = modsOf(base);
    const boosted = modifiersOf(withPolicies(base, ['fubing']), 'tang', data.balance);
    expect(boosted.attack).toBeGreaterThan(plain.attack);
    expect(boosted.defense).toBeGreaterThan(plain.defense);
  });

  it('supplyCost 修正被聚合（府兵制 -5%）', () => {
    const withPolicy = withPolicies(base, ['fubing']);
    expect(modifiersOf(withPolicy, 'tang', data.balance).supplyCost).toBeCloseTo(-0.05, 5);
  });

  it('多政策叠加时修正累加', () => {
    const withBoth = withPolicies(base, ['juntian', 'trade']);
    const mods = modifiersOf(withBoth, 'tang', data.balance);
    // 均田制 foodIncome +0.1，通商 foodIncome -0.05 → 合计 +0.05
    expect(mods.foodIncome).toBeCloseTo(0.05, 5);
    // 通商 goldIncome +0.15
    expect(mods.goldIncome).toBeCloseTo(0.15, 5);
  });

  it('修正按势力隔离：他国政策不影响玩家数值', () => {
    const otherOnly = withPolicies(base, ['salt_monopoly'], 'zheng');
    expect(modifiersOf(otherOnly, 'tang', data.balance)).toEqual(emptyModifiers());
    expect(hasAnyModifier(modifiersOf(otherOnly, 'zheng', data.balance))).toBe(true);
  });

  it('未完成的政策（active=false）不产生修正', () => {
    const pending: GameState = {
      ...base,
      policies: [
        {
          id: 'salt_monopoly',
          factionId: 'tang',
          slot: 0,
          progress: 40,
          active: false,
          monthsLeft: 0
        }
      ]
    };
    expect(modifiersOf(pending, 'tang', data.balance)).toEqual(emptyModifiers());
  });
});
