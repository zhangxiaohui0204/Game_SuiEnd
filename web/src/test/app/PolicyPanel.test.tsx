// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GameShell from '../../app/game/GameShell';
import { createUiState, useGameStore } from '../../app/store/gameStore';
import { policyArrearsKey } from '../../core/policy';
import type { PolicyState } from '../../core/types';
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

function activeJuntian(): PolicyState {
  return {
    id: 'juntian',
    factionId: 'tang',
    slot: 0,
    progress: 100,
    monthsLeft: 0,
    active: true
  };
}

async function openPolicy(user: ReturnType<typeof userEvent.setup>) {
  render(<GameShell />);
  await user.click(screen.getByRole('button', { name: '朝政' }));
  // 面板改为 React.lazy：等首个 chunk 解析完成，后续断言才是同步的。
  await screen.findByRole('region', { name: '政策面板' });
}

describe('P3-01 政策面板', () => {
  it('打开朝政后显示 3 个槽位与 14 张政策卡', async () => {
    const user = userEvent.setup();
    await openPolicy(user);

    expect(screen.getByRole('region', { name: '政策面板' })).toBeTruthy();
    const slots = screen.getByLabelText('政策槽位');
    expect(
      within(slots)
        .getAllByRole('button')
        .filter((b) => b.getAttribute('aria-label')?.startsWith('政策槽位'))
    ).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^政策：/ })).toHaveLength(14);
  });

  it('四次点击完成颁布，扣除君主城金并写入槽位', async () => {
    const user = userEvent.setup();
    await openPolicy(user);

    await user.click(screen.getByRole('button', { name: '政策：均田制' }));
    const picker = screen.getByRole('group', { name: '选择政策槽位' });
    await user.click(within(picker).getByRole('button', { name: '槽位 1' }));
    await user.click(screen.getByRole('button', { name: '颁布' }));
    await user.click(screen.getByRole('button', { name: '确认' }));

    const policy = useGameStore.getState().game?.policies.find((item) => item.id === 'juntian');
    expect(policy?.slot).toBe(0);
    expect(useGameStore.getState().game?.cities.taiyuan.gold).toBe(
      22000 - data.balance.policy.policies.juntian.goldCost
    );
    expect(screen.getByText('均田制已颁布')).toBeTruthy();
  });

  it('冲突政策给出生效原因并禁用颁布', async () => {
    const current = useGameStore.getState().game;
    if (current === null) {
      return;
    }
    useGameStore.setState({
      game: { ...current, policies: [activeJuntian()] }
    });
    const user = userEvent.setup();
    await openPolicy(user);

    await user.click(screen.getByRole('button', { name: '政策：轻徭薄赋' }));
    const picker = screen.getByRole('group', { name: '选择政策槽位' });
    await user.click(within(picker).getByRole('button', { name: '槽位 2' }));

    const enact = screen.getByRole('button', { name: '颁布' });
    expect(enact).toHaveProperty('disabled', true);
    expect(screen.getAllByText(/冲突/).length).toBeGreaterThan(0);
  });

  it('占用槽位可替换旧政策并让旧政策进入冷却', async () => {
    const current = useGameStore.getState().game;
    if (current === null) {
      return;
    }
    useGameStore.setState({
      game: { ...current, policies: [activeJuntian()] }
    });
    const user = userEvent.setup();
    await openPolicy(user);

    await user.click(screen.getByRole('button', { name: '政策：通商' }));
    const picker = screen.getByRole('group', { name: '选择政策槽位' });
    await user.click(within(picker).getByRole('button', { name: '槽位 1' }));
    await user.click(screen.getByRole('button', { name: '替换' }));
    await user.click(screen.getByRole('button', { name: '确认' }));

    const policies = useGameStore.getState().game?.policies ?? [];
    expect(policies.map((policy) => policy.id)).toEqual(['trade']);
    expect(useGameStore.getState().game?.flags['policy.cooldown.tang.juntian']).toBeDefined();
  });

  it('槽位废止需要二次确认', async () => {
    const current = useGameStore.getState().game;
    if (current === null) {
      return;
    }
    useGameStore.setState({
      game: { ...current, policies: [activeJuntian()] }
    });
    const user = userEvent.setup();
    await openPolicy(user);

    await user.click(screen.getByRole('button', { name: /政策槽位 1：均田制/ }));
    await user.click(screen.getAllByRole('button', { name: '废止' })[0]!);
    expect(screen.getByRole('alertdialog', { name: '确认政策操作' })).toBeTruthy();
    await user.click(screen.getByRole('button', { name: '确认' }));

    expect(useGameStore.getState().game?.policies).toHaveLength(0);
    expect(screen.getByText('均田制已废止')).toBeTruthy();
  });

  it('欠费政策显示暂停原因', async () => {
    const current = useGameStore.getState().game;
    if (current === null) {
      return;
    }
    useGameStore.setState({
      game: {
        ...current,
        policies: [activeJuntian()],
        flags: {
          ...current.flags,
          [policyArrearsKey('tang', 'juntian')]: 61701
        }
      }
    });
    const user = userEvent.setup();
    await openPolicy(user);

    expect(screen.getByText(/欠费 · 进度暂停/)).toBeTruthy();
  });
});
