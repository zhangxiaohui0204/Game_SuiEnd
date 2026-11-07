/**
 * 地图静态图层（P4-07）：底纹、网格、河流、道路四层。
 * 只依赖地图路径数据与两个图层开关，不接收 GameState；
 * 配合 React.memo，使与地图无关的状态变更不再触发静态层重渲染。
 */
import { memo } from 'react';
import type { MapRiverView, MapRoadView } from '../../core/map';

interface MapStaticLayersProps {
  rivers: readonly MapRiverView[];
  roads: readonly MapRoadView[];
  showRivers: boolean;
  showRoads: boolean;
}

export function MapStaticLayersView({
  rivers,
  roads,
  showRivers,
  showRoads
}: MapStaticLayersProps) {
  return (
    <>
      <defs>
        <pattern id="map-grid" width="48" height="48" patternUnits="userSpaceOnUse">
          <path className="map-grid-line" d="M 48 0 L 0 0 0 48" fill="none" />
        </pattern>
        {/* 底图整体压一层薄暗，边缘更重，既保留水彩质感又避免浅色天空过亮。 */}
        <radialGradient id="map-vignette" cx="50%" cy="45%" r="65%">
          <stop offset="0%" stopColor="#241f18" stopOpacity={0.14} />
          <stop offset="100%" stopColor="#14110d" stopOpacity={0.42} />
        </radialGradient>
      </defs>

      <rect width="100%" height="100%" fill="url(#map-vignette)" />
      <rect width="100%" height="100%" fill="url(#map-grid)" opacity={0.55} />

      {showRivers && (
        <g className="map-rivers" aria-hidden="true">
          {rivers.map((river) => (
            <path key={river.id} className="map-river" d={river.path} />
          ))}
        </g>
      )}

      {showRoads && (
        <g className="map-roads" aria-hidden="true">
          {roads.map((road) => (
            <path key={road.id} className={`map-road map-road-${road.kind}`} d={road.path} />
          ))}
        </g>
      )}
    </>
  );
}

const MapStaticLayers = memo(MapStaticLayersView);

export default MapStaticLayers;
