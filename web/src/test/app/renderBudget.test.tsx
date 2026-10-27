// @vitest-environment jsdom
/**
 * 渲染计数测试（P4-07）：用 vi.mock 把真实组件包一层计数器（保持真实实现），
 * 锁定地图分层 / memo 与军务面板的 selector 记忆化，防止回归成"状态一变全部重渲染"。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import GameMap from '../../app/map/GameMap';
import MilitaryOverview from '../../app/military/MilitaryOverview';
import { createUiState, useGameStore, type GameStore } from '../../app/store/gameStore';
import type { Availability } from '../../core/commands';
import { initGame } from '../../core/state';
import type { Army, Command } from '../../core/types';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';
import mapJson from '../../../public/data/map.json';

const counters = vi.hoisted(() => ({ staticLayers: 0, nodes: 0 }));

// 计数器包装层：保留 memo 语义（外层仍 memo），只统计真实渲染次数。
vi.mock('../../app/map/MapStaticLayers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/map/MapStaticLayers')>();
  const { memo: reactMemo } = await import('react');
  const Counting = reactMemo(function CountingStaticLayers(
    props: Parameters<typeof actual.MapStaticLayersView>[0]
  ) {
    counters.staticLayers += 1;
    return actual.MapStaticLayersView(props);
  });
  return { ...actual, default: Counting };
});

vi.mock('../../app/map/MapNode', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../app/map/MapNode')>();
  const { memo: reactMemo } = await import('react');
  const Counting = reactMemo(function CountingMapNode(
    props: Parameters<typeof actual.MapNodeView>[0]
  ) {
    counters.nodes += 1;
    return actual.MapNodeView(props);
  });
  return { ...actual, MapNode: Counting };
});

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const map = validateMapData(mapJson, data.cities);
const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;
const game = initGame(data, scenario, 42);

beforeEach(() => {
  counters.staticLayers = 0;
  counters.nodes = 0;
});

afterEach(() => {
  cleanup();
});

describe('地图渲染预算', () => {
  it('与地图无关的状态变更不重渲染静态层与城池节点', () => {
    const onSelectCity = vi.fn();
    const { rerender } = render(
      <GameMap game={game} map={map} selectedCityId={null} onSelectCity={onSelectCity} />
    );
    expect(counters.staticLayers).toBe(1);
    expect(counters.nodes).toBe(Object.keys(game.cities).length);

    const before = { ...counters };
    const mutated = {
      ...game,
      flags: { ...game.flags, 'perf.test.noise': 1 },
      log: [...game.log]
    };
    rerender(
      <GameMap game={mutated} map={map} selectedCityId={null} onSelectCity={onSelectCity} />
    );

    expect(counters.staticLayers - before.staticLayers).toBe(0);
    expect(counters.nodes - before.nodes).toBe(0);
  });

  it('选中城池变化只重渲染节点层，静态层仍为 0 次', () => {
    const onSelectCity = vi.fn();
    const { rerender } = render(
      <GameMap game={game} map={map} selectedCityId={null} onSelectCity={onSelectCity} />
    );
    const before = { ...counters };

    rerender(
      <GameMap game={game} map={map} selectedCityId="taiyuan" onSelectCity={onSelectCity} />
    );

    expect(counters.staticLayers - before.staticLayers).toBe(0);
    expect(counters.nodes - before.nodes).toBeGreaterThan(0);
  });
});

describe('军务面板 march 可用性预算', () => {
  let originalCan: GameStore['can'];

  beforeEach(() => {
    originalCan = useGameStore.getState().can;
    useGameStore.setState({
      status: 'ready',
      error: null,
      data,
      map,
      game: null,
      ui: createUiState()
    });
  });

  afterEach(() => {
    useGameStore.setState({ can: originalCan });
  });

  it('can(army.march) 只按驻守军团扫描，而不是军团数 × 城数', () => {
    const base = initGame(data, scenario, 42);
    const leaderId = base.factions['tang'].rulerId;
    const troops = { infantry: 2000, cavalry: 0, archer: 0, navy: 0 };
    const defendArmy: Army = {
      id: 'army_defend',
      factionId: 'tang',
      leaderId,
      deputyIds: [],
      troops,
      food: 3000,
      morale: 80,
      training: 60,
      fromCityId: 'taiyuan',
      toCityId: null,
      daysLeft: 0,
      stance: 'defend'
    };
    const marchArmy: Army = {
      id: 'army_march',
      factionId: 'tang',
      leaderId,
      deputyIds: [],
      troops,
      food: 3000,
      morale: 80,
      training: 60,
      fromCityId: 'hedong',
      toCityId: 'taiyuan',
      daysLeft: 2,
      stance: 'march',
      route: ['hedong', 'taiyuan']
    };
    const gameState = {
      ...base,
      armies: { army_defend: defendArmy, army_march: marchArmy }
    };

    // 固定返回不可达：让 .some() 无法短路，扫描次数等于被扫城池数（可确定断言）。
    const marchScans: Command[] = [];
    const canProbe = (command: Command): Availability => {
      if (command.type === 'army.march') {
        marchScans.push(command);
      }
      return { ok: false, code: 'E_INTERNAL', message: 'blocked' };
    };
    useGameStore.setState({ game: gameState, can: canProbe });

    render(<MilitaryOverview onStartMarch={() => undefined} />);

    const cityCount = Object.keys(gameState.cities).length;
    const armyCount = Object.keys(gameState.armies).length;
    expect(armyCount).toBe(2);
    // 1 支驻守军团 × 城数；行军团不参与扫描。
    expect(marchScans.length).toBe(cityCount);
    expect(marchScans.length).toBeLessThan(armyCount * cityCount);
    expect(marchScans.every((command) => command.type === 'army.march')).toBe(true);
    expect(
      marchScans.every(
        (command) => command.type === 'army.march' && command.armyId === 'army_defend'
      )
    ).toBe(true);
  });
});
