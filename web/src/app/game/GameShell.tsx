/**
 * 游戏外壳（P1）：HUD、左侧导航、SVG 主地图与选中详情。
 * 城池面板（P1-06）会在同一外壳内把右侧详情升级为抽屉。
 */
import { useEffect } from 'react';
import { seasonOfMonth, type Season } from '../../core/economy';
import { turnIndex } from '../../core/log';
import { formatNumber, formatWan } from '../format';
import GameMap from '../map/GameMap';
import { navigate } from '../router';
import { useGameStore } from '../store/gameStore';

const NAV_ITEMS = ['地图', '内政', '人事', '军务', '外交', '朝政', '图鉴'] as const;

const SEASON_LABELS: Record<Season, string> = {
  spring: '春',
  summer: '夏',
  autumn: '秋',
  winter: '冬'
};

interface GameShellProps {
  initialCityId?: string;
}

export default function GameShell({ initialCityId }: GameShellProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const map = useGameStore((state) => state.map);
  const ui = useGameStore((state) => state.ui);
  const selectCity = useGameStore((state) => state.selectCity);
  const closeCityPanel = useGameStore((state) => state.closeCityPanel);
  const leaveGame = useGameStore((state) => state.leaveGame);

  // 路由是选中态的深链入口：进入 #/city/:id 打开详情，回到 #/game 关闭详情。
  useEffect(() => {
    if (initialCityId) {
      selectCity(initialCityId);
      return;
    }
    if (useGameStore.getState().ui.selectedCityId !== null) {
      closeCityPanel();
    }
  }, [initialCityId, selectCity, closeCityPanel]);

  if (!game || !data) {
    return (
      <section className="panel">
        <p className="panel-label">尚未开始</p>
        <h2>还没有进行中的对局</h2>
        <p className="muted">请先回到主菜单开始新游戏；P1-10c 接入选槽后可直接读档。</p>
        <button type="button" className="primary" onClick={() => navigate({ name: 'menu' })}>
          返回主菜单
        </button>
      </section>
    );
  }

  const faction = game.factions[game.playerFactionId];
  const ruler = faction ? game.officers[faction.rulerId] : undefined;
  const ownedCities = Object.values(game.cities).filter(
    (city) => city.factionId === game.playerFactionId
  );
  const totals = ownedCities.reduce(
    (sum, city) => ({
      gold: sum.gold + city.gold,
      food: sum.food + city.food,
      population: sum.population + city.population,
      garrison: sum.garrison + city.garrison
    }),
    { gold: 0, food: 0, population: 0, garrison: 0 }
  );

  const selectedCity = ui.selectedCityId ? game.cities[ui.selectedCityId] : undefined;
  const lastLog = game.log.length > 0 ? game.log[game.log.length - 1] : undefined;

  const handleLeave = (): void => {
    leaveGame();
    navigate({ name: 'menu' });
  };

  const handleSelectCity = (cityId: string): void => {
    selectCity(cityId);
    navigate({ name: 'city', cityId });
  };

  const handleCloseCity = (): void => {
    closeCityPanel();
    navigate({ name: 'game' });
  };

  return (
    <>
      <header className="game-hud">
        <div className="hud-block">
          <span className="hud-label">势力</span>
          <strong>
            {faction?.name ?? '—'} · {ruler?.name ?? '—'}
          </strong>
        </div>
        <div className="hud-block">
          <span className="hud-label">时间</span>
          <strong>
            {game.date.year} 年 {game.date.month} 月 ·{' '}
            {SEASON_LABELS[seasonOfMonth(game.date.month)]}
          </strong>
          <span className="hud-sub">第 {turnIndex(game.date)} 回合</span>
        </div>
        <dl className="hud-resources">
          <div>
            <dt>金</dt>
            <dd>{formatNumber(totals.gold)}</dd>
          </div>
          <div>
            <dt>粮</dt>
            <dd>{formatNumber(totals.food)}</dd>
          </div>
          <div>
            <dt>人口</dt>
            <dd>{formatWan(totals.population)}</dd>
          </div>
          <div>
            <dt>兵力</dt>
            <dd>{formatNumber(totals.garrison)}</dd>
          </div>
        </dl>
        <div className="hud-actions">
          <button type="button" className="ghost" onClick={handleLeave}>
            返回主菜单
          </button>
          <button type="button" className="primary" disabled title="结束回合检查清单在 P1-07 接入">
            结束回合
          </button>
        </div>
      </header>

      <div className="game-body">
        <nav className="game-nav" aria-label="主导航">
          {NAV_ITEMS.map((item, index) => (
            <button
              key={item}
              type="button"
              className={index === 0 ? 'active' : undefined}
              disabled={index !== 0}
              title={index === 0 ? undefined : 'P1–P3 逐步接入'}
            >
              {item}
            </button>
          ))}
        </nav>

        <main className="game-main">
          <section className="map-stage" aria-label="主地图面板">
            <div className="map-stage-head">
              <div>
                <p className="eyebrow">主地图</p>
                <p className="muted">
                  点击城池查看详情，悬停查看人口、驻军与城防；道路与河流图层可在右上角切换。
                </p>
              </div>
              <span className="chip">
                {data.cities.length} 城 · {data.factions.length} 势力
              </span>
            </div>

            {map ? (
              <GameMap
                game={game}
                map={map}
                selectedCityId={ui.selectedCityId}
                onSelectCity={handleSelectCity}
              />
            ) : (
              <p className="muted">地图数据未加载。</p>
            )}
          </section>

          <aside className="city-detail">
            {selectedCity ? (
              <>
                <p className="panel-label">城池详情</p>
                <h2 className="city-detail-title">{selectedCity.name}</h2>
                <dl className="facts">
                  <div>
                    <dt>所属</dt>
                    <dd>{game.factions[selectedCity.factionId]?.name ?? '中立'}</dd>
                  </div>
                  <div>
                    <dt>人口</dt>
                    <dd>{formatWan(selectedCity.population)}</dd>
                  </div>
                  <div>
                    <dt>民心 / 治安</dt>
                    <dd>
                      {selectedCity.morale} / {selectedCity.order}
                    </dd>
                  </div>
                  <div>
                    <dt>农业 / 商业</dt>
                    <dd>
                      {selectedCity.agriculture} / {selectedCity.commerce}
                    </dd>
                  </div>
                  <div>
                    <dt>城防 / 文化</dt>
                    <dd>
                      {selectedCity.defense} / {selectedCity.culture}
                    </dd>
                  </div>
                  <div>
                    <dt>驻军 / 训练</dt>
                    <dd>
                      {formatNumber(selectedCity.garrison)} / {selectedCity.training}
                    </dd>
                  </div>
                  <div>
                    <dt>粮 / 金</dt>
                    <dd>
                      {formatNumber(selectedCity.food)} / {formatNumber(selectedCity.gold)}
                    </dd>
                  </div>
                </dl>
                <button type="button" className="ghost" onClick={handleCloseCity}>
                  关闭详情
                </button>
                <p className="muted">五页签、指令卡与预览确认弹窗在 P1-06 接入。</p>
              </>
            ) : (
              <>
                <p className="panel-label">城池详情</p>
                <p className="muted">
                  点击左侧城池查看详情。选中状态由 store 的 ui.selectedCityId 驱动。
                </p>
              </>
            )}
          </aside>
        </main>
      </div>

      <footer className="game-log">
        <span className="hud-label">日志</span>
        <span>{lastLog ? lastLog.text : '本月尚无记录'}</span>
        <span className="hud-sub">已载入 {Object.keys(game.cities).length} 城</span>
      </footer>
    </>
  );
}
