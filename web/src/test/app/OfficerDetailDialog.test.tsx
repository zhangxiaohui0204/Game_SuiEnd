// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import OfficerDetailDialog from '../../app/personnel/OfficerDetailDialog';
import { initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const base = initGame(data, SUI_617_SCENARIO, 42);

afterEach(() => {
  cleanup();
});

function renderOfficer(officerId: string) {
  const officer = base.officers[officerId];
  if (officer === undefined) {
    throw new Error(`测试夹具缺少 ${officerId}`);
  }
  render(
    <OfficerDetailDialog
      officer={officer}
      state={base}
      balance={data.balance}
      onClose={() => undefined}
    />
  );
  return screen.getByRole('dialog', { name: officer.name });
}

describe('OfficerDetailDialog：年龄与生平', () => {
  it('显示按开局年份计算的年龄与生平', () => {
    const dialog = renderOfficer('li_yuan');

    expect(within(dialog).getByText(/51 岁/)).toBeTruthy();
    expect(within(dialog).getByRole('heading', { name: '生平' })).toBeTruthy();
    expect(within(dialog).getByText(/陇西成纪/)).toBeTruthy();
  });

  it('年龄随游戏年份增长，立绘年龄不参与计算', () => {
    const officer = base.officers['li_yuan'];
    if (officer === undefined) {
      throw new Error('测试夹具缺少 li_yuan');
    }
    render(
      <OfficerDetailDialog
        officer={officer}
        state={{ ...base, date: { year: 620, month: 1 } }}
        balance={data.balance}
        onClose={() => undefined}
      />
    );

    const dialog = screen.getByRole('dialog', { name: '李渊' });
    expect(within(dialog).getByText(/54 岁/)).toBeTruthy();
  });

  it('未登记生平的人物不渲染空区块', () => {
    // 全部 100 人已有生平，这里用未知 id 模拟未来新增人物的缺失场景。
    const officer = base.officers['cheng_yaojin'];
    if (officer === undefined) {
      throw new Error('测试夹具缺少 cheng_yaojin');
    }
    render(
      <OfficerDetailDialog
        officer={{ ...officer, id: 'unknown_officer' }}
        state={base}
        balance={data.balance}
        onClose={() => undefined}
      />
    );

    const dialog = screen.getByRole('dialog', { name: officer.name });
    expect(within(dialog).queryByRole('heading', { name: '生平' })).toBeNull();
    expect(within(dialog).getByRole('heading', { name: '五维' })).toBeTruthy();
  });
});
