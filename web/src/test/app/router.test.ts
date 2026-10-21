import { describe, expect, it } from 'vitest';
import { parseHash, routeToHash } from '../../app/router';

describe('parseHash', () => {
  it('空 hash、#、#/ 与 #/menu 均解析为主菜单', () => {
    expect(parseHash('')).toEqual({ name: 'menu' });
    expect(parseHash('#')).toEqual({ name: 'menu' });
    expect(parseHash('#/')).toEqual({ name: 'menu' });
    expect(parseHash('#/menu')).toEqual({ name: 'menu' });
  });

  it('#/game 解析为游戏路由', () => {
    expect(parseHash('#/game')).toEqual({ name: 'game' });
  });

  it('已知路由容忍尾斜杠', () => {
    expect(parseHash('#/menu/')).toEqual({ name: 'menu' });
    expect(parseHash('#/game/')).toEqual({ name: 'game' });
    expect(parseHash('#/city/luoyang/')).toEqual({ name: 'city', cityId: 'luoyang' });
  });

  it('非法百分号编码不抛异常，按 notFound 处理', () => {
    expect(parseHash('#/city/%E0%A4%A')).toEqual({
      name: 'notFound',
      path: 'city/%E0%A4%A'
    });
  });

  it('#/city/luoyang 解析为城池路由', () => {
    expect(parseHash('#/city/luoyang')).toEqual({ name: 'city', cityId: 'luoyang' });
  });

  it('#/city/ 缺少城池 ID 时解析为 notFound', () => {
    expect(parseHash('#/city/')).toEqual({ name: 'notFound', path: 'city/' });
  });

  it('未知路径解析为 notFound 并保留路径', () => {
    expect(parseHash('#/foo/bar')).toEqual({ name: 'notFound', path: 'foo/bar' });
  });

  it('URL 编码的城池 ID 会被解码', () => {
    expect(parseHash('#/city/hu%20lao')).toEqual({ name: 'city', cityId: 'hu lao' });
  });
});

describe('routeToHash', () => {
  it('menu 生成 #/menu，game 生成 #/game', () => {
    expect(routeToHash({ name: 'menu' })).toBe('#/menu');
    expect(routeToHash({ name: 'game' })).toBe('#/game');
  });

  it('city 路由生成 #/city/<id>，空格被编码', () => {
    expect(routeToHash({ name: 'city', cityId: 'hu lao' })).toBe('#/city/hu%20lao');
  });

  it('notFound 无法生成 hash（返回 null）', () => {
    expect(routeToHash({ name: 'notFound', path: 'foo/bar' })).toBeNull();
  });
});

describe('parseHash 与 routeToHash 往返', () => {
  it('menu / game / city 路由往返一致', () => {
    const routes = [
      { name: 'menu' },
      { name: 'game' },
      { name: 'city', cityId: 'luoyang' }
    ] as const;
    for (const route of routes) {
      expect(parseHash(routeToHash(route)!)).toEqual(route);
    }
  });
});
