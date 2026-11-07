/**
 * 主地图（P1-05）：纯 SVG 分层渲染，数据来自 map.json + GameState。
 * 图层：地形底纹 → 河流 → 道路 → 城池节点；选中态、悬停信息与图层开关都在这里。
 * P3-03 增加出征目标模式：可达高亮、不可达灰显、路线预览线，右键退出。
 * 缩放/小地图留到 P3/P4，当前 viewBox 固定 1200×800。
 */
import { useCallback, useMemo, useState } from 'react';
import type { MapData } from '../../data/schemas';
import type { GameState } from '../../core/types';
import type { MarchTargetOption } from '../../core/military';
import { buildMapNodes, buildMapStaticLayers } from '../../core/map';
import { formatNumber, formatWan } from '../format';
import { useBackgroundUrl } from '../background/useBackgroundUrl';
import MapStaticLayers from './MapStaticLayers';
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
  /** 敌军来袭的目标城（P5-03/F3）：只做红色告警环，不进入规则。 */
  threatCityIds?: readonly string[];
}

export default function GameMap({
  game,
  map,
  selectedCityId,
  onSelectCity,
  march = null,
  threatCityIds = []
}: GameMapProps) {
  // 当前场景背景图：直接从背景层订阅，不再由 GameShell 逐层透传 prop。
  const backgroundUrl = useBackgroundUrl();
  const threatCities = useMemo(() => new Set(threatCityIds), [threatCityIds]);
  // 静态层只依赖 map：状态变化时引用不变，配合 MapStaticLayers 的 memo 不再重渲染。
  const staticLayers = useMemo(() => buildMapStaticLayers(map), [map]);

  // 节点层的“语义签名”：只跟城池归属 + 名称 + 势力色 + 选中城 + 地图有关。
  // 用它当依赖，flags/log/date/relations 等与地图无关的状态变更不会重建 nodes 数组。
  const nodesSignature = useMemo(
    () =>
      [
        Object.keys(game.cities)
          .sort()
          .map((cityId) => {
            const city = game.cities[cityId];
            return `${cityId}:${city.factionId}:${city.name}`;
          })
          .join('|'),
        Object.keys(game.factions)
          .sort()
          .map((factionId) => `${factionId}:${game.factions[factionId].color}`)
          .join('|'),
        selectedCityId ?? ''
      ].join('#'),
    [game.cities, game.factions, selectedCityId]
  );
  const nodes = useMemo(() => buildMapNodes(game, map, selectedCityId), [nodesSignature, map]);

  const [hoveredCityId, setHoveredCityId] = useState<string | null>(null);
  const [showRoads, setShowRoads] = useState(true);
  const [showRivers, setShowRivers] = useState(true);

  const targetById = useMemo(
    () => new Map((march?.targets ?? []).map((target) => [target.cityId, target])),
    [march]
  );
  const nodeById = useMemo(() => new Map(nodes.map((node) => [node.cityId, node])), [nodes]);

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

  // 用 useCallback 固定引用：否则每次渲染都是新函数，会击穿 MapNode 的 memo。
  const handleNodeSelect = useCallback(
    (cityId: string): void => {
      if (march === null) {
        onSelectCity(cityId);
        return;
      }
      // 目标模式只接受可达城池；灰显城池点击无效，原因在悬停提示中展示。
      if (targetById.get(cityId)?.reachable === true) {
        march.onPickTarget(cityId);
      }
    },
    [march, onSelectCity, targetById]
  );

  const projection = map.projection;
  const hoveredNode = hoveredCityId
    ? nodes.find((node) => node.cityId === hoveredCityId)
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
      {backgroundUrl !== null && (
        <img className="map-background-image" src={backgroundUrl} alt="" aria-hidden="true" />
      )}
      <svg
        className="map-svg"
        viewBox={`0 0 ${projection.width} ${projection.height}`}
        role="group"
        aria-label="主地图"
      >
        <title>隋末天下主地图</title>

        <MapStaticLayers
          rivers={staticLayers.rivers}
          roads={staticLayers.roads}
          showRivers={showRivers}
          showRoads={showRoads}
        />

        {routePath !== null && (
          <g className="map-march-layer" aria-hidden="true">
            <path className="map-march-route" d={routePath} />
          </g>
        )}

        <g className="map-nodes">
          {nodes.map((node) => (
            <MapNode
              key={node.cityId}
              node={node}
              ownerName={game.factions[node.factionId]?.name ?? '中立'}
              marchState={marchStateOf(node.cityId)}
              threatened={threatCities.has(node.cityId)}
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
          {threatCities.has(hoveredNode.cityId) && (
            <span className="threat-tooltip">⚠ 敌军正在向此城行军</span>
          )}
        </div>
      )}
    </div>
  );
}
