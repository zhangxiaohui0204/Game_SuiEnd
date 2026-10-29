// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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

const base = (() => {
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: null,
    ui: createUiState()
  });
  useGameStore.getState().startNewGame({ seed: 42 });
  const game = useGameStore.getState().game;
  if (game === null) {
    throw new Error('开局失败');
  }
  return game;
})();

function resetWithArmy() {
  window.location.hash = '#/game';
  useGameStore.setState({
    status: 'ready',
    error: null,
    data,
    map,
    game: base,
    ui: createUiState()
  });
  const result = useGameStore.getState().dispatch({
    type: 'army.create',
    cityId: 'taiyuan',
    leaderId: 'li_shimin',
    troops: { infantry: 1800, cavalry: 600, archer: 600, navy: 0 },
    food: 3000
  });
  if (!result.ok) {
    throw new Error(result.message);
  }
}

beforeEach(() => {
  resetWithArmy();
});

afterEach(() => {
  cleanup();
});

/** 军务面板 → 军团卡片“出征”，进入地图目标模式。 */
async function enterTargetMode(user: ReturnType<typeof userEvent.setup>) {
  render(<GameShell />);
  await user.click(screen.getByRole('button', { name: '军务' }));
  await screen.findByRole('heading', { name: '军团与编成' });
  await user.click(screen.getByRole('button', { name: '出征' }));
  await screen.findByText(/选择出征目标/);
}

describe('出征目标与路线', () => {
  it('进入目标模式后可达城池高亮、不可达城池灰显', async () => {
    const user = userEvent.setup();
    await enterTargetMode(user);

    expect(screen.getByRole('group', { name: '主地图' })).toBeTruthy();

    const luoyang = screen.getByRole('button', { name: /洛阳/ });
    expect(luoyang.getAttribute('class')).toContain('reachable');

    const bianzhou = screen.getByRole('button', { name: /汴州/ });
    expect(bianzhou.getAttribute('class')).toContain('blocked');
    expect(bianzhou.getAttribute('aria-disabled')).toBe('true');
    expect(bianzhou.getAttribute('aria-label')).toContain('不可达');

    expect(screen.getByRole('button', { name: /太原/ }).getAttribute('class')).toContain('origin');
  });

  it('选择目标显示路线预览，二次确认后才发兵', async () => {
    const user = userEvent.setup();
    await enterTargetMode(user);

    await user.click(screen.getByRole('button', { name: /洛阳/ }));

    const preview = await screen.findByRole('region', { name: '出征路线预览' });
    expect(preview.textContent).toContain('河东');
    expect(preview.textContent).toContain('洛阳');
    expect(preview.textContent).toContain('2 月');
    expect(preview.textContent).toContain('守军');

    // 第一次点击只展开确认信息，不改变军团状态。
    await user.click(screen.getByRole('button', { name: '确认出征' }));
    const confirm = screen.getByRole('group', { name: '出征二次确认' });
    expect(confirm.textContent).toContain('兵力 3,000');
    expect(confirm.textContent).toContain('随军粮 3,000');
    expect(confirm.textContent).toContain('跳数 2 月');
    expect(confirm.textContent).toContain('目标守军估值');

    const pending = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(pending?.stance).toBe('defend');
    expect(pending?.toCityId).toBeNull();

    await user.click(screen.getByRole('button', { name: '确认发兵' }));

    expect(screen.queryByRole('region', { name: '出征路线预览' })).toBeNull();
    expect(screen.queryByText(/选择出征目标/)).toBeNull();

    const army = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(army?.stance).toBe('march');
    expect(army?.toCityId).toBe('luoyang');
    expect(army?.daysLeft).toBe(2);
  });

  it('二次确认里“再想想”回到第一步且不发兵', async () => {
    const user = userEvent.setup();
    await enterTargetMode(user);
    await user.click(screen.getByRole('button', { name: /洛阳/ }));

    await user.click(await screen.findByRole('button', { name: '确认出征' }));
    expect(screen.getByRole('group', { name: '出征二次确认' })).toBeTruthy();

    await user.click(screen.getByRole('button', { name: '再想想' }));

    expect(screen.queryByRole('group', { name: '出征二次确认' })).toBeNull();
    expect(screen.getByRole('button', { name: '确认出征' })).toBeTruthy();
    const army = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(army?.stance).toBe('defend');
  });

  it('右键取消目标模式，不发兵', async () => {
    const user = userEvent.setup();
    const { container } = render(<GameShell />);
    await user.click(screen.getByRole('button', { name: '军务' }));
    await screen.findByRole('heading', { name: '军团与编成' });
    await user.click(screen.getByRole('button', { name: '出征' }));
    await screen.findByText(/选择出征目标/);

    const canvas = container.querySelector('.map-canvas');
    expect(canvas).not.toBeNull();
    fireEvent.contextMenu(canvas as Element);

    expect(screen.queryByText(/选择出征目标/)).toBeNull();
    const army = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(army?.stance).toBe('defend');
  });

  it('Esc 也能退出目标模式', async () => {
    const user = userEvent.setup();
    await enterTargetMode(user);

    fireEvent.keyDown(window, { key: 'Escape' });

    expect(screen.queryByText(/选择出征目标/)).toBeNull();
    const army = Object.values(useGameStore.getState().game?.armies ?? {})[0];
    expect(army?.stance).toBe('defend');
  });

  it('点击灰显目标不会打开详情或生成预览', async () => {
    const user = userEvent.setup();
    await enterTargetMode(user);

    fireEvent.click(screen.getByRole('button', { name: /汴州/ }));

    expect(screen.queryByRole('region', { name: '出征路线预览' })).toBeNull();
    expect(screen.queryByText('城池详情')).toBeNull();
    expect(screen.getByText(/选择出征目标/)).toBeTruthy();
  });
});
