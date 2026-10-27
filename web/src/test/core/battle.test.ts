import { describe, expect, it } from 'vitest';
import { attackerPower, defenderPower, resolveBattle, type BattleContext } from '../../core/battle';
import { initGame } from '../../core/state';
import type { Army } from '../../core/types';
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

function makeArmy(patch: Partial<Army> = {}): Army {
  return {
    id: 'army-battle-test',
    factionId: 'tang',
    leaderId: 'li_shimin',
    deputyIds: [],
    troops: { infantry: 3000, cavalry: 1000, archer: 1000, navy: 0 },
    food: 3000,
    morale: 80,
    training: 60,
    fromCityId: 'taiyuan',
    toCityId: 'mingzhou',
    daysLeft: 1,
    stance: 'march',
    route: ['taiyuan', 'mingzhou'],
    formation: 'fish_scale',
    tactics: [],
    duel: false,
    siegeOnFailure: false,
    ...patch
  };
}

function makeContext(patch: Partial<BattleContext> = {}): BattleContext {
  const city = base.cities['mingzhou']!;
  return {
    balance: data.balance,
    rng: { seed: 42, counter: 0, forks: {} },
    date: base.date,
    army: makeArmy(),
    city,
    attackerLeader: base.officers['li_shimin']!,
    defenderLeader: base.officers['liu_heita']!,
    defenderOfficers: [base.officers['liu_heita']!],
    attackerFactionName: '唐',
    defenderFactionName: '夏',
    ...patch
  };
}

describe('battle 战力', () => {
  it('鱼鳞+突击的攻方战力高于方圆无战法', () => {
    const plain = makeContext({ army: makeArmy({ formation: 'square', tactics: [] }) });
    const boosted = makeContext({
      army: makeArmy({ formation: 'fish_scale', tactics: ['charge'] })
    });
    const plainPower = attackerPower(plain.army, plain.attackerLeader, data.balance, 0.5);
    const boostedPower = attackerPower(boosted.army, boosted.attackerLeader, data.balance, 0.5);

    expect(boostedPower).toBeGreaterThan(plainPower);
  });

  it('围城等级降低守方战力', () => {
    const city = base.cities['mingzhou']!;
    const defender = base.officers['liu_heita']!;
    const noSiege = defenderPower({ ...city, siege: 0 }, defender, data.balance);
    const besieged = defenderPower({ ...city, siege: 3 }, defender, data.balance);

    expect(besieged).toBeLessThan(noSiege);
  });
});

describe('battle 势力战斗修正', () => {
  it('势力 attack/defense 修正会改变攻守战力', () => {
    const noModifiers = {
      ...data.balance,
      combat: { ...data.balance.combat, factionModifiers: {} }
    };
    const boosted = {
      ...data.balance,
      combat: {
        ...data.balance.combat,
        factionModifiers: {
          tang: { attack: 1.5, defense: 1.0 },
          xia: { attack: 1.0, defense: 1.5 }
        }
      }
    };
    const army = makeArmy();
    const leader = base.officers['li_shimin']!;
    const mingzhou = base.cities['mingzhou']!;

    expect(attackerPower(army, leader, boosted, 0.5)).toBeGreaterThan(
      attackerPower(army, leader, noModifiers, 0.5)
    );
    expect(defenderPower(mingzhou, null, boosted, 80)).toBeGreaterThan(
      defenderPower(mingzhou, null, noModifiers, 80)
    );
  });
});

describe('battle 质量与兵种克制', () => {
  it('同等兵力下猛士战力高于新卒', () => {
    const rookie = makeArmy({
      quality: { rookie: 5000, veteran: 0, elite: 0 }
    });
    const elite = makeArmy({
      quality: { rookie: 0, veteran: 0, elite: 5000 }
    });
    const rookiePower = attackerPower(rookie, base.officers['li_shimin']!, data.balance, 0.5);
    const elitePower = attackerPower(elite, base.officers['li_shimin']!, data.balance, 0.5);
    expect(elitePower).toBeGreaterThan(rookiePower);
  });

  it('骑兵对弓兵的克制高于步兵对弓兵', () => {
    const cavalry = makeArmy({
      troops: { infantry: 0, cavalry: 5000, archer: 0, navy: 0 }
    });
    const infantry = makeArmy({
      troops: { infantry: 5000, cavalry: 0, archer: 0, navy: 0 }
    });
    const enemyMix = { infantry: 0, cavalry: 0, archer: 5000, navy: 0 };
    const cavalryPower = attackerPower(
      cavalry,
      base.officers['li_shimin']!,
      data.balance,
      0.5,
      cavalry.morale,
      enemyMix,
      'plain'
    );
    const infantryPower = attackerPower(
      infantry,
      base.officers['li_shimin']!,
      data.balance,
      0.5,
      infantry.morale,
      enemyMix,
      'plain'
    );
    expect(cavalryPower).toBeGreaterThan(infantryPower);
  });

  it('三阶段战报记录阶段、质量与城破概率', () => {
    const outcome = resolveBattle(makeContext());
    const report = outcome.report;
    expect(report.stages?.length).toBeGreaterThan(0);
    expect(report.attackerQuality?.veteran).toBe(5000);
    expect(report.captureChance).toBeGreaterThanOrEqual(0.6);
    expect(report.outcome).toBeDefined();
  });
});

describe('battle 单挑与俘获', () => {
  it('高武力主将单挑必胜并写入战报', () => {
    const strong = base.officers['li_shimin']!;
    const weak = base.officers['liu_heita']!;
    const context = makeContext({
      army: makeArmy({ duel: true }),
      attackerLeader: { ...strong, stats: { ...strong.stats, might: 100 } },
      defenderLeader: { ...weak, stats: { ...weak.stats, might: 60 } },
      defenderOfficers: []
    });

    const outcome = resolveBattle(context);

    expect(outcome.report.duel).not.toBeNull();
    expect(outcome.report.duel?.winner).toBe('attacker');
    expect(outcome.report.lines.some((line) => line.includes('单挑'))).toBe(true);
  });

  it('俘获判定只产出不重复的武将 id', () => {
    const context = makeContext({
      balance: {
        ...data.balance,
        combat: { ...data.balance.combat, captureBase: 1, captureMax: 1 }
      },
      city: { ...base.cities['mingzhou']!, garrison: 100 },
      defenderOfficers: [base.officers['liu_heita']!]
    });
    const outcome = resolveBattle(context);

    expect(outcome.report.winner).toBe('attacker');
    expect(outcome.report.capturedOfficerIds).toEqual(['liu_heita']);
  });
});

describe('battle 固定种子稳定性', () => {
  it('100 场固定种子战斗满足不变式且同 seed 可复现', () => {
    const formations = ['fish_scale', 'square', 'wedge', 'crane'];
    const tactics = [[], ['charge'], ['arrow_rain']];

    for (let seed = 1; seed <= 100; seed += 1) {
      const context = makeContext({
        rng: { seed, counter: 0, forks: {} },
        army: makeArmy({
          formation: formations[seed % formations.length] ?? 'fish_scale',
          tactics: tactics[seed % tactics.length] ?? [],
          duel: seed % 2 === 0,
          siegeOnFailure: seed % 3 === 0
        }),
        city: { ...base.cities['mingzhou']!, siege: seed % 6 }
      });

      const first = resolveBattle(context);
      const second = resolveBattle(context);
      expect(JSON.stringify(first)).toBe(JSON.stringify(second));

      const report = first.report;
      expect(report.attackerLosses).toBeGreaterThanOrEqual(0);
      expect(report.attackerLosses).toBeLessThanOrEqual(report.attackerTroops);
      expect(report.defenderLosses).toBeGreaterThanOrEqual(0);
      expect(report.defenderLosses).toBeLessThanOrEqual(report.defenderTroops);
      expect(report.attackerSurvivors).toBe(report.attackerTroops - report.attackerLosses);
      expect(report.defenderSurvivors).toBe(
        report.cityCaptured ? 0 : report.defenderTroops - report.defenderLosses
      );
      expect(report.cityCaptured).toBe(report.winner === 'attacker');
      if (!report.cityCaptured) {
        expect(report.winner).toBe('defender');
      }
      expect(report.captureChance).toBeGreaterThanOrEqual(0);
      expect(report.captureChance).toBeLessThanOrEqual(1);
      expect(report.stages?.length ?? 0).toBeLessThanOrEqual(4);
      expect(report.attackerQuality).toBeDefined();
      expect(report.defenderQuality).toBeDefined();
      expect(new Set(report.capturedOfficerIds).size).toBe(report.capturedOfficerIds.length);
      expect(report.siegeLevel).toBeGreaterThanOrEqual(0);
    }
  });
});
