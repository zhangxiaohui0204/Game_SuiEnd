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

const ACTION_NAMES = ['开垦', '兴商', '修城', '征兵', '练兵', '赈济', '巡查', '兴学', '屯田'];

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

describe('CityDrawer', () => {
  it('以抽屉展示城池，提供五个页签，内政页有 9 张指令卡', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    expect(await screen.findByRole('dialog')).toBeTruthy();
    for (const tab of ['概览', '内政', '军事', '人事', '情报']) {
      expect(screen.getByRole('tab', { name: tab })).toBeTruthy();
    }

    await user.click(screen.getByRole('tab', { name: '内政' }));
    for (const name of ACTION_NAMES) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
  });

  it('情报页列出接壤敌城的兵力倍数、我方守备与风险', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('tab', { name: '情报' }));

    const panel = within(dialog);
    expect(panel.getByText(/周边接壤敌城/)).toBeTruthy();
    // 太原接壤洺州 / 上党（夏），情报等级 1 时只给倍数，不给精确兵力。
    expect(panel.getByText('洺州')).toBeTruthy();
    expect(panel.getAllByText(/我方守备/).length).toBeGreaterThan(0);
    expect(panel.getAllByText(/约 .* 倍/).length).toBeGreaterThan(0);
  });

  it('选择开垦后显示消耗与属性变化预览，默认执行人为太守', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    expect((screen.getByLabelText('执行人') as HTMLSelectElement).value).toBe('li_shimin');

    await user.click(screen.getByRole('button', { name: '开垦' }));
    const preview = screen.getByRole('region', { name: '效果预览' });
    expect(within(preview).getByText(/金 200/)).toBeTruthy();
    expect(within(preview).getByText(/农业 55 → /)).toBeTruthy();
  });

  it('确认执行后农业提升，本月指令卡片全部禁用并给出原因', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);
    const before = useGameStore.getState().game?.cities.taiyuan.agriculture ?? 0;

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    await user.click(screen.getByRole('button', { name: '开垦' }));
    await user.click(screen.getByRole('button', { name: '执行指令' }));
    await user.click(screen.getByRole('button', { name: '确认执行' }));

    const after = useGameStore.getState().game?.cities.taiyuan.agriculture ?? 0;
    expect(after).toBeGreaterThan(before);

    for (const name of ACTION_NAMES) {
      const card = screen.getByRole('button', { name }) as HTMLButtonElement;
      expect(card.disabled).toBe(true);
      expect(card.getAttribute('title')).toMatch(/E_ALREADY_ACTED/);
      expect(card.getAttribute('title')).toMatch(/本月已执行/);
    }
  });

  it('取消确认不会写入状态', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);
    const before = useGameStore.getState().game?.cities.taiyuan.agriculture ?? 0;

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    await user.click(screen.getByRole('button', { name: '开垦' }));
    await user.click(screen.getByRole('button', { name: '执行指令' }));
    await user.click(screen.getByRole('button', { name: '取消' }));

    const after = useGameStore.getState().game?.cities.taiyuan.agriculture ?? 0;
    expect(after).toBe(before);
  });

  it('非我方城池为只读，指令卡禁用并说明归属原因', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="luoyang" />);

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    expect(screen.getByText(/只读/)).toBeTruthy();

    const card = screen.getByRole('button', { name: '开垦' }) as HTMLButtonElement;
    expect(card.disabled).toBe(true);
    expect(card.getAttribute('title')).toMatch(/E_NOT_OWNER/);
  });

  it('抽屉头部提供己方城市切换列表，默认选中当前城池', async () => {
    render(<GameShell initialCityId="taiyuan" />);

    const select = (await screen.findByLabelText('切换城池')) as HTMLSelectElement;
    const game = useGameStore.getState().game;
    expect(game).not.toBeNull();
    const ownCityIds = Object.values(game!.cities)
      .filter((item) => item.factionId === game!.playerFactionId)
      .map((item) => item.id)
      .sort();

    expect(select.value).toBe('taiyuan');
    expect(
      Array.from(select.options)
        .map((option) => option.value)
        .sort()
    ).toEqual(ownCityIds);
  });

  it('在抽屉内切换城池后更新标题与路由，并停留内政页签', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    await user.selectOptions(screen.getByLabelText('切换城池'), 'hedong');

    expect(window.location.hash).toBe('#/city/hedong');
    expect(await screen.findByRole('heading', { name: '河东' })).toBeTruthy();
    expect(screen.getByRole('tab', { name: '内政' }).getAttribute('aria-selected')).toBe('true');

    const governorId = useGameStore.getState().game?.cities.hedong.governorId ?? '';
    expect((screen.getByLabelText('执行人') as HTMLSelectElement).value).toBe(governorId);
  });

  it('切换列表标注本月已处理的城池', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="taiyuan" />);

    await user.click(await screen.findByRole('tab', { name: '内政' }));
    await user.click(screen.getByRole('button', { name: '开垦' }));
    await user.click(screen.getByRole('button', { name: '执行指令' }));
    await user.click(screen.getByRole('button', { name: '确认执行' }));

    const select = screen.getByLabelText('切换城池') as HTMLSelectElement;
    const taiyuan = Array.from(select.options).find((option) => option.value === 'taiyuan');
    expect(taiyuan?.textContent).toMatch(/本月已处理/);
  });

  it('查看非我方城池时，切换列表保留当前城并可跳回己方城池', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="luoyang" />);

    const select = (await screen.findByLabelText('切换城池')) as HTMLSelectElement;
    expect(select.value).toBe('luoyang');
    const luoyang = Array.from(select.options).find((option) => option.value === 'luoyang');
    expect(luoyang?.textContent).toMatch(/非我方/);

    await user.selectOptions(select, 'taiyuan');
    expect(window.location.hash).toBe('#/city/taiyuan');
    expect(await screen.findByRole('heading', { name: '太原' })).toBeTruthy();
  });
});
