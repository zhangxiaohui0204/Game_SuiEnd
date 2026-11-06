// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { takeCaptive } from '../../core/personnelCommands';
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

async function openPersonnel(user: ReturnType<typeof userEvent.setup>) {
  render(<GameShell />);
  await user.click(screen.getByRole('button', { name: '人事' }));
  // 面板改为 React.lazy：等首个 chunk 解析完成，后续断言才是同步的。
  await screen.findByRole('region', { name: '人事面板' });
}

describe('P3-06 人事面板', () => {
  it('四页签可切换，本势力列表与城池筛选可用', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);

    expect(screen.getByRole('region', { name: '人事面板' })).toBeTruthy();
    // 页签的可访问名会追加计数（如「官职 2」），与既有「俘虏 N」同一约定，故用正则匹配
    for (const label of ['本势力', '在野', '俘虏', '官职']) {
      expect(screen.getByRole('tab', { name: new RegExp(label) })).toBeTruthy();
    }
    const list = screen.getByRole('list', { name: '武将列表' });
    expect(within(list).getAllByRole('button').length).toBeGreaterThan(10);

    const cityGroup = screen.getByRole('group', { name: '城池筛选' });
    await user.click(within(cityGroup).getByRole('button', { name: '太原' }));
    expect(
      within(screen.getByRole('list', { name: '武将列表' })).getAllByRole('button')
    ).toHaveLength(2);
  });

  it('武将详情可展开忠诚拆解，赏赐提升忠诚', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);
    const list = screen.getByRole('list', { name: '武将列表' });
    await user.click(within(list).getByRole('button', { name: '查看 刘文静 详情' }));

    await user.click(screen.getByRole('button', { name: '查看详情 / 忠诚为何' }));
    const dialog = await screen.findByRole('dialog', { name: '刘文静' });
    await user.click(within(dialog).getByRole('button', { name: '为何' }));
    expect(within(dialog).getByText('忠诚回归')).toBeTruthy();
    await user.click(within(dialog).getByRole('button', { name: '关闭详情' }));

    const before = useGameStore.getState().game?.officers.liu_wenjing.loyalty ?? 0;
    await user.click(screen.getByRole('button', { name: '赏赐' }));
    expect(useGameStore.getState().game?.officers.liu_wenjing.loyalty).toBeGreaterThan(before);
  });

  it('本势力详情可任命中央官职', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);
    await user.click(
      within(screen.getByRole('list', { name: '武将列表' })).getByRole('button', {
        name: '查看 杜如晦 详情'
      })
    );
    await user.click(screen.getByRole('button', { name: '任命' }));
    const postList = screen.getByLabelText('可任命职务');
    await user.click(within(postList).getByRole('button', { name: '丞相' }));

    expect(useGameStore.getState().game?.personnel.officers.du_ruhui.officeId).toBe('chancellor');
  });

  it('血缘武将可立储并撤销', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);
    await user.click(
      within(screen.getByRole('list', { name: '武将列表' })).getByRole('button', {
        name: '查看 李世民 详情'
      })
    );
    await user.click(screen.getByRole('button', { name: '立储' }));
    expect(useGameStore.getState().game?.factions['tang']?.heirId).toBe('li_shimin');

    await user.click(screen.getByRole('button', { name: '撤销储君' }));
    expect(useGameStore.getState().game?.factions['tang']?.heirId).toBeNull();
  });

  it('在野页签展示李靖并可查看招募原因', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);
    await user.click(screen.getByRole('tab', { name: '在野' }));

    const list = screen.getByRole('list', { name: '在野武将' });
    expect(within(list).getByRole('button', { name: '查看 李靖 详情' })).toBeTruthy();
    await user.click(within(list).getByRole('button', { name: '查看 李靖 详情' }));

    // 唐开局声望 55 < 门槛 60，李靖五维最高 92，招募按钮禁用；
    // 原因必须直接可见，不能只藏在悬停 title 里。
    expect(screen.getByRole('button', { name: '招募' })).toBeTruthy();
    expect(screen.getByText(/暂不可招募：李靖名望过高/)).toBeTruthy();
  });

  it('俘虏页签可进入俘虏处理弹窗', async () => {
    const game = useGameStore.getState().game;
    if (game === null) {
      return;
    }
    useGameStore.setState({
      game: takeCaptive(game, 'duan_da', 'tang', 'taiyuan', 'zheng')
    });
    const user = userEvent.setup();
    await openPersonnel(user);
    await user.click(screen.getByRole('tab', { name: /俘虏/ }));
    await user.click(screen.getByRole('button', { name: '处理俘虏' }));

    expect(await screen.findByRole('dialog', { name: '俘虏' })).toBeTruthy();
  });

  it('官职页签展示中央官职与太守空缺', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);
    await user.click(screen.getByRole('tab', { name: /官职/ }));

    expect(screen.getByRole('region', { name: '官职列表' })).toBeTruthy();
    expect(screen.getByText('中央官职')).toBeTruthy();
    expect(screen.getByText('太守')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: '任命' }).length).toBeGreaterThan(0);
  });

  it('P5-04 顶部展示可任命空缺计数，点击直达官职页签', async () => {
    const user = userEvent.setup();
    await openPersonnel(user);

    // 空缺必须常驻可见，而不是只在「结束回合」检查清单里一闪
    const chip = screen.getByRole('button', { name: /可任命空缺/ });
    const count = Number(chip.textContent?.replace(/[^\d]/g, ''));
    expect(count).toBeGreaterThan(0);

    await user.click(chip);

    expect(screen.getByRole('region', { name: '官职列表' })).toBeTruthy();
    const officesTab = screen.getByRole('tab', { name: /官职/ });
    expect(officesTab.textContent).toContain(String(count));
  });
});
