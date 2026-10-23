import { describe, expect, it } from 'vitest';
import { BalanceSchema, CitySchema, FactionSchema, OfficerSchema } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';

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

// 直接使用真实 balance.json，避免测试夹具与配置漂移（新增字段时不必两处维护）。
const validBalance = balanceJson;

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

  it('官职缺失俸禄字段时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      office?: { governor?: { salary?: number } };
    };
    if (broken.office?.governor !== undefined) {
      delete broken.office.governor.salary;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('后勤缺失补给保留月数时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      logistics?: { supplyReserveMonths?: number };
    };
    if (broken.logistics !== undefined) {
      delete broken.logistics.supplyReserveMonths;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('战斗配置缺失阵法表时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      combat?: { formations?: unknown };
    };
    if (broken.combat !== undefined) {
      delete broken.combat.formations;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('外交配置缺失送礼金额时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      diplomacy?: { giftGold?: number };
    };
    if (broken.diplomacy !== undefined) {
      delete broken.diplomacy.giftGold;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('政策配置缺失槽位数时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      policy?: { slots?: number };
    };
    if (broken.policy !== undefined) {
      delete broken.policy.slots;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('事件配置缺失时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      events?: unknown;
    };
    delete broken.events;
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('AI 配置缺失预算时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      ai?: { budget?: unknown };
    };
    if (broken.ai !== undefined) {
      delete broken.ai.budget;
    }
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('历史锚点配置缺失时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      history?: unknown;
    };
    delete broken.history;
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('情报配置缺失时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      intel?: unknown;
    };
    delete broken.intel;
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });

  it('继承配置缺失时校验失败', () => {
    const broken = structuredClone(validBalance) as unknown as {
      succession?: unknown;
    };
    delete broken.succession;
    expect(BalanceSchema.safeParse(broken).success).toBe(false);
  });
});
