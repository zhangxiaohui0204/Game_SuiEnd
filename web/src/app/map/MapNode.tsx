/** 地图城池节点（P1-05）：势力色 + 首个字 + 名称，选中态用外环而不是只改颜色。 */
import type { KeyboardEvent } from 'react';
import type { MapNodeView } from '../../core/map';

interface MapNodeProps {
  node: MapNodeView;
  ownerName: string;
  onSelect: (cityId: string) => void;
  onHover: (cityId: string | null) => void;
}

export function MapNode({ node, ownerName, onSelect, onHover }: MapNodeProps) {
  const handleKeyDown = (event: KeyboardEvent<SVGGElement>): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      onSelect(node.cityId);
    }
  };

  return (
    <g
      className={`map-node${node.selected ? ' selected' : ''}`}
      transform={`translate(${node.x} ${node.y})`}
      role="button"
      tabIndex={0}
      aria-label={`${node.name}，${ownerName}`}
      aria-pressed={node.selected}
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
