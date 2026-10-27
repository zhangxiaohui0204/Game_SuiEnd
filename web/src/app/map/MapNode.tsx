/**
 * 地图城池节点（P1-05）：势力色 + 首个字 + 名称，选中态用外环而不是只改颜色。
 * P3-03 增加出征目标模式的状态：可达、灰显、出发城与已选目标均用不同外环/透明度区分。
 */
import { memo, type KeyboardEvent } from 'react';
import type { MapNodeView } from '../../core/map';

export type MapNodeMarchState = 'reachable' | 'blocked' | 'origin' | 'target';

interface MapNodeProps {
  node: MapNodeView;
  ownerName: string;
  onSelect: (cityId: string) => void;
  onHover: (cityId: string | null) => void;
  /** 目标模式下的节点状态；未进入目标模式时不传。 */
  marchState?: MapNodeMarchState;
}

const MARCH_LABELS: Record<MapNodeMarchState, string> = {
  reachable: '可出征',
  blocked: '不可达',
  origin: '出发城',
  target: '已选目标'
};

export function MapNodeView({ node, ownerName, onSelect, onHover, marchState }: MapNodeProps) {
  const handleKeyDown = (event: KeyboardEvent<SVGGElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(node.cityId);
    }
  };

  const className = ['map-node', node.selected ? 'selected' : '', marchState ?? '']
    .filter((name) => name !== '')
    .join(' ');
  const label =
    marchState === undefined
      ? `${node.name}，${ownerName}`
      : `${node.name}，${ownerName}，${MARCH_LABELS[marchState]}`;

  return (
    <g
      className={className}
      transform={`translate(${node.x} ${node.y})`}
      role="button"
      tabIndex={0}
      aria-label={label}
      aria-pressed={node.selected}
      aria-disabled={marchState === 'blocked' ? true : undefined}
      onClick={() => onSelect(node.cityId)}
      onKeyDown={handleKeyDown}
      onMouseEnter={() => onHover(node.cityId)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(node.cityId)}
      onBlur={() => onHover(null)}
    >
      <circle className="map-node-hit" r={32} />
      <g className="map-node-inner">
        {node.selected && <circle className="map-node-ring" r={26} />}
        {marchState !== undefined && <circle className="map-node-march-ring" r={25} />}
        <circle className="map-node-body" r={18} fill={node.color} />
        <text className="map-node-initial" textAnchor="middle" dy="0.35em">
          {ownerName.charAt(0)}
        </text>
      </g>
      <text className="map-node-label" x={node.labelDx} y={node.labelDy} textAnchor="middle">
        {node.name}
      </text>
    </g>
  );
}

/** 节点层用 memo 包裹（P4-07）：props 引用稳定时跳过重渲染，避免无关状态变更逐个重绘 40 城。 */
export const MapNode = memo(MapNodeView);
