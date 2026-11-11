/**
 * 人事武将列表（P1-08）：本城/本势力武将、筛选 chips、排序与详情入口。
 * 筛选与排序只属于 UI 状态，不写入 GameState；武将本体与忠诚拆解都来自 core。
 * P5-03/F7 起增加「访贤纳士」：与本城内政共用每月 1 个行动位。
 */
import { useState } from 'react';
import type { Officer } from '../../core/types';
import { hasActedThisMonth } from '../../core/city';
import { planSearchTalent } from '../../core/talent';
import { useGameStore } from '../store/gameStore';
import OfficerDetailDialog from './OfficerDetailDialog';
import OfficerPortrait from './OfficerPortrait';

type SortKey = 'lead' | 'might' | 'intel' | 'politics' | 'charm' | 'loyalty';
type LoyaltyFilter = 'all' | 'high' | 'mid' | 'low';
type AptitudeFilter = 'all' | 'cavalry' | 'infantry' | 'archer' | 'navy';

const SORT_OPTIONS: ReadonlyArray<{ value: SortKey; label: string }> = [
  { value: 'lead', label: '统率' },
  { value: 'might', label: '武力' },
  { value: 'intel', label: '智力' },
  { value: 'politics', label: '政治' },
  { value: 'charm', label: '魅力' },
  { value: 'loyalty', label: '忠诚' }
];

const LOYALTY_OPTIONS: ReadonlyArray<{ value: LoyaltyFilter; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'high', label: '高忠诚 ≥70' },
  { value: 'mid', label: '中忠诚 40–69' },
  { value: 'low', label: '低忠诚 <40' }
];

const APTITUDE_OPTIONS: ReadonlyArray<{ value: AptitudeFilter; label: string }> = [
  { value: 'all', label: '不限' },
  { value: 'cavalry', label: '骑兵 S/A' },
  { value: 'infantry', label: '步兵 S/A' },
  { value: 'archer', label: '弓兵 S/A' },
  { value: 'navy', label: '水军 S/A' }
];

interface FilterChipsProps<T extends string> {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
}

function FilterChips<T extends string>({ label, options, value, onChange }: FilterChipsProps<T>) {
  return (
    <div className="filter-group" role="group" aria-label={label}>
      <span className="filter-label">{label}</span>
      <div className="chips">
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            className={`chip-button${value === option.value ? ' active' : ''}`}
            aria-pressed={value === option.value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  );
}

function matchesLoyalty(loyalty: number, filter: LoyaltyFilter): boolean {
  switch (filter) {
    case 'high':
      return loyalty >= 70;
    case 'mid':
      return loyalty >= 40 && loyalty < 70;
    case 'low':
      return loyalty < 40;
    default:
      return true;
  }
}

function matchesAptitude(officer: Officer, filter: AptitudeFilter): boolean {
  if (filter === 'all') {
    return true;
  }
  const grade = officer.troopApt[filter];
  return grade === 'S' || grade === 'A';
}

function sortValue(officer: Officer, key: SortKey): number {
  return key === 'loyalty' ? officer.loyalty : officer.stats[key];
}

interface PersonnelPanelProps {
  /** 传入城池 id 时只看本城；省略时看玩家势力全部武将（为 P3 人事面板预留）。 */
  cityId?: string;
}

export default function PersonnelPanel({ cityId }: PersonnelPanelProps) {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);
  const [sortKey, setSortKey] = useState<SortKey>('lead');
  const [loyalty, setLoyalty] = useState<LoyaltyFilter>('all');
  const [aptitude, setAptitude] = useState<AptitudeFilter>('all');
  const [trait, setTrait] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [talentNotice, setTalentNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [appointNotice, setAppointNotice] = useState<{ ok: boolean; text: string } | null>(null);

  if (!game || !data) {
    return null;
  }

  const scoped = Object.values(game.officers).filter((officer) => {
    if (!officer.alive || officer.factionId !== game.playerFactionId) {
      return false;
    }
    return cityId === undefined || officer.cityId === cityId;
  });

  const traitOptions = [
    { value: 'all', label: '不限' },
    ...Array.from(new Set(scoped.flatMap((officer) => officer.traits)))
      .sort((a, b) => a.localeCompare(b, 'zh-Hans-CN'))
      .map((item) => ({ value: item, label: item }))
  ];

  const visible = scoped
    .filter((officer) => matchesLoyalty(officer.loyalty, loyalty))
    .filter((officer) => matchesAptitude(officer, aptitude))
    .filter((officer) => trait === 'all' || officer.traits.includes(trait))
    .sort(
      (a, b) =>
        sortValue(b, sortKey) - sortValue(a, sortKey) || a.name.localeCompare(b.name, 'zh-Hans-CN')
    );

  const cityName = cityId === undefined ? undefined : game.cities[cityId]?.name;
  const selected = selectedId === null ? undefined : game.officers[selectedId];

  // 就地任命太守（城池抽屉 → 人事页）：本城武将天然满足「太守必须在本城」的前置条件，
  // 玩家不必再去全局人事页、也不必先理解这条约束。
  // 太守已有人时不渲染按钮（避免满屏灰按钮）；空缺但此人不可任命时渲染为 disabled 并给出原因。
  // 注：assertValid 保证 governorId 非空即有效，所以这里只看 null 就等价于「没有合法太守」。
  const governorCity = cityId === undefined ? undefined : game.cities[cityId];
  const governorVacant = governorCity !== undefined && governorCity.governorId === null;

  const appointGovernor = (officerId: string): void => {
    if (cityId === undefined) {
      return;
    }
    const result = dispatch({
      type: 'personnel.appoint',
      officerId,
      post: { kind: 'governor', cityId }
    });
    setAppointNotice(
      result.ok
        ? {
            ok: true,
            text: `${game.officers[officerId]?.name ?? officerId}就任${cityName ?? ''}太守`
          }
        : { ok: false, text: `${result.code} · ${result.message}` }
    );
  };

  // 访贤纳士（P5-03/F7）：只在城池内展示，与本城内政共用每月 1 个行动位。
  const talentCity = cityId === undefined ? undefined : game.cities[cityId];
  const talentConfig = data.balance.personnel.searchTalent;
  const talentCommand =
    talentCity === undefined
      ? null
      : { type: 'personnel.searchTalent' as const, cityId: talentCity.id };
  const talentAvailability = talentCommand === null ? null : can(talentCommand);
  const talentPlan =
    talentCity === undefined || talentCommand === null
      ? null
      : planSearchTalent(game, game.playerFactionId, { cityId: talentCity.id }, data.balance);
  // 池量直接复用 plan 已算好的结果，避免渲染路径上再全量扫一次武将表；
  // plan 不通过时（已行动/金不足）不展示池量，避免显示成「待寻访 0 人」。
  const poolSize = talentPlan !== null && talentPlan.ok ? talentPlan.pool.length : null;
  const actedThisMonth = talentCity !== undefined && hasActedThisMonth(game, talentCity.id);

  const runSearchTalent = (): void => {
    if (talentCommand === null) {
      return;
    }
    const result = dispatch(talentCommand);
    if (!result.ok) {
      setTalentNotice({ ok: false, text: `${result.code} · ${result.message}` });
      return;
    }
    const discovered = result.events.find((event) => event.type === 'officer.discovered');
    const name =
      discovered !== undefined && discovered.type === 'officer.discovered'
        ? (result.state.officers[discovered.officerId]?.name ?? discovered.officerId)
        : null;
    setTalentNotice(
      name === null
        ? { ok: false, text: '访贤未遇：本月行动位已用，下月再来' }
        : { ok: true, text: `寻得 ${name}，可到人事 · 在野页招募` }
    );
  };

  return (
    <div className="personnel-panel">
      <header className="personnel-head">
        <div>
          <p className="panel-label">人事</p>
          <h3>{cityName === undefined ? '本势力武将' : `${cityName}武将`}</h3>
        </div>
        <span className="chip">
          {visible.length} / {scoped.length} 人
        </span>
      </header>

      <div className="personnel-filters">
        <FilterChips label="排序" options={SORT_OPTIONS} value={sortKey} onChange={setSortKey} />
        <FilterChips
          label="忠诚筛选"
          options={LOYALTY_OPTIONS}
          value={loyalty}
          onChange={setLoyalty}
        />
        <FilterChips
          label="适性筛选"
          options={APTITUDE_OPTIONS}
          value={aptitude}
          onChange={setAptitude}
        />
        <FilterChips label="特技筛选" options={traitOptions} value={trait} onChange={setTrait} />
      </div>

      {talentCity !== undefined && talentConfig !== undefined && (
        <section className="talent-search" aria-label="访贤纳士">
          <div>
            <p className="panel-label">访贤纳士</p>
            <p className="muted">
              耗金 {talentConfig.goldCost} · 成功约{' '}
              {talentPlan?.ok === true ? `${Math.round(talentPlan.chance * 100)}%` : '—'} · 待寻访{' '}
              {poolSize === null ? '—' : `${poolSize} 人`} · 占用 {talentCity.name} 本月行动位
            </p>
          </div>
          <button
            type="button"
            className="ghost"
            disabled={talentAvailability?.ok !== true}
            title={
              talentAvailability === null
                ? '当前城池不可访贤'
                : talentAvailability.ok === false
                  ? talentAvailability.message
                  : `寻得者仍需在人事 · 在野页招募`
            }
            onClick={runSearchTalent}
          >
            访贤纳士
          </button>
          {talentNotice !== null && (
            <p
              className={talentNotice.ok ? 'action-notice' : 'error'}
              role={talentNotice.ok ? 'status' : 'alert'}
            >
              {talentNotice.text}
            </p>
          )}
          {actedThisMonth && <p className="action-banner">本月行动位已用，下月可再访贤。</p>}
        </section>
      )}

      <ul className="officer-list" aria-label="武将列表">
        {visible.map((officer) => {
          const faction = officer.factionId === null ? undefined : game.factions[officer.factionId];
          const city = officer.cityId === null ? undefined : game.cities[officer.cityId];
          // 君主没有实际忠诚机制，列表用「君主」标识代替忠诚值。
          const isRuler = faction?.rulerId === officer.id;
          // 只在「本城太守空缺」时才提供入口；被禁用的原因走 can()，与 execute() 的拒绝原因同源。
          const appointCommand =
            governorVacant && cityId !== undefined
              ? {
                  type: 'personnel.appoint' as const,
                  officerId: officer.id,
                  post: { kind: 'governor' as const, cityId }
                }
              : null;
          const appointAvailability = appointCommand === null ? null : can(appointCommand);
          return (
            <li key={officer.id} className="officer-row-item">
              <button
                type="button"
                className="officer-row"
                aria-label={`查看 ${officer.name} 详情`}
                onClick={() => setSelectedId(officer.id)}
              >
                <OfficerPortrait
                  officerId={officer.id}
                  name={officer.name}
                  factionColor={faction?.color}
                />
                <span className="officer-identity">
                  <strong>{officer.name}</strong>
                  <span className="officer-meta">
                    {city?.name ?? '未任城'} · {officer.traits.join('／') || '无特技'}
                  </span>
                </span>
                <span className="officer-stats">
                  统 {officer.stats.lead} · 武 {officer.stats.might} · 智 {officer.stats.intel} · 政{' '}
                  {officer.stats.politics} · 魅 {officer.stats.charm}
                </span>
                <span
                  className={`officer-loyalty${isRuler ? ' ruler' : officer.loyalty < 40 ? ' low' : ''}`}
                >
                  {isRuler ? '君主' : `忠 ${officer.loyalty}`}
                </span>
              </button>
              {appointCommand !== null && (
                <button
                  type="button"
                  className="ghost officer-row-action"
                  disabled={appointAvailability?.ok !== true}
                  title={
                    appointAvailability?.ok === true
                      ? `任命 ${officer.name} 为${cityName ?? ''}太守`
                      : (appointAvailability?.message ?? '当前无法任命')
                  }
                  onClick={() => appointGovernor(officer.id)}
                >
                  任太守
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {visible.length === 0 && <p className="muted">没有符合条件的武将。</p>}

      {appointNotice !== null && (
        <p
          className={appointNotice.ok ? 'action-notice' : 'error'}
          role={appointNotice.ok ? 'status' : 'alert'}
        >
          {appointNotice.text}
        </p>
      )}

      {selected !== undefined && (
        <OfficerDetailDialog
          officer={selected}
          state={game}
          balance={data.balance}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}
