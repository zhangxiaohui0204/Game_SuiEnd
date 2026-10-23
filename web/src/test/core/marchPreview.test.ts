import { describe, expect, it } from 'vitest';
import { execute, type CommandContext } from '../../core/commands';
import { troopFoodCost } from '../../core/economy';
import { marchPreview, marchTargetOptions, troopTotal } from '../../core/military';
import { initGame } from '../../core/state';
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

function ctx(actorFactionId = 'tang'): CommandContext {
  return { actorFactionId, balance: data.balance };
}

/** 太原编成 3000 人、携粮 3000，作为目标枚举与路线预览的基准军团。 */
function createTaiyuanArmy(state: typeof base) {
  const result = execute(
    state,
    {
      type: 'army.create',
      cityId: 'taiyuan',
      leaderId: 'li_shimin',
      troops: { infantry: 1800, cavalry: 600, archer: 600, navy: 0 },
      food: 3000
    },
    ctx()
  );
  if (!result.ok) {
    throw new Error(result.message);
  }
  const army = Object.values(result.state.armies)[0];
  if (army === undefined) {
    throw new Error('编成后没有军团');
  }
  return { state: result.state, army };
}

describe('marchTargetOptions', () => {
  it('可达目标带路线与 ETA，不可达目标带阻塞原因', () => {
    const { state, army } = createTaiyuanArmy(base);
    const options = marchTargetOptions(state, 'tang', army.id);
    const byId = new Map(options.map((option) => [option.cityId, option]));

    // 河东是友城，1 跳；洛阳是敌城，经河东 2 跳。
    expect(byId.get('hedong')?.reachable).toBe(true);
    expect(byId.get('hedong')?.etaMonths).toBe(1);
    expect(byId.get('luoyang')?.reachable).toBe(true);
    expect(byId.get('luoyang')?.route).toEqual(['taiyuan', 'hedong', 'luoyang']);
    expect(byId.get('luoyang')?.friendly).toBe(false);

    // 汴州被敌城洛阳隔断，没有可通行的友军路线。
    expect(byId.get('bianzhou')?.reachable).toBe(false);
    expect(byId.get('bianzhou')?.route).toEqual([]);
    expect(byId.get('bianzhou')?.reason).toContain('友军路线');

    // 出发城自身不能作为目标。
    expect(byId.get('taiyuan')?.reachable).toBe(false);
  });

  it('军团不存在时返回空列表', () => {
    expect(marchTargetOptions(base, 'tang', 'army-missing')).toEqual([]);
  });
});

describe('marchPreview', () => {
  it('敌城预览给出路线、月耗粮草、守军与战力区间', () => {
    const { state, army } = createTaiyuanArmy(base);
    const result = marchPreview(state, 'tang', army.id, 'luoyang', data.balance);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const preview = result.preview;
    const monthly = troopFoodCost(troopTotal(army.troops));
    expect(preview.etaMonths).toBe(2);
    expect(preview.route).toEqual(['taiyuan', 'hedong', 'luoyang']);
    expect(preview.foodCost).toBe(monthly * 2);
    expect(preview.foodMonths).toBe(Math.floor(army.food / monthly));
    expect(preview.friendly).toBe(false);
    expect(preview.defenderGarrison).toBe(state.cities.luoyang.garrison);
    expect(preview.battle).not.toBeNull();
    expect(preview.battle?.attackerMin).toBeLessThanOrEqual(preview.battle?.attackerMax ?? 0);
  });

  it('友城预览标记驻防且不估算战斗', () => {
    const { state, army } = createTaiyuanArmy(base);
    const result = marchPreview(state, 'tang', army.id, 'hedong', data.balance);

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.preview.friendly).toBe(true);
    expect(result.preview.etaMonths).toBe(1);
    expect(result.preview.battle).toBeNull();
  });

  it('不可达目标返回阻塞原因', () => {
    const { state, army } = createTaiyuanArmy(base);
    const result = marchPreview(state, 'tang', army.id, 'bianzhou', data.balance);

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.message).toContain('友军路线');
  });
});
