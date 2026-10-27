/**
 * 地图视图选择器（P1-05）：只读派生，不写状态、不依赖 React/DOM。
 * 势力色来自 GameState.cities[].factionId，地图数据本身不含政治信息。
 */
import type { MapData, MapRoad } from '../data/schemas';
import { projectLonLat, type Point } from './geo';
import type { GameState } from './types';

const DEFAULT_COLOR = '#7a7a7a';

export interface MapNodeView {
  cityId: string;
  name: string;
  factionId: string;
  color: string;
  x: number;
  y: number;
  labelDx: number;
  labelDy: number;
  selected: boolean;
}

export interface MapRoadView {
  id: string;
  from: string;
  to: string;
  kind: MapRoad['kind'];
  path: string;
}

export interface MapRiverView {
  id: string;
  name: string;
  path: string;
}

/** 静态图层（道路 + 河流）：只依赖地图数据，与 GameState 无关。 */
export interface MapStaticLayersView {
  roads: MapRoadView[];
  rivers: MapRiverView[];
}

export interface MapView extends MapStaticLayersView {
  nodes: MapNodeView[];
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

/** 折线转 SVG path；坐标保留 1 位小数，减少 DOM 体积。 */
function toPath(points: Point[]): string {
  const first = points[0];
  if (!first) {
    return '';
  }
  const head = `M ${round1(first.x)} ${round1(first.y)}`;
  return [head, ...points.slice(1).map((point) => `L ${round1(point.x)} ${round1(point.y)}`)].join(
    ' '
  );
}

/**
 * 组装地图**节点层**：依赖 GameState 的城池归属/名称与势力色，以及选中城池。
 * 与静态层分开，便于 UI 只在归属/名称/选中态变化时重建节点数组（P4-07）。
 */
export function buildMapNodes(
  state: GameState,
  map: MapData,
  selectedCityId: string | null = null
): MapNodeView[] {
  const nodes: MapNodeView[] = [];
  for (const [cityId, node] of Object.entries(map.cities)) {
    const city = state.cities[cityId];
    if (!city) {
      continue;
    }
    const point = projectLonLat(map.projection, node.lon, node.lat);
    const faction = state.factions[city.factionId];
    nodes.push({
      cityId,
      name: city.name,
      factionId: city.factionId,
      color: faction?.color ?? DEFAULT_COLOR,
      x: round1(point.x),
      y: round1(point.y),
      labelDx: node.label?.dx ?? 0,
      labelDy: node.label?.dy ?? -20,
      selected: cityId === selectedCityId
    });
  }
  return nodes;
}

/** 组装地图**静态图层**（道路 + 河流）：只依赖 map，不读 GameState。 */
export function buildMapStaticLayers(map: MapData): MapStaticLayersView {
  const roads: MapRoadView[] = [];
  for (const road of map.roads) {
    const from = map.cities[road.from];
    const to = map.cities[road.to];
    if (!from || !to) {
      continue;
    }
    const points = [
      projectLonLat(map.projection, from.lon, from.lat),
      ...(road.waypoints ?? []).map(([lon, lat]) => projectLonLat(map.projection, lon, lat)),
      projectLonLat(map.projection, to.lon, to.lat)
    ];
    roads.push({
      id: `${road.from}|${road.to}`,
      from: road.from,
      to: road.to,
      kind: road.kind,
      path: toPath(points)
    });
  }

  const rivers: MapRiverView[] = (map.rivers ?? []).map((river) => ({
    id: river.id,
    name: river.name,
    path: toPath(river.points.map(([lon, lat]) => projectLonLat(map.projection, lon, lat)))
  }));

  return { roads, rivers };
}

/** 组装地图渲染所需的节点、道路与河流；缺失的城池节点会被跳过（校验阶段已保证存在）。 */
export function buildMapView(
  state: GameState,
  map: MapData,
  selectedCityId: string | null = null
): MapView {
  return {
    nodes: buildMapNodes(state, map, selectedCityId),
    ...buildMapStaticLayers(map)
  };
}
