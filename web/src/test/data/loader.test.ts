import { describe, expect, it } from 'vitest';
import { parseJsonFile, validateGameData } from '../../data/loader';
import type { GameFiles } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';

const faction = {
  id: 'tang',
  name: '唐',
  rulerId: 'li_yuan',
  color: '#a33b2e',
  prestige: 55,
  legitimacy: 70
};

const city = {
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
  adjacent: [],
  terrain: 'mountain',
  siege: 0
};

const officer = {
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

// 直接使用真实 balance.json，避免测试夹具与配置漂移。
const balance = balanceJson;

function validFiles(): GameFiles {
  return {
    cities: [{ ...city }],
    factions: [{ ...faction }],
    officers: [{ ...officer }],
    balance
  };
}

describe('parseJsonFile', () => {
  it('解析合法 JSON 文本', () => {
    expect(parseJsonFile('cities.json', '[1]')).toEqual([1]);
  });

  it('JSON 语法错误时报出文件名', () => {
    expect(() => parseJsonFile('cities.json', '{oops')).toThrow(/cities\.json/);
  });
});

describe('validateGameData 交叉校验', () => {
  it('合法数据通过并返回冻结结果', () => {
    const data = validateGameData(validFiles());
    expect(data.cities).toHaveLength(1);
    expect(data.factions[0]?.rulerId).toBe('li_yuan');
    expect(Object.isFrozen(data.cities)).toBe(true);
    expect(Object.isFrozen(data.cities[0])).toBe(true);
  });

  it('城池引用不存在的势力：报 cities.json 与字段', () => {
    const files = validFiles();
    (files.cities[0] as Record<string, unknown>).factionId = 'ghost';
    expect(() => validateGameData(files)).toThrow(
      /cities\.json.*factionId|factionId.*cities\.json/s
    );
  });

  it('武将引用不存在的城池：报 officers.json 与字段', () => {
    const files = validFiles();
    (files.officers[0] as Record<string, unknown>).cityId = 'ghost_city';
    expect(() => validateGameData(files)).toThrow(/officers\.json.*cityId|cityId.*officers\.json/s);
  });

  it('城池相邻引用不存在城池：报 cities.json', () => {
    const files = validFiles();
    (files.cities[0] as Record<string, unknown>).adjacent = ['ghost_city'];
    expect(() => validateGameData(files)).toThrow(/cities\.json/);
  });

  it('城池邻接不连通：报未连通城池', () => {
    const files = validFiles();
    files.cities.push({
      ...city,
      id: 'luoyang',
      name: '洛阳',
      adjacent: []
    });
    expect(() => validateGameData(files)).toThrow(/不连通.*luoyang|luoyang.*不连通/);
  });

  it('城池相邻关系不对称：报 adjacent', () => {
    const files = validFiles();
    (files.cities[0] as Record<string, unknown>).adjacent = ['luoyang'];
    files.cities.push({
      ...city,
      id: 'luoyang',
      name: '洛阳',
      adjacent: []
    });
    expect(() => validateGameData(files)).toThrow(/不对称/);
  });

  it('势力 rulerId 不是本势力武将：报 factions.json', () => {
    const files = validFiles();
    (files.officers[0] as Record<string, unknown>).factionId = null;
    expect(() => validateGameData(files)).toThrow(/factions\.json/);
  });

  it('ID 重复：报对应文件', () => {
    const files = validFiles();
    files.cities.push({ ...city, name: '太原二号' });
    expect(() => validateGameData(files)).toThrow(/cities\.json/);
  });

  it('schema 违例：报文件名与字段路径', () => {
    const files = validFiles();
    (files.cities[0] as Record<string, unknown>).morale = 999;
    expect(() => validateGameData(files)).toThrow(/cities\.json/);
    try {
      validateGameData(files);
    } catch (error) {
      expect((error as Error).message).toContain('morale');
    }
  });
});
