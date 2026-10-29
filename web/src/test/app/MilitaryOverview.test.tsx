// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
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

async function openMilitary(user: ReturnType<typeof userEvent.setup>) {
  render(<GameShell />);
  await user.click(screen.getByRole('button', { name: '军务' }));
  await screen.findByRole('heading', { name: '军团与编成' });
}

async function openBuilder(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: '编成军团' }));
  return screen.findByRole('dialog', { name: '编成军团' });
}

/** 太原编成 3000 人并向洛阳出征（2 跳），返回军团 id。 */
function createAndMarch(): string {
  const created = useGameStore.getState().dispatch({
    type: 'army.create',
    cityId: 'taiyuan',
    leaderId: 'li_shimin',
    troops: { infantry: 1800, cavalry: 600, archer: 600, navy: 0 },
    food: 3000
  });
  if (!created.ok) {
    throw new Error(created.message);
  }
  const armyId = Object.keys(created.state.armies)[0];
  if (armyId === undefined) {
    throw new Error('编成后没有军团');
  }
  const marched = useGameStore
    .getState()
    .dispatch({ type: 'army.march', armyId, targetCityId: 'luoyang' });
  if (!marched.ok) {
    throw new Error(marched.message);
  }
  return armyId;
}

describe('军务面板与编成', () => {
  it('军务入口展示空军团列表并可打开编成弹窗', async () => {
    const user = userEvent.setup();
    await openMilitary(user);

    expect(screen.getByText('尚无军团')).toBeTruthy();
    const dialog = await openBuilder(user);
    expect(within(dialog).getByLabelText('编成城池')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '主将槽' })).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: '副将槽 1' })).toBeTruthy();
    expect(within(dialog).getByLabelText('总兵力')).toBeTruthy();
    expect(within(dialog).getByLabelText('携带粮草')).toBeTruthy();
  });

  it('点选武将再点主将槽并确认编成', async () => {
    const user = userEvent.setup();
    await openMilitary(user);
    const dialog = await openBuilder(user);

    await user.selectOptions(within(dialog).getByLabelText('编成城池'), 'taiyuan');
    await user.click(within(dialog).getByRole('button', { name: /李世民/ }));
    await user.click(within(dialog).getByRole('button', { name: '主将槽' }));
    expect(within(dialog).getByText(/李世民 · 统率/)).toBeTruthy();

    fireEvent.change(within(dialog).getByLabelText('总兵力'), { target: { value: '3000' } });
    fireEvent.change(within(dialog).getByLabelText('携带粮草'), { target: { value: '3000' } });
    await user.click(within(dialog).getByRole('button', { name: '确认编成' }));

    await waitFor(() => expect(screen.queryByRole('dialog', { name: '编成军团' })).toBeNull());
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    const army = Object.values(game.armies).find((item) => item.factionId === 'tang');
    expect(army).toBeTruthy();
    expect(army?.leaderId).toBe('li_shimin');
    expect(army?.fromCityId).toBe('taiyuan');
    expect(screen.getByRole('list', { name: '军团列表' })).toBeTruthy();
  });

  it('副将槽最多两个，主将不能兼任副将', async () => {
    const user = userEvent.setup();
    await openMilitary(user);
    const dialog = await openBuilder(user);

    await user.selectOptions(within(dialog).getByLabelText('编成城池'), 'taiyuan');
    await user.click(within(dialog).getByRole('button', { name: /李世民/ }));
    await user.click(within(dialog).getByRole('button', { name: '主将槽' }));
    await user.click(within(dialog).getByRole('button', { name: '副将槽 1' }));
    expect(within(dialog).getByText('主将不能同时担任副将')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: /李渊/ }));
    await user.click(within(dialog).getByRole('button', { name: '副将槽 1' }));
    await user.click(within(dialog).getByRole('button', { name: '清空主将' }));

    expect(within(dialog).getByRole('button', { name: '副将槽 2' })).toBeTruthy();
  });

  it('总兵力超过主将统率上限时禁用确认并给出原因', async () => {
    const user = userEvent.setup();
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    if (game === null) {
      return;
    }
    useGameStore.setState({
      game: {
        ...game,
        cities: {
          ...game.cities,
          taiyuan: { ...game.cities['taiyuan'], garrison: 12000 }
        }
      }
    });

    await openMilitary(user);
    const dialog = await openBuilder(user);
    await user.selectOptions(within(dialog).getByLabelText('编成城池'), 'taiyuan');
    await user.click(within(dialog).getByRole('button', { name: /李世民/ }));
    await user.click(within(dialog).getByRole('button', { name: '主将槽' }));

    fireEvent.change(within(dialog).getByLabelText('总兵力'), { target: { value: '10000' } });
    const confirm = within(dialog).getByRole('button', { name: '确认编成' });
    expect(confirm).toHaveProperty('disabled', true);
    expect(within(dialog).getAllByText(/统率上限/).length).toBeGreaterThan(0);
  });
});

describe('P5-03/F2 行军召回', () => {
  it('行军中军团可召回，回到出发城并清空目标', async () => {
    const user = userEvent.setup();
    const armyId = createAndMarch();
    await openMilitary(user);

    expect(screen.getByText('行军中')).toBeTruthy();
    expect(screen.getByText(/剩余 2 月/)).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '召回' }));

    expect(screen.getByText('召回成功')).toBeTruthy();
    const army = useGameStore.getState().game?.armies[armyId];
    expect(army?.stance).toBe('defend');
    expect(army?.toCityId).toBeNull();
    expect(army?.fromCityId).toBe('taiyuan');
    expect(army?.daysLeft).toBe(0);
    expect(army?.route).toEqual([]);
    expect(screen.getByText('驻守')).toBeTruthy();
  });

  it('出发城失守时召回禁用并给出原因', async () => {
    const user = userEvent.setup();
    createAndMarch();
    const game = useGameStore.getState().game;
    if (game === null) {
      throw new Error('开局失败');
    }
    useGameStore.setState({
      game: {
        ...game,
        cities: {
          ...game.cities,
          taiyuan: { ...game.cities.taiyuan, factionId: 'xia' }
        }
      }
    });
    await openMilitary(user);

    const recall = screen.getByRole('button', { name: '召回' });
    expect(recall).toHaveProperty('disabled', true);
    expect(recall.getAttribute('title')).toContain('退路已断');
  });
});
