/**
 * 等距经纬度投影（P1-05）。
 * 纯函数：x 随经度线性增加，y 随纬度增加而减小；padding 为标签预留空间。
 * 首版不做墨卡托等非线性投影，40 城范围内误差可接受。
 */
import type { MapProjection } from '../data/schemas';

export interface Point {
  x: number;
  y: number;
}

export function projectLonLat(projection: MapProjection, lon: number, lat: number): Point {
  const padding = projection.padding ?? 0;
  const width = projection.width - padding * 2;
  const height = projection.height - padding * 2;
  const lonSpan = projection.lonMax - projection.lonMin;
  const latSpan = projection.latMax - projection.latMin;

  return {
    x: padding + ((lon - projection.lonMin) / lonSpan) * width,
    y: padding + ((projection.latMax - lat) / latSpan) * height
  };
}
