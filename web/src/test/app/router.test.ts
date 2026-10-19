import { describe, expect, it } from 'vitest';
import { parseHash, routeToHash } from '../../app/router';

describe('parseHash', () => {
  it('空 hash 与 # 与 #/ 均解析为 home', () => {
    expect(parseHash('')).toEqual({ name: 'home' });
    expect(parseHash('#')).toEqual({ name: 'home' });
    expect(parseHash('#/')).toEqual({ name: 'home' });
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
  it('home 生成 #/', () => {
    expect(routeToHash({ name: 'home' })).toBe('#/');
  });

  it('city 路由生成 #/city/<id>，空格被编码', () => {
    expect(routeToHash({ name: 'city', cityId: 'hu lao' })).toBe('#/city/hu%20lao');
  });

  it('notFound 无法生成 hash（返回 null）', () => {
    expect(routeToHash({ name: 'notFound', path: 'foo/bar' })).toBeNull();
  });
});

describe('parseHash 与 routeToHash 往返', () => {
  it('city 路由往返一致', () => {
    const route = { name: 'city', cityId: 'luoyang' } as const;
    expect(parseHash(routeToHash(route)!)).toEqual(route);
  });
});
