/** 主菜单（P1）：显示宿主与数据状态，固定种子开新局或继续当前对局。 */
import { DEFAULT_SEED, useGameStore } from '../store/gameStore';
import { useHostHealth } from '../hooks/useHostHealth';
import { navigate } from '../router';

export default function MainMenu() {
  const { probe, check } = useHostHealth();
  const status = useGameStore((state) => state.status);
  const error = useGameStore((state) => state.error);
  const data = useGameStore((state) => state.data);
  const map = useGameStore((state) => state.map);
  const game = useGameStore((state) => state.game);
  const bootstrap = useGameStore((state) => state.bootstrap);
  const startNewGame = useGameStore((state) => state.startNewGame);

  const ready = status === 'ready' && data !== null;
  const mapNodeCount = map ? Object.keys(map.cities).length : 0;

  const handleStart = (): void => {
    if (startNewGame({ seed: DEFAULT_SEED })) {
      navigate({ name: 'game' });
    }
  };

  return (
    <>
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
            <p className="eyebrow">P1 垂直切片</p>
            <h2>五城起家，先跑通内政与回合。</h2>
            <p className="lede">
              以太原为起点，管理五座城池的粮草、金钱与民心。当前版本已接入城池内政指令与回合结算，
              主地图与城池面板将在后续步骤接入。
            </p>
            <div className="actions">
              <button
                type="button"
                className="primary"
                onClick={handleStart}
                disabled={!ready}
                title={ready ? undefined : '数据尚未加载完成'}
              >
                开始新游戏
              </button>
              {game && (
                <button type="button" className="ghost" onClick={() => navigate({ name: 'game' })}>
                  继续游戏
                </button>
              )}
              <button type="button" className="ghost" onClick={check}>
                重新检查宿主
              </button>
            </div>
            <p className="muted">
              固定种子 {DEFAULT_SEED}：同一局的操作序列可复现，便于回归与调试。
            </p>
          </div>

          <aside className="panel">
            <p className="panel-label">数据与地图</p>
            {status === 'loading' && (
              <p className="muted">正在加载城池、武将、平衡系数与地图数据…</p>
            )}
            {status === 'error' && (
              <>
                <p className="error">{error ?? '数据加载失败'}</p>
                <button type="button" className="ghost" onClick={() => void bootstrap()}>
                  重试加载
                </button>
              </>
            )}
            {ready && data && (
              <dl className="facts">
                <div>
                  <dt>城池</dt>
                  <dd>{data.cities.length}</dd>
                </div>
                <div>
                  <dt>势力</dt>
                  <dd>{data.factions.length}</dd>
                </div>
                <div>
                  <dt>武将</dt>
                  <dd>{data.officers.length}</dd>
                </div>
                <div>
                  <dt>地图节点</dt>
                  <dd>{mapNodeCount}</dd>
                </div>
              </dl>
            )}
            <p className="muted">
              宿主：{probe.state === 'ok' ? `v${probe.data.version}` : '未连接'}
              {probe.state === 'error' && `（${probe.message}）`}
            </p>
          </aside>
        </section>

        <section className="cards" aria-label="当前范围">
          <article className="card">
            <p className="card-index">01</p>
            <h3>五城起点</h3>
            <p>太原、河东、洛阳、虎牢、洺州，三势力十将，617 年正月开局。</p>
          </article>
          <article className="card">
            <p className="card-index">02</p>
            <h3>九条内政</h3>
            <p>开垦、兴商、修城、征兵、练兵、赈济、巡查、兴学、屯田，每城每月一条。</p>
          </article>
          <article className="card">
            <p className="card-index">03</p>
            <h3>确定性回放</h3>
            <p>随机数只来自 GameState.rng；预览与结算同源，固定种子可复现。</p>
          </article>
        </section>
      </main>
    </>
  );
}
