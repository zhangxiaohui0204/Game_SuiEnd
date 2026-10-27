/**
 * 应用外壳（P1）：只做数据引导与路由分发。
 * 主菜单负责开新局/继续；GameShell 负责 HUD、导航与地图容器。
 */
import { useEffect } from 'react';
import GameShell from './game/GameShell';
import MainMenu from './menu/MainMenu';
import { useRoute } from './hooks/useRoute';
import { navigate } from './router';
import { useGameStore } from './store/gameStore';

function routeLabel(path: string): string {
  return path === '' ? '#/menu' : `#/${path}`;
}

function NotFound({ path }: { path: string }) {
  return (
    <section className="panel">
      <p className="panel-label">404</p>
      <h2>没有这个页面</h2>
      <p className="muted">路由：{routeLabel(path)}</p>
      <button type="button" className="primary" onClick={() => navigate({ name: 'menu' })}>
        返回主菜单
      </button>
    </section>
  );
}

export default function App() {
  const route = useRoute();
  const bootstrap = useGameStore((state) => state.bootstrap);

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  return (
    <div className="shell">
      {route.name === 'menu' && <MainMenu />}
      {/* #/game 与 #/city/:id 共用同一个 GameShell 实例：写成两个分支会让 React
          在切换时按不同位置卸载/重建整个外壳（P4-07 探针实测 ~250ms 阻塞）。 */}
      {(route.name === 'game' || route.name === 'city') && (
        <GameShell initialCityId={route.name === 'city' ? route.cityId : undefined} />
      )}
      {route.name === 'notFound' && <NotFound path={route.path} />}

      <footer>
        <span>隋末·天下 · P4 内容与打磨</span>
        <span>本地单机 · 不联网 · 不收集数据</span>
        <span>
          路由：
          {route.name === 'menu' && '#/menu'}
          {route.name === 'game' && '#/game'}
          {route.name === 'city' && `#/city/${route.cityId}`}
          {route.name === 'notFound' && routeLabel(route.path)}
        </span>
      </footer>
    </div>
  );
}
