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
  /** 敌军正在向本城行军（P5-03/F3）：叠加红色告警环。 */
  threatened?: boolean;
}

const MARCH_LABELS: Record<MapNodeMarchState, string> = {
  reachable: '可出征',
  blocked: '不可达',
  origin: '出发城',
  target: '已选目标'
};

/** 城名牌尺寸：字号 20px 加 0.08em 字距，单字按 21.6px 估算，另留左右内边距。 */
const LABEL_CHAR_WIDTH = 22;
const LABEL_PLATE_PADDING = 10;

export function MapNodeView({
  node,
  ownerName,
  onSelect,
  onHover,
  marchState,
  threatened = false
}: MapNodeProps) {
  const handleKeyDown = (event: KeyboardEvent<SVGGElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(node.cityId);
    }
  };

  const className = [
    'map-node',
    node.selected ? 'selected' : '',
    marchState ?? '',
    threatened ? 'threatened' : ''
  ]
    .filter((name) => name !== '')
    .join(' ');
  const baseLabel =
    marchState === undefined
      ? `${node.name}，${ownerName}`
      : `${node.name}，${ownerName}，${MARCH_LABELS[marchState]}`;
  const label = threatened ? `${baseLabel}，敌军来袭` : baseLabel;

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
        {threatened && <circle className="map-node-threat-ring" r={28} />}
        {node.selected && <circle className="map-node-ring" r={26} />}
        {marchState !== undefined && <circle className="map-node-march-ring" r={25} />}
        <circle className="map-node-body" r={18} fill={node.color} />
        <text className="map-node-initial" textAnchor="middle" dy="0.35em">
          {ownerName.charAt(0)}
        </text>
      </g>
      {/* 浅色底图下给城名垫一块半透明深色牌，保证文字对比度，同时不遮挡底图。 */}
      <rect
        className="map-node-label-plate"
        x={node.labelDx - (node.name.length * LABEL_CHAR_WIDTH + LABEL_PLATE_PADDING) / 2}
        y={node.labelDy - 17}
        width={node.name.length * LABEL_CHAR_WIDTH + LABEL_PLATE_PADDING}
        height={24}
        rx={4}
      />
      <text className="map-node-label" x={node.labelDx} y={node.labelDy} textAnchor="middle">
        {node.name}
      </text>
    </g>
  );
}

/** 节点层用 memo 包裹（P4-07）：props 引用稳定时跳过重渲染，避免无关状态变更逐个重绘 40 城。 */
export const MapNode = memo(MapNodeView);
