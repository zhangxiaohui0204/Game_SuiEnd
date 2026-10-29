/**
 * 军务面板（P3-02）：本势力军团列表、行军状态与编成入口。
 * P3-03 增加驻守军团的“出征”入口：切换到地图目标模式，目标选择在 GameShell 完成。
 * 列表只读 GameState；编成弹窗通过 dispatch 发命令，按钮禁用原因来自 can()。
 * P4-07：军团卡片抽成 memo 组件，全量 can('army.march') 扫描按 game 摊平一次（只有驻守军团需要）。
 */
import { memo, useCallback, useMemo, useState } from 'react';
import type { Availability } from '../../core/commands';
import { troopFoodCost } from '../../core/economy';
import { currentCityOf, routeOf, troopTotal } from '../../core/military';
import type { Army, Command, GameState } from '../../core/types';
import type { GameData } from '../../data/schemas';
import EmptyState from '../common/EmptyState';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';
import ArmyFormDialog from './ArmyFormDialog';
import ArmyOrdersDialog from './ArmyOrdersDialog';

const STANCE_LABELS: Record<Army['stance'], string> = {
  defend: '驻守',
  march: '行军中',
  siege: '围城中',
  retreat: '撤退中'
};

interface ArmyCardProps {
  army: Army;
  game: GameState;
  data: GameData;
  can: (command: Command) => Availability;
  /** 是否存在可达出征目标；只有驻守军团会有意义，其余军团恒为 false。 */
  marchAvailable: boolean;
  onStartMarch?: (armyId: string) => void;
  onOpenOrders: (armyId: string) => void;
  onAction: (label: string, command: Command) => void;
}

function ArmyCardView({
  army,
  game,
  data,
  can,
  marchAvailable,
  onStartMarch,
  onOpenOrders,
  onAction
}: ArmyCardProps) {
  const leader = game.officers[army.leaderId];
  const deputies = army.deputyIds
    .map((id) => game.officers[id]?.name)
    .filter((name): name is string => name !== undefined);
  const currentCityId = currentCityOf(army);
  const currentCity = game.cities[currentCityId];
  const route = routeOf(army);
  const routeNames = route.map((id) => game.cities[id]?.name ?? id);
  const disbandAvailability = can({ type: 'army.disband', armyId: army.id });
  const retreatAvailability = can({ type: 'army.retreat', armyId: army.id });

  return (
    <article className="army-overview-card" role="listitem">
      <header className="army-overview-head">
        <div>
          <p className="panel-label">{currentCity?.name ?? currentCityId}</p>
          <h3>{leader?.name ?? army.leaderId}</h3>
          <p className="muted">副将：{deputies.length === 0 ? '无' : deputies.join('、')}</p>
        </div>
        <span className={`army-status army-status-${army.stance}`}>
          {STANCE_LABELS[army.stance]}
        </span>
      </header>

      <dl className="facts">
        <div>
          <dt>兵力</dt>
          <dd>
            {formatNumber(troopTotal(army.troops))}（步 {formatNumber(army.troops.infantry)}/ 骑{' '}
            {formatNumber(army.troops.cavalry)} / 弓 {formatNumber(army.troops.archer)}/ 水{' '}
            {formatNumber(army.troops.navy)}）
          </dd>
        </div>
        <div>
          <dt>粮草 / 月耗</dt>
          <dd>
            {formatNumber(army.food)} / {formatNumber(troopFoodCost(troopTotal(army.troops)))}
          </dd>
        </div>
        <div>
          <dt>士气 / 训练</dt>
          <dd>
            {army.morale} / {army.training}
          </dd>
        </div>
        <div>
          <dt>军令</dt>
          <dd>
            {game.officers[army.leaderId]?.name ?? army.leaderId} ·{' '}
            {data.balance.combat.formations[army.formation ?? 'fish_scale']?.name ??
              army.formation ??
              '鱼鳞'}
            {army.tactics && army.tactics.length > 0
              ? ` · ${army.tactics
                  .map((id) => data.balance.combat.tactics[id]?.name ?? id)
                  .join('、')}`
              : ''}
          </dd>
        </div>
        {army.stance === 'march' && (
          <div>
            <dt>路线</dt>
            <dd>
              {routeNames.join(' → ')} · 剩余 {army.daysLeft} 月
            </dd>
          </div>
        )}
      </dl>

      <div className="army-overview-actions">
        {army.stance !== 'retreat' && (
          <button type="button" className="ghost" onClick={() => onOpenOrders(army.id)}>
            战前军令
          </button>
        )}
        {army.stance === 'march' && (
          <button
            type="button"
            className="ghost"
            disabled={!retreatAvailability.ok}
            title={
              retreatAvailability.ok
                ? `立即召回${game.cities[army.fromCityId]?.name ?? army.fromCityId}，行军进度作废`
                : retreatAvailability.message
            }
            onClick={() => onAction('召回', { type: 'army.retreat', armyId: army.id })}
          >
            召回
          </button>
        )}
        {army.stance === 'defend' && (
          <>
            <button
              type="button"
              className="primary"
              disabled={!marchAvailable}
              title={marchAvailable ? '进入地图，选择可达城池出征' : '没有可通行的出征目标'}
              onClick={() => onStartMarch?.(army.id)}
            >
              出征
            </button>
            <button
              type="button"
              className="ghost"
              disabled={!disbandAvailability.ok}
              title={disbandAvailability.ok ? '兵力与粮草退回城池' : disbandAvailability.message}
              onClick={() => onAction('解散', { type: 'army.disband', armyId: army.id })}
            >
              解散
            </button>
          </>
        )}
        {army.stance === 'siege' && <span className="muted">围城中，暂不可操作。</span>}
      </div>
    </article>
  );
}

const ArmyCard = memo(ArmyCardView);

export default function MilitaryOverview({
  onStartMarch,
  onOpenCaptives
}: {
  onStartMarch?: (armyId: string) => void;
  onOpenCaptives?: () => void;
}) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [formOpen, setFormOpen] = useState(false);
  const [ordersArmyId, setOrdersArmyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const armies = useMemo(() => {
    if (!game) {
      return [];
    }
    return Object.values(game.armies)
      .filter((army) => army.factionId === game.playerFactionId)
      .sort((a, b) => {
        const aName = game.cities[a.fromCityId]?.name ?? a.fromCityId;
        const bName = game.cities[b.fromCityId]?.name ?? b.fromCityId;
        return `${a.stance === 'defend' ? '0' : '1'}-${aName}`.localeCompare(
          `${b.stance === 'defend' ? '0' : '1'}-${bName}`
        );
      });
  }, [game]);

  // 全量 can('army.march') 扫描按 game 摊平一次：只有驻守军团才需要判断“是否存在可达目标”，
  // 避免每张卡片各自扫一遍全部城池（原实现是 O(军团 × 城数)）。
  const marchAvailability = useMemo(() => {
    const availability = new Map<string, boolean>();
    if (onStartMarch === undefined || !game) {
      return availability;
    }
    const cityIds = Object.keys(game.cities);
    for (const army of armies) {
      if (army.stance !== 'defend') {
        continue;
      }
      availability.set(
        army.id,
        cityIds.some(
          (cityId) => can({ type: 'army.march', armyId: army.id, targetCityId: cityId }).ok
        )
      );
    }
    return availability;
  }, [game, armies, can, onStartMarch]);

  const runAction = useCallback(
    (label: string, command: Command): void => {
      const result = dispatch(command);
      setNotice(
        result.ok
          ? { ok: true, text: `${label}成功` }
          : { ok: false, text: `${result.code} · ${result.message}` }
      );
    },
    [dispatch]
  );

  const handleOpenOrders = useCallback((armyId: string): void => {
    setOrdersArmyId(armyId);
    setNotice(null);
  }, []);

  if (!game || !data) {
    return null;
  }

  const ownedCities = Object.values(game.cities).filter(
    (city) => city.factionId === game.playerFactionId
  );
  const buildableCities = ownedCities.filter(
    (city) => !Object.values(game.armies).some((army) => army.fromCityId === city.id)
  );
  const totalTroops = armies.reduce((sum, army) => sum + troopTotal(army.troops), 0);
  const totalFood = armies.reduce((sum, army) => sum + army.food, 0);
  const captives = game.personnel.captives.filter(
    (captive) => captive.holderFactionId === game.playerFactionId
  );

  return (
    <section className="military-screen" aria-label="军务面板">
      <header className="military-screen-head">
        <div>
          <p className="eyebrow">军务</p>
          <h2>军团与编成</h2>
          <p className="muted">
            查看本势力所有军团；编成时先点选武将，再点主将或副将槽位，不依赖拖拽。
          </p>
        </div>
        <div className="military-screen-meta">
          <span className="chip">军团 {armies.length}</span>
          <span className="chip">兵力 {formatNumber(totalTroops)}</span>
          <span className="chip">随军粮 {formatNumber(totalFood)}</span>
          <button
            type="button"
            className="ghost"
            disabled={captives.length === 0}
            title={captives.length === 0 ? '当前没有俘虏' : '处理俘虏：招降/释放/处决'}
            onClick={onOpenCaptives}
          >
            俘虏 {captives.length}
          </button>
        </div>
      </header>

      <div className="military-screen-actions">
        <button
          type="button"
          className="primary"
          disabled={buildableCities.length === 0}
          title={
            buildableCities.length === 0
              ? '所有本势力城池都已有军团，需先解散或等待返回'
              : '选择城池、主将与兵力后编成'
          }
          onClick={() => setFormOpen(true)}
        >
          编成军团
        </button>
        <span className="muted">
          可编成城池 {buildableCities.length} / {ownedCities.length}
        </span>
      </div>

      {notice !== null && (
        <p className={notice.ok ? 'action-notice' : 'error'} role="status">
          {notice.text}
        </p>
      )}

      {armies.length === 0 ? (
        <EmptyState title="尚无军团" description="选择一座有驻军与武将的城池，点“编成军团”开始。" />
      ) : (
        <div className="army-overview-list" role="list" aria-label="军团列表">
          {armies.map((army) => (
            <ArmyCard
              key={army.id}
              army={army}
              game={game}
              data={data}
              can={can}
              marchAvailable={marchAvailability.get(army.id) ?? false}
              onStartMarch={onStartMarch}
              onOpenOrders={handleOpenOrders}
              onAction={runAction}
            />
          ))}
        </div>
      )}

      <ArmyFormDialog
        open={formOpen}
        onOpenChange={setFormOpen}
        onCreated={(message) => setNotice({ ok: true, text: message })}
      />
      <ArmyOrdersDialog
        armyId={ordersArmyId}
        open={ordersArmyId !== null}
        onOpenChange={(open) => {
          if (!open) {
            setOrdersArmyId(null);
          }
        }}
        onSaved={(message) => setNotice({ ok: true, text: message })}
      />
    </section>
  );
}
