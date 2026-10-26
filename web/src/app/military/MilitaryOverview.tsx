/**
 * 军务面板（P3-02）：本势力军团列表、行军状态与编成入口。
 * P3-03 增加驻守军团的“出征”入口：切换到地图目标模式，目标选择在 GameShell 完成。
 * 列表只读 GameState；编成弹窗通过 dispatch 发命令，按钮禁用原因来自 can()。
 */
import { useMemo, useState } from 'react';
import { troopFoodCost } from '../../core/economy';
import { currentCityOf, routeOf, troopTotal } from '../../core/military';
import type { Army, Command } from '../../core/types';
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

  const runAction = (label: string, command: Command): void => {
    const result = dispatch(command);
    setNotice(
      result.ok
        ? { ok: true, text: `${label}成功` }
        : { ok: false, text: `${result.code} · ${result.message}` }
    );
  };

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
        <div className="military-empty">
          <h3>尚无军团</h3>
          <p className="muted">选择一座有驻军与武将的城池，点“编成军团”开始。</p>
        </div>
      ) : (
        <div className="army-overview-list" role="list" aria-label="军团列表">
          {armies.map((army) => {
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
            // 目标选择在地图上完成，这里只判断是否存在任一可达城池。
            const marchAvailable =
              onStartMarch !== undefined &&
              Object.keys(game.cities).some(
                (cityId) => can({ type: 'army.march', armyId: army.id, targetCityId: cityId }).ok
              );
            return (
              <article className="army-overview-card" role="listitem" key={army.id}>
                <header className="army-overview-head">
                  <div>
                    <p className="panel-label">{currentCity?.name ?? currentCityId}</p>
                    <h3>{leader?.name ?? army.leaderId}</h3>
                    <p className="muted">
                      副将：{deputies.length === 0 ? '无' : deputies.join('、')}
                    </p>
                  </div>
                  <span className={`army-status army-status-${army.stance}`}>
                    {STANCE_LABELS[army.stance]}
                  </span>
                </header>

                <dl className="facts">
                  <div>
                    <dt>兵力</dt>
                    <dd>
                      {formatNumber(troopTotal(army.troops))}（步{' '}
                      {formatNumber(army.troops.infantry)}/ 骑 {formatNumber(army.troops.cavalry)} /
                      弓 {formatNumber(army.troops.archer)}/ 水 {formatNumber(army.troops.navy)}）
                    </dd>
                  </div>
                  <div>
                    <dt>粮草 / 月耗</dt>
                    <dd>
                      {formatNumber(army.food)} /{' '}
                      {formatNumber(troopFoodCost(troopTotal(army.troops)))}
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
                    <button
                      type="button"
                      className="ghost"
                      onClick={() => {
                        setOrdersArmyId(army.id);
                        setNotice(null);
                      }}
                    >
                      战前军令
                    </button>
                  )}
                  {army.stance === 'march' && (
                    <button
                      type="button"
                      className="ghost"
                      disabled={!retreatAvailability.ok}
                      title={
                        retreatAvailability.ok ? '立即返回出发城' : retreatAvailability.message
                      }
                      onClick={() => runAction('撤回', { type: 'army.retreat', armyId: army.id })}
                    >
                      撤回
                    </button>
                  )}
                  {army.stance === 'defend' && (
                    <>
                      <button
                        type="button"
                        className="primary"
                        disabled={!marchAvailable}
                        title={
                          marchAvailable ? '进入地图，选择可达城池出征' : '没有可通行的出征目标'
                        }
                        onClick={() => onStartMarch?.(army.id)}
                      >
                        出征
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        disabled={!disbandAvailability.ok}
                        title={
                          disbandAvailability.ok
                            ? '兵力与粮草退回城池'
                            : disbandAvailability.message
                        }
                        onClick={() => runAction('解散', { type: 'army.disband', armyId: army.id })}
                      >
                        解散
                      </button>
                    </>
                  )}
                  {army.stance === 'siege' && <span className="muted">围城中，暂不可操作。</span>}
                </div>
              </article>
            );
          })}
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
