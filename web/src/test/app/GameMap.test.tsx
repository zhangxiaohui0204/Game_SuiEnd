// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import GameMap from '../../app/map/GameMap';
import { initGame } from '../../core/state';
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
const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;
const game = initGame(data, scenario, 42);

afterEach(() => {
  cleanup();
});

function renderMap(selectedCityId: string | null = null) {
  const onSelectCity = vi.fn();
  const utils = render(
    <GameMap game={game} map={map} selectedCityId={selectedCityId} onSelectCity={onSelectCity} />
  );
  return { ...utils, onSelectCity };
}

describe('GameMap', () => {
  it('渲染 40 个城池节点、全部道路与 2 条河流', () => {
    const { container } = renderMap();
    const svg = screen.getByRole('group', { name: '主地图' });
    const expectedRoads = data.cities.reduce((sum, city) => sum + city.adjacent.length, 0) / 2;

    expect(within(svg).getAllByRole('button')).toHaveLength(40);
    expect(container.querySelectorAll('.map-road')).toHaveLength(expectedRoads);
    expect(container.querySelectorAll('.map-river')).toHaveLength(2);
  });

  it('悬停城池显示人口、驻军与城防', () => {
    const { container } = renderMap();
    const node = screen.getByRole('button', { name: /太原/ });

    fireEvent.mouseOver(node);
    const tooltip = screen.getByRole('tooltip');
    expect(tooltip.textContent).toContain('太原');
    expect(tooltip.textContent).toContain('唐');
    expect(tooltip.textContent).toContain('人口');
    expect(tooltip.textContent).toContain('城防');

    fireEvent.mouseOut(node);
    expect(container.querySelector('.map-tooltip')).toBeNull();
  });

  it('点击城池触发选择回调', () => {
    const { onSelectCity } = renderMap();
    fireEvent.click(screen.getByRole('button', { name: /洛阳/ }));
    expect(onSelectCity).toHaveBeenCalledWith('luoyang');
  });

  it('键盘 Enter 也能选中城池', () => {
    const { onSelectCity } = renderMap();
    fireEvent.keyDown(screen.getByRole('button', { name: /太原/ }), { key: 'Enter' });
    expect(onSelectCity).toHaveBeenCalledWith('taiyuan');
  });

  it('选中城池使用 aria-pressed 与外环标记', () => {
    const { container } = renderMap('taiyuan');
    const node = screen.getByRole('button', { name: /太原/ });

    expect(node.getAttribute('aria-pressed')).toBe('true');
    expect(container.querySelector('.map-node.selected')).not.toBeNull();
    expect(container.querySelector('.map-node-ring')).not.toBeNull();
  });

  it('道路与河流图层可独立关闭', () => {
    const { container } = renderMap();

    fireEvent.click(screen.getByRole('button', { name: '道路' }));
    expect(container.querySelectorAll('.map-road')).toHaveLength(0);
    expect(container.querySelectorAll('.map-river')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: '河流' }));
    expect(container.querySelectorAll('.map-river')).toHaveLength(0);
  });
});
