/**
 * Hash 路由（01-architecture §6：首版使用 #/city/xxx 形式，静态托管无需 fallback）。
 * 纯函数 parseHash / routeToHash 可在 Node 中测试；DOM 相关包装保持极薄。
 */

export type Route =
  { name: 'home' } | { name: 'city'; cityId: string } | { name: 'notFound'; path: string };

/** 解析 location.hash 形式的字符串（含或不含 # 前缀均可）。 */
export function parseHash(hash: string): Route {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  const path = raw.startsWith('/') ? raw.slice(1) : raw;

  if (path === '') {
    return { name: 'home' };
  }

  const segments = path.split('/');
  if (segments[0] === 'city' && segments[1] !== undefined && segments[1] !== '') {
    return { name: 'city', cityId: decodeURIComponent(segments[1]) };
  }

  return { name: 'notFound', path };
}

/** 将路由转回 hash；notFound 是解析产物，不对应可导航地址，返回 null。 */
export function routeToHash(route: Route): string | null {
  switch (route.name) {
    case 'home':
      return '#/';
    case 'city':
      return `#/city/${encodeURIComponent(route.cityId)}`;
    case 'notFound':
      return null;
  }
}

/** 读取当前路由（仅浏览器环境使用）。 */
export function currentRoute(): Route {
  return parseHash(window.location.hash);
}

/** 导航到目标路由（仅浏览器环境使用）。 */
export function navigate(route: Route): void {
  const hash = routeToHash(route);
  if (hash !== null) {
    window.location.hash = hash;
  }
}

/** 订阅路由变化，返回取消订阅函数（仅浏览器环境使用）。 */
export function onRouteChange(callback: (route: Route) => void): () => void {
  const handler = (): void => callback(currentRoute());
  window.addEventListener('hashchange', handler);
  return () => window.removeEventListener('hashchange', handler);
}
