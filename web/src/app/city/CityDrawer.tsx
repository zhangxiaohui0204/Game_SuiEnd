/**
 * 城池抽屉（P1-06）：右侧抽屉 + 五页签。
 * 地图保持可见；城池归属、太守与属性全部从 GameState 派生，本组件不持有规则状态。
 * 内政页的指令交互在 DomesticPanel 中，写入口仍是 store.dispatch。
 * 头部「切换城池」只发 onSelectCity，选中态与 hash 路由由 GameShell 一并更新。
 */
import { useMemo } from 'react';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tabs from '@radix-ui/react-tabs';
import { hasActedThisMonth } from '../../core/city';
import type { City } from '../../core/types';
import type { CityStatName } from '../../data/schemas';
import StatBar from '../common/StatBar';
import MilitaryPanel from '../military/MilitaryPanel';
import PersonnelPanel from '../personnel/PersonnelPanel';
import { formatNumber, formatWan } from '../format';
import { useGameStore } from '../store/gameStore';
import DomesticPanel from './DomesticPanel';
import IntelPanel from './IntelPanel';

const TABS = [
  { value: 'overview', label: '概览' },
  { value: 'domestic', label: '内政' },
  { value: 'military', label: '军事' },
  { value: 'personnel', label: '人事' },
  { value: 'intel', label: '情报' }
] as const;

const STAT_KEYS: ReadonlyArray<{ key: CityStatName; label: string }> = [
  { key: 'agriculture', label: '农业' },
  { key: 'commerce', label: '商业' },
  { key: 'defense', label: '城防' },
  { key: 'culture', label: '文化' },
  { key: 'morale', label: '民心' },
  { key: 'order', label: '治安' },
  { key: 'training', label: '训练' }
];

const TERRAIN_LABELS: Record<City['terrain'], string> = {
  plain: '平原',
  hill: '丘陵',
  mountain: '山地',
  river: '河川',
  pass: '关隘',
  desert: '荒漠'
};

interface CityDrawerProps {
  cityId: string;
  onClose: () => void;
  /** 切换城池由外壳统一处理：选中态与 hash 路由必须同时更新。 */
  onSelectCity: (cityId: string) => void;
}

export default function CityDrawer({ cityId, onClose, onSelectCity }: CityDrawerProps) {
  const game = useGameStore((state) => state.game);

  // 只列己方城池；按名称排序，避免读档后键序变化导致列表位置漂移。
  const ownCities = useMemo(() => {
    if (!game) {
      return [];
    }
    return Object.values(game.cities)
      .filter((item) => item.factionId === game.playerFactionId)
      .sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN') || a.id.localeCompare(b.id));
  }, [game]);

  const city = game?.cities[cityId];

  if (!game || !city) {
    return null;
  }

  const faction = game.factions[city.factionId];
  const governor = city.governorId ? game.officers[city.governorId] : undefined;
  const isOwn = city.factionId === game.playerFactionId;
  // 当前城可能是敌城：受控 select 的值必须在选项里，否则浏览器会显示成第一项，造成选中错位。
  const switchCities = isOwn ? ownCities : [city, ...ownCities];

  return (
    <Dialog.Root open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="city-drawer-overlay" />
        <Dialog.Content className="city-drawer">
          <header className="city-drawer-head">
            <div>
              <p className="panel-label">城池详情</p>
              <Dialog.Title className="city-drawer-title">{city.name}</Dialog.Title>
              <Dialog.Description className="muted">
                {faction?.name ?? '中立'} · 太守 {governor?.name ?? '空缺'} ·{' '}
                {TERRAIN_LABELS[city.terrain]}
                {isOwn ? '' : ' · 非我方城池'}
              </Dialog.Description>
            </div>
            <div className="city-drawer-head-actions">
              <div className="field city-switch">
                <label className="field-label" htmlFor="city-switch-select">
                  切换城池
                </label>
                <select
                  id="city-switch-select"
                  value={city.id}
                  onChange={(event) => {
                    if (event.target.value !== city.id) {
                      onSelectCity(event.target.value);
                    }
                  }}
                >
                  {switchCities.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                      {hasActedThisMonth(game, item.id) ? ' · 本月已处理' : ''}
                      {item.factionId === game.playerFactionId ? '' : ' · 非我方'}
                    </option>
                  ))}
                </select>
              </div>
              <button type="button" className="ghost" onClick={onClose}>
                关闭详情
              </button>
            </div>
          </header>

          <div className="city-drawer-body">
            <aside className="city-column" aria-label="城池基础信息">
              <dl className="facts">
                <div>
                  <dt>人口</dt>
                  <dd>{formatWan(city.population)}</dd>
                </div>
                <div>
                  <dt>驻军 / 训练</dt>
                  <dd>
                    {formatNumber(city.garrison)} / {city.training}
                  </dd>
                </div>
                <div>
                  <dt>粮 / 金</dt>
                  <dd>
                    {formatNumber(city.food)} / {formatNumber(city.gold)}
                  </dd>
                </div>
                <div>
                  <dt>围城</dt>
                  <dd>{city.siege > 0 ? `被围 ${city.siege} 回合` : '无'}</dd>
                </div>
              </dl>
            </aside>

            <Tabs.Root defaultValue="overview" className="city-tabs">
              <Tabs.List className="city-tabs-list" aria-label="城池页签">
                {TABS.map((tab) => (
                  <Tabs.Trigger key={tab.value} value={tab.value} className="city-tab">
                    {tab.label}
                  </Tabs.Trigger>
                ))}
              </Tabs.List>

              <Tabs.Content value="overview" className="city-tab-panel">
                <div className="stat-bars">
                  {STAT_KEYS.map((stat) => (
                    <StatBar key={stat.key} label={stat.label} value={city[stat.key]} />
                  ))}
                </div>
                <h3>相邻城池</h3>
                <ul className="adjacent-list">
                  {city.adjacent.map((id) => (
                    <li key={id}>{game.cities[id]?.name ?? id}</li>
                  ))}
                </ul>
              </Tabs.Content>

              <Tabs.Content value="domestic" className="city-tab-panel">
                <DomesticPanel key={city.id} city={city} readOnly={!isOwn} />
              </Tabs.Content>

              <Tabs.Content value="military" className="city-tab-panel">
                <MilitaryPanel city={city} readOnly={!isOwn} />
              </Tabs.Content>

              <Tabs.Content value="personnel" className="city-tab-panel">
                {isOwn ? (
                  // key={city.id}：切城时重建面板，避免「访贤纳士」等本地提示残留到下一座城。
                  <PersonnelPanel key={city.id} cityId={city.id} />
                ) : (
                  <div className="tab-placeholder">
                    <h3>人事</h3>
                    <p className="muted">情报不足：P2 情报系统接入后可查看敌方武将。</p>
                  </div>
                )}
              </Tabs.Content>

              <Tabs.Content value="intel" className="city-tab-panel">
                {isOwn ? (
                  // 情报 0 级时不显示敌方数字，只给「情报不足」，避免透视 AI 城池。
                  <IntelPanel city={city} />
                ) : (
                  <div className="tab-placeholder">
                    <h3>情报</h3>
                    <p className="muted">情报不足：非本势力城池只能看到概览。</p>
                  </div>
                )}
              </Tabs.Content>
            </Tabs.Root>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
