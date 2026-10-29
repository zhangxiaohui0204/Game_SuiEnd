// @vitest-environment jsdom
/** P5-03/F3 敌军来袭预警：HUD 文案 + 地图目标城告警环，撤回后消失。 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
import type { Army } from '../../core/types';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import mapJson from '../../../public/data/map.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const map = validateMapData(mapJson, data.cities);

/** 敌军（夏）自洺州向太原行军。 */
function enemyArmy(patch: Partial<Army> = {}): Army {
  return {
    id: 'army-xia',
    factionId: 'xia',
    leaderId: 'dou_jiande',
    deputyIds: [],
    troops: { infantry: 4000, cavalry: 2000, archer: 1000, navy: 0 },
    food: 5000,
    morale: 90,
    training: 60,
    fromCityId: 'mingzhou',
    toCityId: 'taiyuan',
    daysLeft: 1,
    stance: 'march',
    route: ['mingzhou', 'taiyuan'],
    ...patch
  };
}

function setArmies(...armies: Army[]): void {
  const game = useGameStore.getState().game;
  if (game === null) {
    throw new Error('开局失败');
  }
  act(() => {
    useGameStore.setState({
      game: { ...game, armies: Object.fromEntries(armies.map((army) => [army.id, army])) }
    });
  });
}

beforeEach(() => {
  window.location.hash = '#/game';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState(),
    activeSlot: null
  });
  useGameStore.getState().startNewGame({ seed: 42 });
});

afterEach(() => {
  cleanup();
});

describe('P5-03/F3 敌军来袭预警', () => {
  it('敌军行军后 HUD 出现预警且目标城带告警环，撤回后消失', () => {
    setArmies(enemyArmy());
    render(<GameShell />);

    const alert = screen.getByRole('button', { name: '敌军来袭：夏 → 太原' });
    expect(alert.textContent).toContain('1 月后抵达');
    expect(alert.textContent).toContain('兵力 7,000');
    // 地图节点复用了选中环的样式，并额外标注敌军来袭。
    expect(screen.getByRole('button', { name: '太原，唐，敌军来袭' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: '洛阳，郑，敌军来袭' })).toBeNull();

    setArmies();

    expect(screen.queryByRole('button', { name: /敌军来袭：夏/ })).toBeNull();
    expect(screen.getByRole('button', { name: '太原，唐' })).toBeTruthy();
  });

  it('多条来袭只展示最近一条并给出计数', () => {
    setArmies(
      enemyArmy({ id: 'near', daysLeft: 1 }),
      enemyArmy({
        id: 'far',
        fromCityId: 'ye',
        daysLeft: 2,
        route: ['ye', 'shangdang', 'taiyuan']
      })
    );
    render(<GameShell />);

    const alert = screen.getByRole('button', { name: '敌军来袭：夏 → 太原' });
    expect(alert.textContent).toContain('1 月后抵达');
    expect(alert.textContent).toContain('另 1 路');
    expect(alert.getAttribute('title')).toContain('2 月后抵达');
  });

  it('己方行军与围城中的敌军都不触发预警', () => {
    setArmies(
      enemyArmy({ id: 'siege', stance: 'siege' }),
      enemyArmy({ id: 'own', factionId: 'tang', leaderId: 'li_shimin' })
    );
    render(<GameShell />);

    expect(screen.queryByRole('button', { name: /敌军来袭/ })).toBeNull();
  });
});
