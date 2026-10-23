import { describe, expect, it } from 'vitest';
import { buildMapView } from '../../core/map';
import { validateMapData } from '../../data/mapLoader';
import { validateGameData } from '../../data/loader';
import { initGame } from '../../core/state';
import mapJson from '../../../public/data/map.json';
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

const scenario = {
  id: 'sui617',
  name: '大业十三年·群雄并起',
  startDate: { year: 617, month: 1 },
  playerFactionId: 'tang'
} as const;

const map = validateMapData(mapJson, data.cities);
const state = initGame(data, scenario, 42);

describe('buildMapView', () => {
  it('每座城池生成一个节点，并带上势力色', () => {
    const view = buildMapView(state, map);
    expect(view.nodes).toHaveLength(40);

    const taiyuan = view.nodes.find((node) => node.cityId === 'taiyuan');
    expect(taiyuan?.color).toBe('#a33b2e');
    expect(taiyuan?.x).toBeGreaterThan(0);
    expect(taiyuan?.y).toBeGreaterThan(0);

    const luoyang = view.nodes.find((node) => node.cityId === 'luoyang');
    expect(luoyang?.color).toBe('#3b6ea5');
  });

  it('道路数量与 adjacent 一致，路径为 SVG 折线', () => {
    const view = buildMapView(state, map);
    const expectedRoads = data.cities.reduce((sum, city) => sum + city.adjacent.length, 0) / 2;
    expect(view.roads).toHaveLength(expectedRoads);
    for (const road of view.roads) {
      expect(road.path.startsWith('M ')).toBe(true);
      expect(road.path).toContain('L ');
    }
  });

  it('道路路径端点与城池节点坐标一致', () => {
    const view = buildMapView(state, map);
    const taiyuan = view.nodes.find((node) => node.cityId === 'taiyuan');
    const road = view.roads.find(
      (item) =>
        (item.from === 'taiyuan' && item.to === 'hedong') ||
        (item.from === 'hedong' && item.to === 'taiyuan')
    );
    expect(taiyuan).toBeDefined();
    expect(road?.path.startsWith(`M ${taiyuan?.x} ${taiyuan?.y}`)).toBe(true);
  });

  it('选中态只标记目标城池', () => {
    const view = buildMapView(state, map, 'luoyang');
    const selected = view.nodes.filter((node) => node.selected);
    expect(selected).toHaveLength(1);
    expect(selected[0]?.cityId).toBe('luoyang');
  });

  it('河流包含黄河与汾水', () => {
    const view = buildMapView(state, map);
    expect(view.rivers.map((river) => river.name)).toEqual(['黄河', '汾水']);
    for (const river of view.rivers) {
      expect(river.path.startsWith('M ')).toBe(true);
    }
  });

  it('标签偏移来自 map.json', () => {
    const view = buildMapView(state, map);
    const taiyuan = view.nodes.find((node) => node.cityId === 'taiyuan');
    expect(taiyuan?.labelDy).toBe(-22);
    const luoyang = view.nodes.find((node) => node.cityId === 'luoyang');
    expect(luoyang?.labelDx).toBe(14);
  });
});
