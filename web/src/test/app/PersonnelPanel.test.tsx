// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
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

async function openPersonnelTab(
  user: ReturnType<typeof userEvent.setup>,
  cityId = 'taiyuan'
): Promise<HTMLElement> {
  render(<GameShell initialCityId={cityId} />);
  await user.click(await screen.findByRole('tab', { name: '人事' }));
  return screen.getByRole('list', { name: '武将列表' });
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

describe('人事武将列表', () => {
  it('默认按统率排序，且占位立绘不产生 img 破图', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);
    const rows = within(list).getAllByRole('button');

    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('李世民');
    expect(rows[1].textContent).toContain('李渊');
    expect(document.querySelector('img')).toBeNull();
  });

  it('切换排序到政治后李渊排第一', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);

    await user.click(screen.getByRole('button', { name: '政治' }));
    const rows = within(list).getAllByRole('button');
    expect(rows[0].textContent).toContain('李渊');
  });

  it('兵种适性筛选只保留骑兵 S/A 的武将', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);

    await user.click(screen.getByRole('button', { name: '骑兵 S/A' }));
    const rows = within(list).getAllByRole('button');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('李世民');
  });

  it('低忠诚筛选为空时显示空状态', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);

    const loyaltyGroup = screen.getByRole('group', { name: '忠诚筛选' });
    await user.click(within(loyaltyGroup).getByRole('button', { name: /低忠诚/ }));

    expect(within(list).queryAllByRole('button')).toHaveLength(0);
    expect(screen.getByText('没有符合条件的武将。')).toBeTruthy();
  });

  it('特技筛选天策只保留李世民', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);

    await user.click(screen.getByRole('button', { name: '天策' }));
    const rows = within(list).getAllByRole('button');
    expect(rows).toHaveLength(1);
    expect(rows[0].textContent).toContain('李世民');
  });

  it('点击武将打开详情，展示五维与忠诚拆解', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);

    await user.click(within(list).getByRole('button', { name: '查看 李世民 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '李世民' });

    expect(within(dialog).getByText('统率')).toBeTruthy();
    expect(within(dialog).getByText('95')).toBeTruthy();
    expect(within(dialog).getByText('骑兵')).toBeTruthy();

    await user.click(within(dialog).getByRole('button', { name: '为何' }));
    expect(within(dialog).getByText('忠诚回归')).toBeTruthy();
    expect(within(dialog).getByText('君主魅力')).toBeTruthy();
    expect(within(dialog).getByText('势力声望')).toBeTruthy();
    expect(within(dialog).getByText(/已接入分项合计/)).toBeTruthy();
    expect(within(dialog).getAllByText('P2 接入').length).toBeGreaterThan(0);
    expect(document.querySelector('img')).toBeNull();
  });

  it('敌方城池的人事页提示情报不足', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="luoyang" />);
    await user.click(await screen.findByRole('tab', { name: '人事' }));

    expect(screen.getByText(/情报不足/)).toBeTruthy();
  });
});
