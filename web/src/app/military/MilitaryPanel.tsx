/**
 * 军事页（P1-09）：本城驻军、军团编成、出征目标与行军状态。
 * 编成/出征只发命令，战报由月底 turn.end 返回；面板不直接改 GameState。
 */
import { useMemo, useState } from 'react';
import type { City } from '../../core/types';
import type { TroopMix } from '../../core/types';
import { troopFoodCost } from '../../core/economy';
import { troopTotal } from '../../core/military';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';
import ArmyOrdersDialog from './ArmyOrdersDialog';

type TroopPreset = 'balanced' | 'cavalry' | 'siege' | 'naval';

interface PresetConfig {
  label: string;
  infantry: number;
  cavalry: number;
  archer: number;
  navy: number;
}

const PRESETS: Record<TroopPreset, PresetConfig> = {
  balanced: { label: '均衡', infantry: 0.6, cavalry: 0.2, archer: 0.2, navy: 0 },
  cavalry: { label: '骑攻', infantry: 0.3, cavalry: 0.5, archer: 0.2, navy: 0 },
  siege: { label: '守城', infantry: 0.7, cavalry: 0, archer: 0.3, navy: 0 },
  naval: { label: '水战', infantry: 0.3, cavalry: 0, archer: 0.2, navy: 0.5 }
};

const PRESET_ORDER: TroopPreset[] = ['balanced', 'cavalry', 'siege', 'naval'];
const TROOP_STEP = 500;
const FOOD_STEP = 500;

function composeTroops(total: number, preset: TroopPreset): TroopMix {
  const config = PRESETS[preset];
  const infantry = Math.round(total * config.infantry);
  const cavalry = Math.round(total * config.cavalry);
  const navy = Math.round(total * config.navy);
  const archer = Math.max(0, total - infantry - cavalry - navy);
  const remainder = total - (infantry + cavalry + archer + navy);
  return { infantry: infantry + remainder, cavalry, archer, navy };
}

interface Notice {
  text: string;
  ok: boolean;
}

interface MilitaryPanelProps {
  city: City;
  readOnly: boolean;
}

export default function MilitaryPanel({ city, readOnly }: MilitaryPanelProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const officers = useMemo(() => {
    if (!game) {
      return [];
    }
    const busy = new Set(
      Object.values(game.armies).flatMap((army) => [army.leaderId, ...army.deputyIds])
    );
    return Object.values(game.officers)
      .filter(
        (officer) =>
          officer.alive &&
          officer.factionId === game.playerFactionId &&
          officer.cityId === city.id &&
          !busy.has(officer.id)
      )
      .sort((a, b) => b.stats.lead - a.stats.lead);
  }, [game, city.id]);

  const army = game
    ? Object.values(game.armies).find(
        (item) => item.fromCityId === city.id && item.factionId === game.playerFactionId
      )
    : undefined;

  const [leaderId, setLeaderId] = useState<string>(() => officers[0]?.id ?? '');
  const [preset, setPreset] = useState<TroopPreset>('balanced');
  const [total, setTotal] = useState<number>(() => {
    const cap = (officers[0]?.stats.lead ?? 0) * 100;
    return Math.min(3000, city.garrison, cap);
  });
  const [food, setFood] = useState<number>(() => {
    const cap = (officers[0]?.stats.lead ?? 0) * 100;
    const initialTotal = Math.min(3000, city.garrison, cap);
    return Math.min(city.food, Math.max(500, Math.ceil(initialTotal / 10) * 3));
  });
  const [targetId, setTargetId] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [ordersOpen, setOrdersOpen] = useState(false);

  if (!game || !data) {
    return null;
  }

  if (readOnly) {
    return (
      <div className="military-panel">
        <p className="action-banner">只读：非我方城池，无法编成或出征。</p>
        <dl className="facts">
          <div>
            <dt>驻军</dt>
            <dd>{formatNumber(city.garrison)}</dd>
          </div>
          <div>
            <dt>训练</dt>
            <dd>{city.training}</dd>
          </div>
        </dl>
      </div>
    );
  }

  const effectiveLeaderId = officers.some((officer) => officer.id === leaderId)
    ? leaderId
    : (officers[0]?.id ?? '');
  const leader = officers.find((officer) => officer.id === effectiveLeaderId);
  const troops = composeTroops(total, preset);
  const createCommand = {
    type: 'army.create' as const,
    cityId: city.id,
    leaderId: effectiveLeaderId,
    troops,
    food
  };
  const createAvailability =
    effectiveLeaderId === ''
      ? { ok: false as const, code: 'E_INVALID_TARGET' as const, message: '本城没有可用主将' }
      : can(createCommand);

  const targets = city.adjacent
    .map((id) => game.cities[id])
    .filter((item): item is City => item !== undefined && item.factionId !== game.playerFactionId);

  const marchCommand =
    army === undefined || targetId === null
      ? null
      : { type: 'army.march' as const, armyId: army.id, targetCityId: targetId };
  const marchAvailability =
    marchCommand === null
      ? { ok: false as const, code: 'E_INVALID_TARGET' as const, message: '请选择出征目标' }
      : can(marchCommand);

  const handleCreate = (): void => {
    const result = dispatch(createCommand);
    setNotice(
      result.ok
        ? { text: `已编成：${leader?.name ?? effectiveLeaderId}`, ok: true }
        : { text: result.message, ok: false }
    );
  };

  const handleMarch = (): void => {
    if (marchCommand === null) {
      return;
    }
    const result = dispatch(marchCommand);
    setNotice(
      result.ok
        ? { text: '军团已出征，将在月底抵达', ok: true }
        : { text: result.message, ok: false }
    );
    if (result.ok) {
      setTargetId(null);
    }
  };

  const handleDisband = (): void => {
    if (army === undefined) {
      return;
    }
    const result = dispatch({ type: 'army.disband', armyId: army.id });
    setNotice(
      result.ok
        ? { text: '军团已解散，兵力与粮草归城', ok: true }
        : { text: result.message, ok: false }
    );
  };

  return (
    <div className="military-panel">
      <header className="military-head">
        <div>
          <p className="panel-label">军事</p>
          <h3>{city.name}驻军</h3>
        </div>
        <span className="chip">{formatNumber(city.garrison)} 人</span>
      </header>

      <dl className="facts">
        <div>
          <dt>驻军 / 训练</dt>
          <dd>
            {formatNumber(city.garrison)} / {city.training}
          </dd>
        </div>
        <div>
          <dt>粮草</dt>
          <dd>{formatNumber(city.food)}</dd>
        </div>
      </dl>

      {army === undefined ? (
        <section className="army-form" aria-label="军团编成">
          <h3>编成军团</h3>
          <div className="field">
            <label className="field-label" htmlFor="army-leader-select">
              主将
            </label>
            <select
              id="army-leader-select"
              value={effectiveLeaderId}
              onChange={(event) => setLeaderId(event.target.value)}
              disabled={officers.length === 0}
            >
              {officers.length === 0 ? <option value="">无可用武将</option> : null}
              {officers.map((officer) => (
                <option key={officer.id} value={officer.id}>
                  {officer.name} · 统率 {officer.stats.lead}（上限 {officer.stats.lead * 100}）
                </option>
              ))}
            </select>
          </div>

          <div className="field" role="group" aria-label="兵力">
            <span className="field-label">兵力</span>
            <div className="stepper">
              <button
                type="button"
                className="chip-button"
                aria-label="减少兵力"
                onClick={() => setTotal((value) => Math.max(0, value - TROOP_STEP))}
              >
                −500
              </button>
              <strong className="stepper-value">{formatNumber(total)}</strong>
              <button
                type="button"
                className="chip-button"
                aria-label="增加兵力"
                onClick={() => setTotal((value) => Math.min(city.garrison, value + TROOP_STEP))}
              >
                +500
              </button>
            </div>
          </div>

          <div className="filter-group" role="group" aria-label="编成预设">
            <span className="filter-label">兵种</span>
            <div className="chips">
              {PRESET_ORDER.map((key) => (
                <button
                  key={key}
                  type="button"
                  className={`chip-button${preset === key ? ' active' : ''}`}
                  aria-pressed={preset === key}
                  onClick={() => setPreset(key)}
                >
                  {PRESETS[key].label}
                </button>
              ))}
            </div>
          </div>

          <div className="field" role="group" aria-label="粮草">
            <span className="field-label">粮草</span>
            <div className="stepper">
              <button
                type="button"
                className="chip-button"
                aria-label="减少粮草"
                onClick={() => setFood((value) => Math.max(0, value - FOOD_STEP))}
              >
                −500
              </button>
              <strong className="stepper-value">{formatNumber(food)}</strong>
              <button
                type="button"
                className="chip-button"
                aria-label="增加粮草"
                onClick={() => setFood((value) => Math.min(city.food, value + FOOD_STEP))}
              >
                +500
              </button>
            </div>
          </div>

          <dl className="facts army-preview">
            <div>
              <dt>兵力构成</dt>
              <dd>
                步 {formatNumber(troops.infantry)} / 骑 {formatNumber(troops.cavalry)} / 弓{' '}
                {formatNumber(troops.archer)} / 水 {formatNumber(troops.navy)}
              </dd>
            </div>
            <div>
              <dt>统率上限</dt>
              <dd>{(leader?.stats.lead ?? 0) * 100}</dd>
            </div>
            <div>
              <dt>月耗 / 可支撑</dt>
              <dd>
                {formatNumber(troopFoodCost(troopTotal(troops)))} /{' '}
                {troopFoodCost(troopTotal(troops)) > 0
                  ? Math.floor(food / troopFoodCost(troopTotal(troops)))
                  : 0}{' '}
                月
              </dd>
            </div>
          </dl>

          <button
            type="button"
            className="primary"
            disabled={!createAvailability.ok}
            title={createAvailability.ok ? undefined : createAvailability.message}
            onClick={handleCreate}
          >
            编成
          </button>
        </section>
      ) : (
        <section className="army-card" aria-label="当前军团">
          <header className="army-card-head">
            <div>
              <p className="panel-label">当前军团</p>
              <strong>{game.officers[army.leaderId]?.name ?? army.leaderId}</strong>
            </div>
            <span className={`army-status army-status-${army.stance}`}>
              {army.stance === 'march' ? '行军中' : army.stance === 'siege' ? '围城中' : '驻守'}
            </span>
          </header>

          <dl className="facts">
            <div>
              <dt>兵力</dt>
              <dd>
                {formatNumber(troopTotal(army.troops))}（步 {formatNumber(army.troops.infantry)} /
                骑 {formatNumber(army.troops.cavalry)} / 弓 {formatNumber(army.troops.archer)} / 水{' '}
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
              <dt>位置</dt>
              <dd>
                {army.stance === 'march' && army.toCityId !== null
                  ? `行军中 → ${game.cities[army.toCityId]?.name ?? army.toCityId}（剩余 ${
                      army.daysLeft
                    } 月）`
                  : army.stance === 'siege' && army.toCityId !== null
                    ? `围攻 ${game.cities[army.toCityId]?.name ?? army.toCityId}`
                    : city.name}
              </dd>
            </div>
          </dl>

          <div className="army-overview-actions">
            <button type="button" className="ghost" onClick={() => setOrdersOpen(true)}>
              战前军令
            </button>
          </div>

          {army.stance === 'defend' && (
            <>
              <div className="filter-group" role="group" aria-label="出征目标">
                <span className="filter-label">目标</span>
                <div className="chips">
                  {targets.length === 0 ? (
                    <span className="muted">无相邻敌城</span>
                  ) : (
                    targets.map((target) => (
                      <button
                        key={target.id}
                        type="button"
                        className={`chip-button${targetId === target.id ? ' active' : ''}`}
                        aria-pressed={targetId === target.id}
                        onClick={() => setTargetId(target.id)}
                      >
                        {target.name}
                      </button>
                    ))
                  )}
                </div>
              </div>
              <button
                type="button"
                className="primary"
                disabled={!marchAvailability.ok}
                title={marchAvailability.ok ? undefined : marchAvailability.message}
                onClick={handleMarch}
              >
                出征
              </button>
              <button
                type="button"
                className="ghost"
                title="兵力与粮草退回城池"
                onClick={handleDisband}
              >
                解散
              </button>
            </>
          )}
        </section>
      )}

      {notice !== null && (
        <p className={notice.ok ? 'action-notice' : 'error'} role="status">
          {notice.text}
        </p>
      )}

      <ArmyOrdersDialog
        armyId={army?.id ?? null}
        open={ordersOpen}
        onOpenChange={setOrdersOpen}
        onSaved={(message) => setNotice({ text: message, ok: true })}
      />
    </div>
  );
}
