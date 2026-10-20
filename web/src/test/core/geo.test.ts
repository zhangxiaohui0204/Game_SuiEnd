import { describe, expect, it } from 'vitest';
import { projectLonLat } from '../../core/geo';
import mapJson from '../../../public/data/map.json';

const projection = mapJson.projection;

describe('经纬度投影', () => {
  it('投影窗口左上角与右下角落在 padding 上', () => {
    expect(projectLonLat(projection, projection.lonMin, projection.latMax)).toEqual({
      x: 60,
      y: 60
    });
    expect(projectLonLat(projection, projection.lonMax, projection.latMin)).toEqual({
      x: 1140,
      y: 740
    });
  });

  it('投影范围中心落在视口中心', () => {
    const centerLon = (projection.lonMin + projection.lonMax) / 2;
    const centerLat = (projection.latMin + projection.latMax) / 2;
    expect(projectLonLat(projection, centerLon, centerLat)).toEqual({ x: 600, y: 400 });
  });

  it('经度越大 x 越大，纬度越高 y 越小', () => {
    const west = projectLonLat(projection, 110, 36);
    const east = projectLonLat(projection, 118, 36);
    expect(east.x).toBeGreaterThan(west.x);

    const south = projectLonLat(projection, 114, 33);
    const north = projectLonLat(projection, 114, 39);
    expect(north.y).toBeLessThan(south.y);
  });
});
