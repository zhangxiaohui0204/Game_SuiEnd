import { useCallback, useEffect, useState } from 'react';
import { currentRoute, onRouteChange, type Route } from './router';

interface HealthPayload {
  app: string;
  status: string;
  version: string;
}

type Probe =
  { state: 'loading' } | { state: 'ok'; data: HealthPayload } | { state: 'error'; message: string };

const modules = [
  { name: '本地宿主', detail: 'C++17 · CivetWeb 1.15 · 回环端口' },
  { name: '前端外壳', detail: 'React 18 · Vite · TypeScript' },
  { name: '规则层', detail: '19 个模块，P1 开始接入' },
  { name: '交互约束', detail: '除命名外，全鼠标操作' }
];

export default function App() {
  const [probe, setProbe] = useState<Probe>({ state: 'loading' });
  const [route, setRoute] = useState<Route>(currentRoute);

  const checkHost = useCallback(async () => {
    setProbe({ state: 'loading' });
    try {
      const response = await fetch('/api/health', { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = (await response.json()) as HealthPayload;
      setProbe({ state: 'ok', data });
    } catch (error) {
      setProbe({
        state: 'error',
        message: error instanceof Error ? error.message : '未知错误'
      });
    }
  }, []);

  useEffect(() => {
    void checkHost();
  }, [checkHost]);

  useEffect(() => onRouteChange(setRoute), []);

  const version = probe.state === 'ok' ? probe.data.version : '0.1.0';

  return (
    <div className="shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">大业十三年 · 617 正月</p>
          <h1>隋末·天下</h1>
        </div>
        <div className={`status status-${probe.state}`}>
          <span className="status-dot" />
          {probe.state === 'loading' && '正在连接宿主'}
          {probe.state === 'ok' && '宿主已连接'}
          {probe.state === 'error' && '宿主未连接'}
        </div>
      </header>

      <main>
        <section className="hero">
          <div>
            <p className="eyebrow">P0 · 工程骨架</p>
            <h2>先让本地宿主、前端外壳与规则层边界站住。</h2>
            <p className="lede">
              当前版本只验证构建、静态服务、健康检查与鼠标优先的界面骨架。
              城池、武将、军事、外交与政策将在 P1–P3 接入。
            </p>
            <div className="actions">
              <button type="button" className="primary" onClick={() => void checkHost()}>
                重新检查宿主
              </button>
              <button type="button" className="ghost" disabled title="P1 接入后开放">
                开始新游戏
              </button>
            </div>
          </div>

          <aside className="panel">
            <p className="panel-label">宿主返回</p>
            {probe.state === 'loading' && <p className="muted">请求 /api/health ...</p>}
            {probe.state === 'ok' && (
              <dl className="facts">
                <div>
                  <dt>app</dt>
                  <dd>{probe.data.app}</dd>
                </div>
                <div>
                  <dt>status</dt>
                  <dd>{probe.data.status}</dd>
                </div>
                <div>
                  <dt>version</dt>
                  <dd>{probe.data.version}</dd>
                </div>
              </dl>
            )}
            {probe.state === 'error' && (
              <p className="error">
                无法访问 /api/health：{probe.message}
                <br />
                请确认通过 C++ 宿主打开，而不是直接双击 index.html。
              </p>
            )}
          </aside>
        </section>

        <section className="cards" aria-label="工程模块">
          {modules.map((item) => (
            <article className="card" key={item.name}>
              <p className="card-index">{String(modules.indexOf(item) + 1).padStart(2, '0')}</p>
              <h3>{item.name}</h3>
              <p>{item.detail}</p>
            </article>
          ))}
        </section>

        <section className="roadmap">
          <div>
            <p className="eyebrow">下一步</p>
            <h2>P1 垂直切片</h2>
          </div>
          <ol>
            <li>5 城、3 势力、10 将的最小状态与回合结算</li>
            <li>地图点击 → 城池内政 → 出征 → 战报 → 读档</li>
            <li>固定种子回放与宿主双平台冒烟</li>
          </ol>
        </section>
      </main>

      <footer>
        <span>隋末·天下 v{version}</span>
        <span>路由：{route.name === 'city' ? `#/city/${route.cityId}` : `#${route.name}`}</span>
        <span>本地单机 · 不联网 · 不收集数据</span>
      </footer>
    </div>
  );
}
