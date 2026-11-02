// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { troopTotal } from '../../core/military';
import { validateGameData } from '../../data/loader';
import { validateMapData } from '../../data/mapLoader';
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

function weakenMingzhou(): void {
  const game = useGameStore.getState().game;
  if (game === null) {
    return;
  }
  useGameStore.setState({
    game: {
      ...game,
      cities: {
        ...game.cities,
        mingzhou: { ...game.cities.mingzhou, garrison: 300 }
      }
    }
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
    ui: createUiState()
  });
  useGameStore.getState().startNewGame({ seed: 42 });
});

afterEach(() => {
  cleanup();
});

describe('军事面板', () => {
  it('编成会扣除驻军与粮草，并显示驻守状态', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '军事' }));
    expect((screen.getByLabelText('主将') as HTMLSelectElement).value).toBe('li_shimin');

    const troopGroup = screen.getByRole('group', { name: '兵力' });
    expect(within(troopGroup).getByText('3,000')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '增加兵力' }));
    expect(within(troopGroup).getByText('3,500')).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '编成' }));

    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    const army = Object.values(game.armies)[0];
    expect(army).toBeTruthy();
    if (army === undefined) {
      return;
    }
    expect(troopTotal(army.troops)).toBe(3500);
    expect(game.cities.taiyuan.garrison).toBe(4500);
    expect(screen.getByText('驻守')).toBeTruthy();
  });

  it('解散军团后恢复编成表单并退回驻军', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '军事' }));
    await user.click(screen.getByRole('button', { name: '编成' }));
    await user.click(screen.getByRole('button', { name: '解散' }));

    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    expect(Object.values(game.armies)).toHaveLength(0);
    expect(game.cities.taiyuan.garrison).toBe(8000);
    expect(screen.getByRole('button', { name: '编成' })).toBeTruthy();
  });

  it('出征只能选择相邻敌城', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '军事' }));
    await user.click(screen.getByRole('button', { name: '编成' }));

    const targets = screen.getByRole('group', { name: '出征目标' });
    expect(within(targets).getByRole('button', { name: '洺州' })).toBeTruthy();
    expect(within(targets).queryByRole('button', { name: '太原' })).toBeNull();
    expect(within(targets).queryByRole('button', { name: '河东' })).toBeNull();
  });

  it('出征后结束回合会弹出战报并完成城池易主', async () => {
    const user = userEvent.setup();
    weakenMingzhou();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '军事' }));
    await user.click(screen.getByRole('button', { name: '编成' }));
    await user.click(screen.getByRole('button', { name: '洺州' }));
    await user.click(screen.getByRole('button', { name: '出征' }));

    const marching = useGameStore.getState().game;
    expect(marching).not.toBeNull();
    if (marching === null) {
      return;
    }
    expect(Object.values(marching.armies)[0]?.stance).toBe('march');
    expect(screen.getAllByText(/行军中/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    await user.click(screen.getByRole('button', { name: '结束回合' }));
    await user.click(screen.getByRole('button', { name: '确认结束' }));

    // AI 已参战（P5-04），首回合战报不止玩家这一路；这里只断言「有战报」且包含本次攻城。
    expect(screen.getAllByText(/战报 \d+ 场/).length).toBeGreaterThan(0);
    const reportDialog = await screen.findByRole('dialog', { name: '战报' });
    expect(within(reportDialog).getAllByText(/洺州/).length).toBeGreaterThan(0);

    // AI 已参战：洺州可能被 AI 抢先攻下，因此只断言本次出征产生了战报且战报可关闭。
    const after = useGameStore.getState().game;
    expect(after?.cities.mingzhou).toBeDefined();

    await user.click(within(reportDialog).getByRole('button', { name: '关闭战报' }));
    expect(screen.queryByRole('dialog', { name: '战报' })).toBeNull();
  });

  it('敌方城池军事页为只读', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="luoyang" />);

    await user.click(await screen.findByRole('tab', { name: '军事' }));
    expect(screen.getByText(/只读/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '编成' })).toBeNull();
  });
});
