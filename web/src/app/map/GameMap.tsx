/**
 * 主地图（P1-05）：纯 SVG 分层渲染，数据来自 map.json + GameState。
 * 图层：地形底纹 → 河流 → 道路 → 城池节点；选中态、悬停信息与图层开关都在这里。
 * P3-03 增加出征目标模式：可达高亮、不可达灰显、路线预览线，右键退出。
 * 缩放/小地图留到 P3/P4，当前 viewBox 固定 1200×800。
 */
import { useMemo, useState } from 'react';
import type { MapData } from '../../data/schemas';
import type { GameState } from '../../core/types';
import type { MarchTargetOption } from '../../core/military';
import { buildMapView } from '../../core/map';
import { formatNumber, formatWan } from '../format';
import { MapNode, type MapNodeMarchState } from './MapNode';

/** 目标模式下地图所需的最小状态；由 GameShell 计算，地图本身不读规则。 */
export interface MarchMapConfig {
  originCityId: string;
  targetCityId: string | null;
  routeCityIds: readonly string[];
  targets: readonly MarchTargetOption[];
  onPickTarget: (cityId: string) => void;
  onCancel: () => void;
}

interface GameMapProps {
  game: GameState;
  map: MapData;
  selectedCityId: string | null;
  onSelectCity: (cityId: string) => void;
  march?: MarchMapConfig | null;
}

export default function GameMap({
  game,
  map,
  selectedCityId,
  onSelectCity,
  march = null
}: GameMapProps) {
  const view = useMemo(() => buildMapView(game, map, selectedCityId), [game, map, selectedCityId]);
  const [hoveredCityId, setHoveredCityId] = useState<string | null>(null);
  const [showRoads, setShowRoads] = useState(true);
  const [showRivers, setShowRivers] = useState(true);

  const targetById = useMemo(
    () => new Map((march?.targets ?? []).map((target) => [target.cityId, target])),
    [march]
  );
  const nodeById = useMemo(
    () => new Map(view.nodes.map((node) => [node.cityId, node])),
    [view.nodes]
  );

  // 行军路线折线：只连城池节点中心，不预测地形绕行。
  const routePath = useMemo(() => {
    if (march === null || march.routeCityIds.length < 2) {
      return null;
    }
    const points = march.routeCityIds
      .map((cityId) => nodeById.get(cityId))
      .filter((node): node is NonNullable<typeof node> => node !== undefined);
    if (points.length < 2) {
      return null;
    }
    return points.map((node, index) => `${index === 0 ? 'M' : 'L'} ${node.x} ${node.y}`).join(' ');
  }, [march, nodeById]);

  const marchStateOf = (cityId: string): MapNodeMarchState | undefined => {
    if (march === null) {
      return undefined;
    }
    if (cityId === march.originCityId) {
      return 'origin';
    }
    if (cityId === march.targetCityId) {
      return 'target';
    }
    return targetById.get(cityId)?.reachable === true ? 'reachable' : 'blocked';
  };

  const handleNodeSelect = (cityId: string): void => {
    if (march === null) {
      onSelectCity(cityId);
      return;
    }
    // 目标模式只接受可达城池；灰显城池点击无效，原因在悬停提示中展示。
    if (targetById.get(cityId)?.reachable === true) {
      march.onPickTarget(cityId);
    }
  };

  const projection = map.projection;
  const hoveredNode = hoveredCityId
    ? view.nodes.find((node) => node.cityId === hoveredCityId)
    : undefined;
  const hoveredCity = hoveredCityId ? game.cities[hoveredCityId] : undefined;
  const hoveredFaction = hoveredNode ? game.factions[hoveredNode.factionId] : undefined;
  const hoveredGovernor = hoveredCity?.governorId
    ? game.officers[hoveredCity.governorId]
    : undefined;
  const hoveredMarch = hoveredCityId !== null ? targetById.get(hoveredCityId) : undefined;

  return (
    <div
      className="map-canvas"
      style={{ aspectRatio: `${projection.width} / ${projection.height}` }}
      onContextMenu={(event) => {
        if (march === null) {
          return;
        }
        event.preventDefault();
        march.onCancel();
      }}
    >
      <svg
        className="map-svg"
        viewBox={`0 0 ${projection.width} ${projection.height}`}
        role="group"
        aria-label="主地图"
      >
        <title>隋末天下主地图</title>
        <defs>
          <pattern id="map-grid" width="48" height="48" patternUnits="userSpaceOnUse">
            <path className="map-grid-line" d="M 48 0 L 0 0 0 48" fill="none" />
          </pattern>
          <radialGradient id="map-vignette" cx="50%" cy="45%" r="65%">
            <stop offset="0%" stopColor="#241f18" />
            <stop offset="100%" stopColor="#14110d" />
          </radialGradient>
        </defs>

        <rect width={projection.width} height={projection.height} fill="url(#map-vignette)" />
        <rect
          width={projection.width}
          height={projection.height}
          fill="url(#map-grid)"
          opacity={0.55}
        />

        {showRivers && (
          <g className="map-rivers" aria-hidden="true">
            {view.rivers.map((river) => (
              <path key={river.id} className="map-river" d={river.path} />
            ))}
          </g>
        )}

        {showRoads && (
          <g className="map-roads" aria-hidden="true">
            {view.roads.map((road) => (
              <path key={road.id} className={`map-road map-road-${road.kind}`} d={road.path} />
            ))}
          </g>
        )}

        {routePath !== null && (
          <g className="map-march-layer" aria-hidden="true">
            <path className="map-march-route" d={routePath} />
          </g>
        )}

        <g className="map-nodes">
          {view.nodes.map((node) => (
            <MapNode
              key={node.cityId}
              node={node}
              ownerName={game.factions[node.factionId]?.name ?? '中立'}
              marchState={marchStateOf(node.cityId)}
              onSelect={handleNodeSelect}
              onHover={setHoveredCityId}
            />
          ))}
        </g>
      </svg>

      <div className="map-toolbar" role="group" aria-label="地图图层">
        <button
          type="button"
          aria-pressed={showRoads}
          className={showRoads ? 'active' : undefined}
          onClick={() => setShowRoads((shown) => !shown)}
        >
          道路
        </button>
        <button
          type="button"
          aria-pressed={showRivers}
          className={showRivers ? 'active' : undefined}
          onClick={() => setShowRivers((shown) => !shown)}
        >
          河流
        </button>
      </div>

      <ul className="map-legend" aria-label="势力图例">
        {Object.values(game.factions).map((faction) => (
          <li className="legend-item" key={faction.id}>
            <span className="legend-dot" style={{ background: faction.color }} />
            {faction.name}
          </li>
        ))}
      </ul>

      {hoveredNode && hoveredCity && (
        <div
          className="map-tooltip"
          role="tooltip"
          style={{
            // 40 城接入后边缘节点也不能把 tooltip 顶出画布。
            left: `clamp(110px, ${(hoveredNode.x / projection.width) * 100}%, calc(100% - 110px))`,
            top: `clamp(110px, ${(hoveredNode.y / projection.height) * 100}%, 100%)`
          }}
        >
          <strong>
            {hoveredNode.name} · {hoveredFaction?.name ?? '中立'}
          </strong>
          <span>太守：{hoveredGovernor?.name ?? '空缺'}</span>
          <span>
            人口 {formatWan(hoveredCity.population)} · 驻军 {formatNumber(hoveredCity.garrison)}
          </span>
          <span>
            城防 {hoveredCity.defense} · 民心 {hoveredCity.morale} · 治安 {hoveredCity.order}
          </span>
          {hoveredMarch !== undefined && (
            <span className={hoveredMarch.reachable ? 'march-tooltip' : 'march-tooltip blocked'}>
              {hoveredMarch.reachable
                ? `路程 ${hoveredMarch.etaMonths} 月 · 驻军 ${formatNumber(hoveredCity.garrison)}`
                : `不可达：${hoveredMarch.reason ?? '无法通行'}`}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
