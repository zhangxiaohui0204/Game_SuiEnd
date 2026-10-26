import { describe, expect, it } from 'vitest';
import { BalanceSchema, type Balance } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';
import factionsJson from '../../../public/data/factions.json';

const validBalance = structuredClone(balanceJson) as Balance;

function parseBalance(mutator: (balance: Balance) => void) {
  const copy = structuredClone(balanceJson) as Balance;
  mutator(copy);
  return BalanceSchema.safeParse(copy);
}

describe('P4-01 事件工具：schema 与 lint', () => {
  it('真实 balance.json 的 15 个事件全部通过严格校验', () => {
    const result = BalanceSchema.safeParse(validBalance);
    expect(result.success).toBe(true);
    expect(validBalance.events).toHaveLength(16);
    expect(validBalance.events.filter((event) => event.category === 'historical')).toHaveLength(10);
    expect(validBalance.events.filter((event) => event.category === 'random')).toHaveLength(5);
    expect(validBalance.events.filter((event) => event.category === 'fallback')).toHaveLength(1);
    expect(new Set(validBalance.events.map((event) => event.id)).size).toBe(16);
  });

  it('拒绝未知条件字段（防止条件 DSL 漂移）', () => {
    const result = parseBalance((balance) => {
      (balance.events[0]!.conditions as Record<string, unknown>).unknownCondition = true;
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('unknownCondition');
    }
  });

  it('拒绝未知效果字段', () => {
    const result = parseBalance((balance) => {
      balance.events[0]!.options[0]!.effects.gold = 1;
      (balance.events[0]!.options[0]!.effects as Record<string, unknown>).unknownEffect = 1;
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('unknownEffect');
    }
  });

  it('拒绝重复事件 ID', () => {
    const result = parseBalance((balance) => {
      balance.events.push(structuredClone(balance.events[0]!));
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('事件 ID 重复');
    }
  });

  it('拒绝事件内重复选项 ID', () => {
    const result = parseBalance((balance) => {
      balance.events[0]!.options[1]!.id = balance.events[0]!.options[0]!.id;
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('事件选项 ID 重复');
    }
  });

  it('拒绝 schedule 指向不存在事件', () => {
    const result = parseBalance((balance) => {
      balance.events[0]!.options[0]!.effects.schedule = {
        eventId: 'missing_event',
        months: 1
      };
    });
    expect(result.success).toBe(false);
    if (!result.success) {
      expect(JSON.stringify(result.error.issues)).toContain('schedule 指向不存在的事件');
    }
  });

  it('拒绝 fallbackEventId 缺失或指向自身', () => {
    const missing = parseBalance((balance) => {
      balance.events[0]!.fallbackEventId = 'missing_event';
    });
    expect(missing.success).toBe(false);
    if (!missing.success) {
      expect(JSON.stringify(missing.error.issues)).toContain('fallbackEventId 指向不存在的事件');
    }

    const self = parseBalance((balance) => {
      balance.events[0]!.fallbackEventId = balance.events[0]!.id;
    });
    expect(self.success).toBe(false);
    if (!self.success) {
      expect(JSON.stringify(self.error.issues)).toContain('fallbackEventId 不能指向自身');
    }
  });

  it('拒绝 minCities > maxCities 与超过 4 个选项', () => {
    const range = parseBalance((balance) => {
      balance.events[0]!.conditions.minCities = 5;
      balance.events[0]!.conditions.maxCities = 2;
    });
    expect(range.success).toBe(false);
    if (!range.success) {
      expect(JSON.stringify(range.error.issues)).toContain('minCities 不能大于 maxCities');
    }

    const tooMany = parseBalance((balance) => {
      const option = balance.events[0]!.options[0]!;
      balance.events[0]!.options = [
        ...balance.events[0]!.options,
        { ...option, id: 'extra_1' },
        { ...option, id: 'extra_2' },
        { ...option, id: 'extra_3' }
      ];
    });
    expect(tooMany.success).toBe(false);
  });

  it('真实事件的关系目标势力都存在', () => {
    const factionIds = new Set(factionsJson.map((faction) => faction.id));
    for (const event of validBalance.events) {
      const target = event.conditions.relationBelow?.targetFactionId;
      if (target !== undefined) {
        expect(factionIds.has(target)).toBe(true);
      }
      for (const option of event.options) {
        const relationTarget = option.effects.relation?.targetFactionId;
        if (relationTarget !== undefined) {
          expect(factionIds.has(relationTarget)).toBe(true);
        }
      }
    }
  });
});
