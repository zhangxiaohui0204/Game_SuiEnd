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
  it('默认按统率排序，已出图人物显示头像', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);
    const rows = within(list).getAllByRole('button');

    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('李世民');
    expect(rows[1].textContent).toContain('李渊');

    const portraits = [...document.querySelectorAll('img.officer-portrait')];
    expect(portraits).toHaveLength(2);
    expect(portraits.map((image) => image.getAttribute('src'))).toEqual([
      expect.stringContaining('/portraits/li_shimin/avatar.webp'),
      expect.stringContaining('/portraits/li_yuan/avatar.webp')
    ]);
  });

  it('君主显示「君主」标识，详情不展示忠诚拆解', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);
    const rulerRow = within(list)
      .getAllByRole('button')
      .find((row) => row.textContent?.includes('李渊'));

    expect(rulerRow?.textContent).toContain('君主');
    expect(rulerRow?.textContent).not.toContain('忠 100');

    await user.click(within(list).getByRole('button', { name: '查看 李渊 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '李渊' });
    expect(within(dialog).queryByRole('heading', { name: '忠诚拆解' })).toBeNull();
    expect(within(dialog).queryByText(/忠诚 100/)).toBeNull();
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
    expect(within(dialog).getByRole('img', { name: '李世民' }).getAttribute('src')).toContain(
      '/portraits/li_shimin/base.webp'
    );
  });

  it('P5-03/F7 切城后不残留上一座城的访贤提示', async () => {
    const config = data.balance.personnel.searchTalent;
    if (config === undefined) {
      throw new Error('balance.personnel.searchTalent 缺失');
    }
    useGameStore.setState({
      data: {
        ...data,
        balance: {
          ...data.balance,
          personnel: {
            ...data.balance.personnel,
            searchTalent: { ...config, successMin: 1, successMax: 1 }
          }
        }
      }
    });
    const user = userEvent.setup();
    await openPersonnelTab(user, 'taiyuan');

    const section = screen.getByRole('region', { name: '访贤纳士' });
    await user.click(within(section).getByRole('button', { name: '访贤纳士' }));
    expect(screen.getByText(/可到人事 · 在野页招募/)).toBeTruthy();

    // 保持「人事」页签切到另一座己方城池：面板必须以新城重建，提示不得残留。
    useGameStore.getState().selectCity('changan');
    await screen.findByRole('dialog', { name: '长安' });
    expect(screen.queryByText(/可到人事 · 在野页招募/)).toBeNull();
    expect(screen.getByRole('region', { name: '访贤纳士' })).toBeTruthy();
  });

  it('敌方城池的人事页提示情报不足', async () => {
    const user = userEvent.setup();
    render(<GameShell initialCityId="luoyang" />);
    await user.click(await screen.findByRole('tab', { name: '人事' }));

    expect(screen.getByText(/情报不足/)).toBeTruthy();
  });

  it('P5-03/F7 访贤纳士：展示耗金与池量，成功后贤才落到本城且共用行动位', async () => {
    const user = userEvent.setup();
    const list = await openPersonnelTab(user);
    expect(list).toBeTruthy();

    const section = screen.getByRole('region', { name: '访贤纳士' });
    const config = data.balance.personnel.searchTalent;
    expect(config).toBeDefined();
    expect(within(section).getByText(new RegExp(`耗金 ${config?.goldCost}`))).toBeTruthy();
    expect(within(section).getByText(/待寻访 20 人/)).toBeTruthy();

    const goldBefore = useGameStore.getState().game?.cities['taiyuan']?.gold ?? 0;
    await user.click(within(section).getByRole('button', { name: '访贤纳士' }));

    const game = useGameStore.getState().game;
    expect(game?.cities['taiyuan']?.gold).toBe(goldBefore - (config?.goldCost ?? 0));

    // 无论成败，本月行动位都已被占用：访贤按钮与内政指令同时灰掉。
    const search = screen.getByRole('button', { name: '访贤纳士' });
    expect((search as HTMLButtonElement).disabled).toBe(true);
    await user.click(screen.getByRole('tab', { name: '内政' }));
    const reclaim = screen.getByRole('button', { name: '开垦' });
    expect((reclaim as HTMLButtonElement).disabled).toBe(true);
    expect(reclaim.getAttribute('title')).toContain('E_ALREADY_ACTED');
  });

  it('P5-03/F7 访贤成功后提示可到在野页招募', async () => {
    // 固定成功率，保证这次访贤一定成功（避免测试依赖随机种子）。
    const config = data.balance.personnel.searchTalent;
    if (config === undefined) {
      throw new Error('balance.personnel.searchTalent 缺失');
    }
    useGameStore.setState({
      data: {
        ...data,
        balance: {
          ...data.balance,
          personnel: {
            ...data.balance.personnel,
            searchTalent: { ...config, successMin: 1, successMax: 1 }
          }
        }
      }
    });
    const user = userEvent.setup();
    await openPersonnelTab(user);

    const section = screen.getByRole('region', { name: '访贤纳士' });
    await user.click(within(section).getByRole('button', { name: '访贤纳士' }));

    expect(within(section).getByText(/可到人事 · 在野页招募/)).toBeTruthy();
    const game = useGameStore.getState().game;
    const discovered = Object.values(game?.officers ?? {}).filter(
      (officer) => officer.factionId === null && officer.cityId === 'taiyuan'
    );
    expect(discovered.length).toBeGreaterThanOrEqual(1);
  });

  it('P5-04 城池人事页可就地任命空缺太守，任满后入口消失', async () => {
    const game = useGameStore.getState().game;
    if (game === null) {
      throw new Error('game 未初始化');
    }
    // 构造确定状态：清空太原太守，不依赖开局数据恰好空缺
    useGameStore.setState({
      game: {
        ...game,
        cities: { ...game.cities, taiyuan: { ...game.cities.taiyuan, governorId: null } }
      }
    });

    const user = userEvent.setup();
    const list = await openPersonnelTab(user, 'taiyuan');

    const usable = within(list)
      .getAllByRole('button', { name: '任太守' })
      .filter((button) => !button.hasAttribute('disabled'));
    expect(usable.length).toBeGreaterThan(0);

    await user.click(usable[0]);

    expect(useGameStore.getState().game?.cities.taiyuan.governorId ?? null).not.toBeNull();
    // 太守已有人 -> 入口整体消失，不留一排灰按钮
    expect(within(list).queryAllByRole('button', { name: '任太守' }).length).toBe(0);
  });
});
