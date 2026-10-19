import { describe, expect, it } from 'vitest';
import { BalanceSchema, CitySchema, FactionSchema, OfficerSchema } from '../../data/schemas';

const validCity = {
  id: 'taiyuan',
  name: '太原',
  factionId: 'tang',
  population: 800000,
  morale: 65,
  order: 60,
  agriculture: 55,
  commerce: 45,
  defense: 70,
  culture: 50,
  garrison: 8000,
  training: 65,
  food: 60000,
  gold: 22000,
  governorId: null,
  adjacent: ['hedong', 'mingzhou'],
  terrain: 'mountain',
  siege: 0
};

const validFaction = {
  id: 'tang',
  name: '唐',
  rulerId: 'li_yuan',
  color: '#a33b2e',
  prestige: 55,
  legitimacy: 70
};

const validOfficer = {
  id: 'li_yuan',
  name: '李渊',
  factionId: 'tang',
  cityId: 'taiyuan',
  stats: { lead: 82, might: 60, intel: 78, politics: 88, charm: 90 },
  loyalty: 100,
  affinity: 75,
  traits: ['雄才'],
  troopApt: { cavalry: 'B', infantry: 'A', archer: 'A', navy: 'B' },
  birthYear: 566,
  alive: true
};

const validBalance = {
  seasonCoeff: { spring: 0.6, summer: 0.9, autumn: 1.6, winter: 0.3 },
  income: { foodPerAgrPop: 0.6, goldPerComPop: 0.5, moraleScale: 250, orderScale: 250 },
  combat: {
    casualtySlope: 0.15,
    casualtyExponent: 1.3,
    minCasualty: 0.05,
    maxCasualty: 0.75,
    siegeDefenseDivisor: 80
  },
  loyalty: {
    regressionBase: 50,
    regressionRate: 0.05,
    officeBonusMax: 8,
    salaryPenalty: 5,
    charmDivisor: 25,
    prestigeDivisor: 30,
    idlePenaltyMax: 10
  }
};

describe('CitySchema', () => {
  it('接受合法城池', () => {
    expect(CitySchema.parse(validCity)).toMatchObject({ id: 'taiyuan' });
  });

  it('拒绝非法 terrain 并指出字段', () => {
    const result = CitySchema.safeParse({ ...validCity, terrain: 'ocean' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('terrain');
    }
  });

  it('拒绝越界属性（morale 101）', () => {
    const result = CitySchema.safeParse({ ...validCity, morale: 101 });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('morale');
    }
  });

  it('拒绝自邻接城池', () => {
    const result = CitySchema.safeParse({ ...validCity, adjacent: ['taiyuan'] });
    expect(result.success).toBe(false);
  });
});

describe('FactionSchema', () => {
  it('接受合法势力', () => {
    expect(FactionSchema.parse(validFaction)).toMatchObject({ id: 'tang' });
  });

  it('拒绝非法颜色格式', () => {
    const result = FactionSchema.safeParse({ ...validFaction, color: 'red' });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('color');
    }
  });
});

describe('OfficerSchema', () => {
  it('接受合法武将', () => {
    expect(OfficerSchema.parse(validOfficer)).toMatchObject({ id: 'li_yuan' });
  });

  it('接受在野武将（factionId/cityId 为 null）', () => {
    const wild = { ...validOfficer, id: 'li_jing', factionId: null, cityId: 'hedong' };
    expect(OfficerSchema.parse(wild)).toMatchObject({ id: 'li_jing' });
  });

  it('拒绝越界五维（lead 0）', () => {
    const result = OfficerSchema.safeParse({
      ...validOfficer,
      stats: { ...validOfficer.stats, lead: 0 }
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('lead');
    }
  });

  it('拒绝非法兵种适性', () => {
    const result = OfficerSchema.safeParse({
      ...validOfficer,
      troopApt: { cavalry: 'D', infantry: 'A', archer: 'A', navy: 'B' }
    });
    expect(result.success).toBe(false);
  });
});

describe('BalanceSchema', () => {
  it('接受合法平衡系数', () => {
    expect(BalanceSchema.parse(validBalance)).toMatchObject({
      seasonCoeff: { autumn: 1.6 }
    });
  });

  it('拒绝超出范围的季节系数', () => {
    const result = BalanceSchema.safeParse({
      ...validBalance,
      seasonCoeff: { ...validBalance.seasonCoeff, winter: 5 }
    });
    expect(result.success).toBe(false);
  });
});
