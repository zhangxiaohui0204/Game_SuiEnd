/**
 * 编成军团弹窗（P3-02）：点选武将再点槽位，不依赖拖拽。
 * 校验与执行共用 commands.can()/dispatch()，超统率、驻军或粮草不足会禁用确认并给出原因。
 */
import * as Dialog from '@radix-ui/react-dialog';
import { useEffect, useMemo, useState } from 'react';
import { troopFoodCost } from '../../core/economy';
import { troopTotal } from '../../core/military';
import type { GameState, Officer, TroopMix } from '../../core/types';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';
import {
  addArmyTemplate,
  loadArmyTemplates,
  saveArmyTemplates,
  type ArmyTemplate
} from './armyTemplates';

type SlotKey = 'leader' | 'deputy0' | 'deputy1';
type TroopKey = keyof TroopMix;

const DEFAULT_WEIGHTS: Record<TroopKey, number> = {
  infantry: 6,
  cavalry: 2,
  archer: 1,
  navy: 1
};

const TROOP_LABELS: Record<TroopKey, string> = {
  infantry: '步兵',
  cavalry: '骑兵',
  archer: '弓兵',
  navy: '水军'
};

const TROOP_ORDER: TroopKey[] = ['infantry', 'cavalry', 'archer', 'navy'];

function composeTroops(total: number, weights: Record<TroopKey, number>): TroopMix {
  const sum = TROOP_ORDER.reduce((acc, key) => acc + weights[key], 0);
  if (total <= 0 || sum <= 0) {
    return { infantry: 0, cavalry: 0, archer: 0, navy: 0 };
  }
  const troops: TroopMix = { infantry: 0, cavalry: 0, archer: 0, navy: 0 };
  let allocated = 0;
  for (const key of TROOP_ORDER) {
    const value = Math.floor((total * weights[key]) / sum);
    troops[key] = value;
    allocated += value;
  }
  troops.infantry += total - allocated;
  return troops;
}

function eligibleOfficers(game: GameState, cityId: string): Officer[] {
  const busy = new Set(
    Object.values(game.armies).flatMap((army) => [army.leaderId, ...army.deputyIds])
  );
  return Object.values(game.officers)
    .filter(
      (officer) =>
        officer.alive &&
        officer.factionId === game.playerFactionId &&
        officer.cityId === cityId &&
        !busy.has(officer.id)
    )
    .sort((a, b) => b.stats.lead - a.stats.lead || a.id.localeCompare(b.id));
}

interface ArmyFormDialogProps {
  open: boolean;
  initialCityId?: string;
  onOpenChange: (open: boolean) => void;
  onCreated: (message: string) => void;
}

export default function ArmyFormDialog({
  open,
  initialCityId,
  onOpenChange,
  onCreated
}: ArmyFormDialogProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [cityId, setCityId] = useState('');
  const [leaderId, setLeaderId] = useState('');
  const [deputyIds, setDeputyIds] = useState<[string | null, string | null]>([null, null]);
  const [selectedOfficerId, setSelectedOfficerId] = useState<string | null>(null);
  const [total, setTotal] = useState(3000);
  const [food, setFood] = useState(1000);
  const [weights, setWeights] = useState<Record<TroopKey, number>>(DEFAULT_WEIGHTS);
  const [notice, setNotice] = useState<string | null>(null);
  const [templates, setTemplates] = useState<ArmyTemplate[]>(() => loadArmyTemplates());

  const applyTemplate = (template: ArmyTemplate): void => {
    const merged: Record<string, number> = { ...DEFAULT_WEIGHTS };
    for (const key of Object.keys(merged)) {
      const value = template.mix[key];
      if (typeof value === 'number') {
        merged[key] = value;
      }
    }
    setWeights(merged as Record<TroopKey, number>);
    setNotice(`已套用${template.name}`);
  };

  const saveTemplate = (): void => {
    const next = addArmyTemplate(templates, weights);
    setTemplates(next);
    saveArmyTemplates(next);
    setNotice('当前配比已存为模板');
  };

  const buildableCities = useMemo(() => {
    if (!game) {
      return [];
    }
    const occupied = new Set(
      Object.values(game.armies)
        .filter((army) => army.factionId === game.playerFactionId)
        .map((army) => army.fromCityId)
    );
    return Object.values(game.cities)
      .filter((city) => city.factionId === game.playerFactionId && !occupied.has(city.id))
      .sort((a, b) => a.id.localeCompare(b.id));
  }, [game]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const preferred = buildableCities.find((city) => city.id === initialCityId);
    const first = preferred ?? buildableCities[0];
    setCityId(first?.id ?? '');
    setLeaderId('');
    setDeputyIds([null, null]);
    setSelectedOfficerId(null);
    setTotal(3000);
    setFood(1000);
    setWeights(DEFAULT_WEIGHTS);
    setNotice(null);
  }, [open, initialCityId, buildableCities]);

  if (!game || !data) {
    return null;
  }

  const city = game.cities[cityId];
  const officers = city === undefined ? [] : eligibleOfficers(game, city.id);
  const leader = leaderId === '' ? undefined : game.officers[leaderId];
  const selectedOfficer = selectedOfficerId === null ? undefined : game.officers[selectedOfficerId];

  const boundedTotal = city === undefined ? 0 : Math.min(total, city.garrison);
  const boundedFood = city === undefined ? 0 : Math.min(food, city.food);
  const troops = composeTroops(boundedTotal, weights);
  const foodCost = troopFoodCost(troopTotal(troops));
  const supportedMonths = foodCost > 0 ? Math.floor(boundedFood / foodCost) : 0;
  const leaderCap = leader === undefined ? 0 : leader.stats.lead * 100;

  const createCommand =
    city === undefined || leader === undefined
      ? null
      : {
          type: 'army.create' as const,
          cityId: city.id,
          leaderId: leader.id,
          deputyIds: deputyIds.filter((id): id is string => id !== null),
          troops,
          food: boundedFood
        };
  const availability =
    createCommand === null
      ? {
          ok: false as const,
          code: 'E_INVALID_TARGET' as const,
          message: city === undefined ? '请选择编成城池' : '请先任命主将'
        }
      : can(createCommand);

  const assignToSlot = (slot: SlotKey): void => {
    if (selectedOfficer === undefined) {
      setNotice('请先在左侧点选一名武将');
      return;
    }
    if (slot === 'leader') {
      setLeaderId(selectedOfficer.id);
      setDeputyIds(
        (current) =>
          current.map((id) => (id === selectedOfficer.id ? null : id)) as [
            string | null,
            string | null
          ]
      );
      setNotice(null);
      return;
    }
    if (selectedOfficer.id === leaderId) {
      setNotice('主将不能同时担任副将');
      return;
    }
    const index = slot === 'deputy0' ? 0 : 1;
    setDeputyIds((current) => {
      const next: [string | null, string | null] = [...current] as [string | null, string | null];
      for (let slotIndex = 0; slotIndex < next.length; slotIndex += 1) {
        if (next[slotIndex] === selectedOfficer.id) {
          next[slotIndex] = null;
        }
      }
      next[index] = selectedOfficer.id;
      return next;
    });
    setNotice(null);
  };

  const clearSlot = (slot: SlotKey): void => {
    if (slot === 'leader') {
      setLeaderId('');
      return;
    }
    const index = slot === 'deputy0' ? 0 : 1;
    setDeputyIds((current) => {
      const next: [string | null, string | null] = [...current] as [string | null, string | null];
      next[index] = null;
      return next;
    });
  };

  const handleCityChange = (nextCityId: string): void => {
    const nextCity = game.cities[nextCityId];
    setCityId(nextCityId);
    setLeaderId('');
    setDeputyIds([null, null]);
    setSelectedOfficerId(null);
    setTotal(nextCity === undefined ? 0 : Math.min(3000, nextCity.garrison));
    setFood(nextCity === undefined ? 0 : Math.min(1000, nextCity.food));
    setNotice(null);
  };

  const handleConfirm = (): void => {
    if (createCommand === null || !availability.ok) {
      return;
    }
    const result = dispatch(createCommand);
    if (!result.ok) {
      setNotice(`${result.code} · ${result.message}`);
      return;
    }
    onCreated(`${leader?.name ?? leaderId}在${city?.name ?? cityId}编成军团`);
    onOpenChange(false);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="military-modal-overlay" />
        <Dialog.Content className="military-modal" aria-label="编成军团">
          <header className="military-modal-head">
            <div>
              <Dialog.Title className="military-modal-title">编成军团</Dialog.Title>
              <Dialog.Description className="muted">
                点选武将，再点主将或副将槽位完成任命；兵力与粮草用滑块调整。
              </Dialog.Description>
            </div>
            <button type="button" className="ghost" onClick={() => onOpenChange(false)}>
              关闭
            </button>
          </header>

          <div className="field">
            <label className="field-label" htmlFor="army-city-select">
              编成城池
            </label>
            <select
              id="army-city-select"
              value={cityId}
              onChange={(event) => handleCityChange(event.target.value)}
            >
              {buildableCities.length === 0 ? <option value="">无可用城池</option> : null}
              {buildableCities.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} · 驻军 {formatNumber(item.garrison)} · 粮 {formatNumber(item.food)}
                </option>
              ))}
            </select>
          </div>

          <div className="army-templates" aria-label="编成模板">
            <div className="army-templates-head">
              <strong>编成模板</strong>
              <button type="button" className="chip-button" onClick={saveTemplate}>
                存为模板
              </button>
            </div>
            {templates.length === 0 ? (
              <p className="muted">尚无模板：调好兵种配比后点「存为模板」，下次一键套用。</p>
            ) : (
              <div className="army-template-list">
                {templates.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    className="chip-button"
                    title="套用该模板的兵种配比"
                    onClick={() => applyTemplate(template)}
                  >
                    {template.name}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="army-builder">
            <section className="army-picker" aria-label="武将任命">
              <h3>武将</h3>
              <div className="army-slot-row">
                <div className="army-slot">
                  <button
                    type="button"
                    className={`army-slot-button${leaderId === '' ? ' empty' : ''}`}
                    aria-label="主将槽"
                    onClick={() => assignToSlot('leader')}
                  >
                    <span>主将</span>
                    <strong>
                      {leader === undefined
                        ? '点击任命'
                        : `${leader.name} · 统率 ${leader.stats.lead}`}
                    </strong>
                  </button>
                  {leader !== undefined && (
                    <button
                      type="button"
                      className="chip-button"
                      aria-label="清空主将"
                      onClick={() => clearSlot('leader')}
                    >
                      清空
                    </button>
                  )}
                </div>
                {([0, 1] as const).map((index) => {
                  const deputyId = deputyIds[index];
                  const deputy = deputyId === null ? undefined : game.officers[deputyId];
                  const slot: SlotKey = index === 0 ? 'deputy0' : 'deputy1';
                  return (
                    <div className="army-slot" key={slot}>
                      <button
                        type="button"
                        className={`army-slot-button${deputy === undefined ? ' empty' : ''}`}
                        aria-label={`副将槽 ${index + 1}`}
                        onClick={() => assignToSlot(slot)}
                      >
                        <span>副将 {index + 1}</span>
                        <strong>
                          {deputy === undefined
                            ? '点击任命'
                            : `${deputy.name} · 统率 ${deputy.stats.lead}`}
                        </strong>
                      </button>
                      {deputy !== undefined && (
                        <button
                          type="button"
                          className="chip-button"
                          aria-label={`清空副将 ${index + 1}`}
                          onClick={() => clearSlot(slot)}
                        >
                          清空
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="officer-pool" role="list" aria-label="可用武将">
                {officers.length === 0 ? (
                  <p className="muted">本城暂无可编成武将。</p>
                ) : (
                  officers.map((officer) => {
                    const assigned = officer.id === leaderId || deputyIds.includes(officer.id);
                    return (
                      <button
                        key={officer.id}
                        type="button"
                        className={`officer-option${selectedOfficerId === officer.id ? ' selected' : ''}${assigned ? ' assigned' : ''}`}
                        aria-pressed={selectedOfficerId === officer.id}
                        onClick={() => {
                          setSelectedOfficerId(officer.id);
                          setNotice(null);
                        }}
                      >
                        <strong>{officer.name}</strong>
                        <span>
                          统率 {officer.stats.lead} · 武 {officer.stats.might} · 智{' '}
                          {officer.stats.intel}
                        </span>
                        {assigned && <span className="officer-option-tag">已任命</span>}
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            <section className="army-numbers" aria-label="兵力与粮草">
              <div className="slider-field">
                <label htmlFor="army-total">总兵力</label>
                <input
                  id="army-total"
                  type="range"
                  min={0}
                  max={city?.garrison ?? 0}
                  step={100}
                  value={boundedTotal}
                  onChange={(event) => setTotal(Number(event.target.value))}
                />
                <strong>{formatNumber(boundedTotal)}</strong>
              </div>

              <div className="troop-weights">
                {TROOP_ORDER.map((key) => (
                  <div className="slider-field" key={key}>
                    <label htmlFor={`army-weight-${key}`}>{TROOP_LABELS[key]}配比</label>
                    <input
                      id={`army-weight-${key}`}
                      type="range"
                      min={0}
                      max={10}
                      step={1}
                      value={weights[key]}
                      onChange={(event) =>
                        setWeights((current) => ({ ...current, [key]: Number(event.target.value) }))
                      }
                    />
                    <span>{formatNumber(troops[key])}</span>
                  </div>
                ))}
              </div>

              <div className="slider-field">
                <label htmlFor="army-food">携带粮草</label>
                <input
                  id="army-food"
                  type="range"
                  min={0}
                  max={city?.food ?? 0}
                  step={100}
                  value={boundedFood}
                  onChange={(event) => setFood(Number(event.target.value))}
                />
                <strong>{formatNumber(boundedFood)}</strong>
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
                  <dt>质量构成</dt>
                  <dd>
                    新 {formatNumber(city?.garrisonQuality?.rookie ?? 0)} / 劲{' '}
                    {formatNumber(city?.garrisonQuality?.veteran ?? city?.garrison ?? 0)} / 猛{' '}
                    {formatNumber(city?.garrisonQuality?.elite ?? 0)}
                  </dd>
                </div>
                <div>
                  <dt>统率上限</dt>
                  <dd>{formatNumber(leaderCap)}</dd>
                </div>
                <div>
                  <dt>月耗 / 可支撑</dt>
                  <dd>
                    {formatNumber(foodCost)} / {supportedMonths} 月
                  </dd>
                </div>
              </dl>

              <div className="army-submit">
                <button
                  type="button"
                  className="primary"
                  disabled={!availability.ok}
                  title={availability.ok ? undefined : availability.message}
                  onClick={handleConfirm}
                >
                  确认编成
                </button>
                {!availability.ok && (
                  <p className="error" role="status">
                    {availability.message}
                  </p>
                )}
                {notice !== null && (
                  <p className="error" role="status">
                    {notice}
                  </p>
                )}
              </div>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
