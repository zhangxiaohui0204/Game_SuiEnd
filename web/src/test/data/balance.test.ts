import { describe, expect, it } from 'vitest';
import { BalanceSchema } from '../../data/schemas';
import balanceJson from '../../../public/data/balance.json';

describe('balance 人事系数', () => {
  it('通过 schema 校验并包含 P2-01 字段', () => {
    const balance = BalanceSchema.parse(balanceJson);

    expect(balance.loyalty.affinityRange).toBe(4);
    expect(balance.loyalty.leaveThreshold).toBe(30);
    expect(balance.loyalty.betrayThreshold).toBe(15);
    expect(balance.loyalty.idleMonthsMax).toBe(12);
    expect(balance.personnel.recruit.baseChance).toBe(0.2);
    expect(balance.personnel.recruit.maxGold).toBe(1000);
    expect(balance.personnel.reward.goldCost).toBe(200);
    expect(balance.personnel.persuade.successMax).toBe(0.9);
    expect(balance.personnel.releasePrestige).toBe(3);
    expect(balance.personnel.executePrestige).toBe(-5);
  });
});
