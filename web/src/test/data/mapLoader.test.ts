import { describe, expect, it } from 'vitest';
import { validateMapData } from '../../data/mapLoader';
import { validateGameData } from '../../data/loader';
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

interface MutableMap {
  id: string;
  projection: {
    lonMin: number;
    lonMax: number;
    latMin: number;
    latMax: number;
    width: number;
    height: number;
    padding?: number;
  };
  cities: Record<string, { lon: number; lat: number; label?: { dx?: number; dy?: number } }>;
  roads: Array<{
    from: string;
    to: string;
    kind: string;
    waypoints?: Array<[number, number]>;
  }>;
  rivers: Array<{ id: string; name: string; points: Array<[number, number]> }>;
}

function cloneMap(): MutableMap {
  return structuredClone(mapJson) as unknown as MutableMap;
}

describe('map.json 校验', () => {
  it('合法地图通过：40 城、全部相邻道路、2 条河流', () => {
    const map = validateMapData(mapJson, data.cities);
    const expectedRoads = data.cities.reduce((sum, city) => sum + city.adjacent.length, 0) / 2;
    expect(Object.keys(map.cities)).toHaveLength(40);
    expect(map.roads).toHaveLength(expectedRoads);
    expect(map.rivers).toHaveLength(2);
  });

  it('城池缺少坐标：报 map.json 与城池 ID', () => {
    const map = cloneMap();
    delete map.cities['taiyuan'];
    expect(() => validateMapData(map, data.cities)).toThrow(/map\.json.*taiyuan/);
  });

  it('坐标节点不存在于 cities.json：报错', () => {
    const map = cloneMap();
    map.cities['ghost'] = { lon: 111, lat: 35 };
    expect(() => validateMapData(map, data.cities)).toThrow(/ghost/);
  });

  it('坐标超出投影范围：schema 报字段路径', () => {
    const map = cloneMap();
    map.cities['taiyuan'] = { lon: 200, lat: 37.87 };
    expect(() => validateMapData(map, data.cities)).toThrow(/cities\.taiyuan\.lon/);
  });

  it('道路连接非相邻城池：报 adjacent 不一致', () => {
    const map = cloneMap();
    map.roads.push({ from: 'taiyuan', to: 'hulao', kind: 'land' });
    expect(() => validateMapData(map, data.cities)).toThrow(/adjacent 不一致/);
  });

  it('替换道路导致缺少相邻道路：报错', () => {
    const map = cloneMap();
    map.roads[0] = { from: 'hulao', to: 'taiyuan', kind: 'land' };
    expect(() => validateMapData(map, data.cities)).toThrow(/adjacent 不一致|缺少道路/);
  });

  it('padding 过大导致绘图区非正：schema 报错', () => {
    const map = cloneMap();
    map.projection.padding = 400;
    expect(() => validateMapData(map, data.cities)).toThrow(/padding/);
  });

  it('道路重复：报错', () => {
    const map = cloneMap();
    const first = map.roads[0] as MutableMap['roads'][number];
    map.roads.push({ ...first });
    expect(() => validateMapData(map, data.cities)).toThrow(/重复/);
  });

  it('道路控制点越界：报错', () => {
    const map = cloneMap();
    const first = map.roads[0] as MutableMap['roads'][number];
    first.waypoints = [[200, 30]];
    expect(() => validateMapData(map, data.cities)).toThrow(/超出投影范围/);
  });

  it('缺少相邻道路：报错', () => {
    const map = cloneMap();
    map.roads.pop();
    expect(() => validateMapData(map, data.cities)).toThrow(/缺少道路/);
  });
});
