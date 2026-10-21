/** 订阅 Hash 路由；DOM 监听保持在 hook 内，路由解析仍是纯函数。 */
import { useEffect, useState } from 'react';
import { currentRoute, onRouteChange, type Route } from '../router';

export function useRoute(): Route {
  const [route, setRoute] = useState<Route>(currentRoute);
  useEffect(() => onRouteChange(setRoute), []);
  return route;
}
