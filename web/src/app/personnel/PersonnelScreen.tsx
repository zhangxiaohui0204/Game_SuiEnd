/**
 * 人事面板（P3-06）：本势力/在野/俘虏/官职四页签。
 * 列表与筛选是 UI 状态；任命、赏赐、招募、罢免全部走 dispatch。
 */
import { useMemo, useState } from 'react';
import { heldPostOf, listVacantPosts, officeHolderOf, postLabel } from '../../core/offices';
import { talentPool } from '../../core/talent';
import type { Officer, PostRef } from '../../core/types';
import Tabs from '../common/Tabs';
import { formatNumber } from '../format';
import { useGameStore } from '../store/gameStore';
import CaptiveDialog from '../military/CaptiveDialog';
import OfficerDetailDialog from './OfficerDetailDialog';
import OfficerPortrait from './OfficerPortrait';

type Tab = 'faction' | 'unaffiliated' | 'captives' | 'offices';
type SortKey = 'lead' | 'might' | 'intel' | 'politics' | 'charm' | 'loyalty';
type LoyaltyFilter = 'all' | 'high' | 'mid' | 'low';

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'faction', label: '本势力' },
  { id: 'unaffiliated', label: '在野' },
  { id: 'captives', label: '俘虏' },
  { id: 'offices', label: '官职' }
];

const SORT_OPTIONS: Array<{ id: SortKey; label: string }> = [
  { id: 'lead', label: '统率' },
  { id: 'might', label: '武力' },
  { id: 'intel', label: '智力' },
  { id: 'politics', label: '政治' },
  { id: 'charm', label: '魅力' },
  { id: 'loyalty', label: '忠诚' }
];

const LOYALTY_OPTIONS: Array<{ id: LoyaltyFilter; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'high', label: '高 ≥70' },
  { id: 'mid', label: '中 40–69' },
  { id: 'low', label: '低 <40' }
];

function matchesLoyalty(value: number, filter: LoyaltyFilter): boolean {
  if (filter === 'high') {
    return value >= 70;
  }
  if (filter === 'mid') {
    return value >= 40 && value < 70;
  }
  if (filter === 'low') {
    return value < 40;
  }
  return true;
}

function sortValue(officer: Officer, key: SortKey): number {
  return key === 'loyalty' ? officer.loyalty : officer.stats[key];
}

function postKey(post: PostRef): string {
  return post.kind === 'office' ? `office:${post.officeId}` : `governor:${post.cityId}`;
}

export default function PersonnelScreen() {
  const game = useGameStore((state) => state.game);
  const data = useGameStore((state) => state.data);
  const can = useGameStore((state) => state.can);
  const dispatch = useGameStore((state) => state.dispatch);

  const [tab, setTab] = useState<Tab>('faction');
  const [sortKey, setSortKey] = useState<SortKey>('lead');
  const [cityFilter, setCityFilter] = useState('all');
  const [loyalty, setLoyalty] = useState<LoyaltyFilter>('all');
  const [trait, setTrait] = useState('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);
  const [appointingOfficerId, setAppointingOfficerId] = useState<string | null>(null);
  const [appointingPost, setAppointingPost] = useState<PostRef | null>(null);
  const [dismissPending, setDismissPending] = useState<string | null>(null);
  const [captivesOpen, setCaptivesOpen] = useState(false);
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const factionId = game?.playerFactionId ?? '';
  const faction = game?.factions[factionId];
  const factionOfficers = useMemo(
    () =>
      game === null || game === undefined
        ? []
        : Object.values(game.officers).filter(
            (officer) => officer.alive && officer.factionId === factionId
          ),
    [game, factionId]
  );
  const unaffiliated = useMemo(
    () =>
      game === null || game === undefined
        ? []
        : Object.values(game.officers).filter(
            (officer) => officer.alive && officer.factionId === null && officer.cityId !== null
          ),
    [game]
  );
  const captives = useMemo(
    () =>
      game === null || game === undefined
        ? []
        : game.personnel.captives.filter((captive) => captive.holderFactionId === factionId),
    [game, factionId]
  );
  // 贤才池（P5-03/F7）：尚未被发现，只能靠城池内「访贤纳士」寻访出来。
  const talentPoolSize = useMemo(
    () => (game === null || game === undefined ? 0 : talentPool(game).length),
    [game]
  );

  // 80 将列表的“筛选 + 排序”是重派生计算：只在列表源或筛选/排序条件变化时重算。
  const source = tab === 'unaffiliated' ? unaffiliated : factionOfficers;
  const visible = useMemo(
    () =>
      source
        .filter((officer) =>
          tab === 'unaffiliated' ? true : matchesLoyalty(officer.loyalty, loyalty)
        )
        .filter((officer) => cityFilter === 'all' || officer.cityId === cityFilter)
        .filter((officer) => trait === 'all' || officer.traits.includes(trait))
        .sort(
          (a, b) =>
            sortValue(b, sortKey) - sortValue(a, sortKey) ||
            a.name.localeCompare(b.name, 'zh-Hans-CN')
        ),
    [source, tab, loyalty, cityFilter, trait, sortKey]
  );

  if (!game || !data || faction === undefined) {
    return null;
  }

  const cityOptions = Array.from(
    new Map(
      source
        .map((officer) => officer.cityId)
        .filter((id): id is string => id !== null && game.cities[id] !== undefined)
        .map((id) => [id, game.cities[id]?.name ?? id])
    ).entries()
  ).sort((a, b) => a[1].localeCompare(b[1], 'zh-Hans-CN'));
  const traitOptions = [...new Set(source.flatMap((officer) => officer.traits))].sort((a, b) =>
    a.localeCompare(b, 'zh-Hans-CN')
  );

  const selected = selectedId === null ? undefined : game.officers[selectedId];
  const selectedIsRuler =
    selected !== undefined &&
    selected.factionId !== null &&
    game.factions[selected.factionId]?.rulerId === selected.id;
  const selectedPost = selected === undefined ? null : heldPostOf(game, selected.id, factionId);
  const vacantPosts = listVacantPosts(game, factionId, data.balance);
  const selectedVacantPosts =
    selected === undefined
      ? []
      : vacantPosts.filter((post) =>
          post.kind === 'office' ? true : selected.cityId === post.cityId
        );
  const rewardCity =
    selected === undefined || selected.cityId === null ? undefined : game.cities[selected.cityId];
  const rewardCommand =
    selected === undefined || rewardCity === undefined
      ? null
      : { type: 'personnel.reward' as const, officerId: selected.id, cityId: rewardCity.id };
  const rewardAvailability = rewardCommand === null ? null : can(rewardCommand);
  const recruitCities = Object.values(game.cities)
    .filter((city) => city.factionId === factionId)
    .sort((a, b) => b.gold - a.gold || a.id.localeCompare(b.id));
  const recruitCityId =
    selected?.cityId !== null &&
    selected?.cityId !== undefined &&
    game.cities[selected.cityId]?.factionId === factionId
      ? selected.cityId
      : (recruitCities[0]?.id ?? '');
  const recruitGold = data.balance.personnel.recruit.minGold;
  const recruitCommand =
    selected === undefined || recruitCityId === ''
      ? null
      : {
          type: 'personnel.recruit' as const,
          officerId: selected.id,
          cityId: recruitCityId,
          gold: recruitGold
        };
  const recruitAvailability = recruitCommand === null ? null : can(recruitCommand);
  // 招募按钮禁用时，把原因直接显示在操作面板里；只靠 title 悬停玩家很难发现。
  const recruitBlockedReason =
    recruitAvailability === null
      ? '没有可用的招募城池'
      : recruitAvailability.ok === false
        ? recruitAvailability.message
        : null;
  const heirCommand =
    selected === undefined
      ? null
      : faction.heirId === selected.id
        ? { type: 'succession.setHeir' as const, officerId: null }
        : { type: 'succession.setHeir' as const, officerId: selected.id };
  const heirAvailability = heirCommand === null ? null : can(heirCommand);

  // P4-12：一键补任太守（只补空缺，不覆盖现任）
  const governorCommand = { type: 'personnel.appointGovernors' as const };
  const governorAvailability = can(governorCommand);

  const centralPosts: PostRef[] = Object.keys(data.balance.office.central)
    .sort()
    .map((officeId) => ({ kind: 'office', officeId }));
  const governorPosts: PostRef[] = Object.values(game.cities)
    .filter((city) => city.factionId === factionId)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((city) => ({ kind: 'governor', cityId: city.id }));

  const selectTab = (next: Tab): void => {
    setTab(next);
    setSelectedId(null);
    setDetailOpen(false);
    setAppointingOfficerId(null);
    setAppointingPost(null);
    setDismissPending(null);
    setNotice(null);
    setCityFilter('all');
    setTrait('all');
    setLoyalty('all');
  };

  const run = (label: string, command: Parameters<typeof dispatch>[0]): boolean => {
    const result = dispatch(command);
    setNotice(
      result.ok
        ? { tone: 'success', text: `${label}成功` }
        : { tone: 'error', text: `${result.code} · ${result.message}` }
    );
    return result.ok;
  };

  const appoint = (officerId: string, post: PostRef): void => {
    if (run('任命', { type: 'personnel.appoint', officerId, post })) {
      setAppointingOfficerId(null);
      setAppointingPost(null);
    }
  };

  const postHolderName = (post: PostRef): string | null => {
    if (post.kind === 'office') {
      const holderId = officeHolderOf(game, factionId, post.officeId);
      return holderId === null ? null : (game.officers[holderId]?.name ?? holderId);
    }
    const city = game.cities[post.cityId];
    return city?.governorId === null || city?.governorId === undefined
      ? null
      : (game.officers[city.governorId]?.name ?? city.governorId);
  };

  const appointCandidates = (post: PostRef): Officer[] =>
    factionOfficers
      .filter((officer) => can({ type: 'personnel.appoint', officerId: officer.id, post }).ok)
      .sort((a, b) => b.stats.politics - a.stats.politics || a.id.localeCompare(b.id));

  return (
    <section className="personnel-screen" aria-label="人事面板">
      <header className="personnel-screen-head">
        <div>
          <p className="eyebrow">人事</p>
          <h2>文武百官</h2>
          <p className="muted">
            本势力/在野/俘虏/官职四页签；点选武将查看详情，再任命、赏赐或招募。空缺位置
            见顶部「可任命空缺」，点它直接跳到官职页。
          </p>
        </div>
        <div className="personnel-screen-meta">
          <span className="chip">本势力 {factionOfficers.length}</span>
          <span className="chip">在野 {unaffiliated.length}</span>
          <span className="chip">俘虏 {captives.length}</span>
          <span className="chip" title="尚未被寻访出来的贤才，需在城池详情 → 人事页「访贤纳士」">
            贤才池 {talentPoolSize}
          </span>
          {/*
            空缺必须常驻可见：仅靠「结束回合」检查清单的 warning 会被「本月不再提示」一键隐藏，
            玩家因此不知道还有哪些位置空着。这里统计的是「可任命空缺」（listVacantPosts 口径），
            与「一键补任」「任命」按钮同源。checklist 走 validGovernorOf 是对结算中间态的防御，
            合法状态下两者等价——不要为了「看起来统一」去替换其中任何一处。
          */}
          {vacantPosts.length > 0 ? (
            <button
              type="button"
              className="chip chip-action"
              title="点击查看空缺的中央官职与太守位"
              onClick={() => selectTab('offices')}
            >
              可任命空缺 {vacantPosts.length}
            </button>
          ) : (
            <span className="chip">官职齐备</span>
          )}
        </div>
      </header>

      <Tabs
        items={TABS.map((item) => ({
          value: item.id,
          label: item.label,
          count:
            item.id === 'captives'
              ? captives.length
              : item.id === 'offices'
                ? vacantPosts.length
                : undefined
        }))}
        value={tab}
        onChange={selectTab}
        label="人事分页"
        className="personnel-tabs"
        tabClassName="personnel-tab"
      />

      {notice !== null && (
        <p
          className={notice.tone === 'error' ? 'error' : 'action-notice'}
          role={notice.tone === 'error' ? 'alert' : 'status'}
        >
          {notice.text}
        </p>
      )}

      {tab === 'offices' ? (
        <section className="personnel-offices" aria-label="官职列表">
          <div className="personnel-office-columns">
            <div>
              <h3>中央官职</h3>
              {centralPosts.map((post) => {
                const holder = postHolderName(post);
                return (
                  <div className="office-row" key={postKey(post)}>
                    <span>{postLabel(post, game, data.balance)}</span>
                    <strong>{holder ?? '空缺'}</strong>
                    {holder === null ? (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setAppointingPost(post)}
                      >
                        任命
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="ghost"
                        onClick={() =>
                          setDismissPending(
                            post.kind === 'office'
                              ? (officeHolderOf(game, factionId, post.officeId) ?? null)
                              : (game.cities[post.cityId]?.governorId ?? null)
                          )
                        }
                      >
                        罢免
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
            <div>
              <div className="office-head">
                <h3>太守</h3>
                <button
                  type="button"
                  className="ghost"
                  disabled={!governorAvailability.ok}
                  title={
                    governorAvailability.ok
                      ? '为全部空缺太守位挑本城能力最高的武将'
                      : governorAvailability.message
                  }
                  onClick={() => run('一键补任太守', governorCommand)}
                >
                  一键补任
                </button>
              </div>
              <div className="office-governor-list">
                {governorPosts.map((post) => {
                  const holder = postHolderName(post);
                  return (
                    <div className="office-row" key={postKey(post)}>
                      <span>{postLabel(post, game, data.balance)}</span>
                      <strong>{holder ?? '空缺'}</strong>
                      {holder === null ? (
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setAppointingPost(post)}
                        >
                          任命
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ghost"
                          onClick={() =>
                            post.kind === 'governor' &&
                            setDismissPending(game.cities[post.cityId]?.governorId ?? null)
                          }
                        >
                          罢免
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {appointingPost !== null && (
            <div className="office-appoint" role="dialog" aria-label="选择任命武将">
              <header>
                <h3>任命：{postLabel(appointingPost, game, data.balance)}</h3>
                <button type="button" className="ghost" onClick={() => setAppointingPost(null)}>
                  取消
                </button>
              </header>
              <div className="office-candidate-list">
                {appointCandidates(appointingPost).length === 0 ? (
                  <p className="muted">没有符合条件且可任命的武将。</p>
                ) : (
                  appointCandidates(appointingPost).map((officer) => (
                    <button
                      key={officer.id}
                      type="button"
                      className="office-candidate"
                      onClick={() => appoint(officer.id, appointingPost)}
                    >
                      <strong>{officer.name}</strong>
                      <span>
                        {game.cities[officer.cityId ?? '']?.name ?? '未任城'} · 政治{' '}
                        {officer.stats.politics}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {dismissPending !== null && (
            <div className="office-confirm" role="alertdialog" aria-label="确认罢免">
              <p>确认罢免{game.officers[dismissPending]?.name ?? dismissPending}？</p>
              <div className="policy-confirm-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    if (run('罢免', { type: 'personnel.dismiss', officerId: dismissPending })) {
                      setDismissPending(null);
                    }
                  }}
                >
                  确认
                </button>
                <button type="button" className="ghost" onClick={() => setDismissPending(null)}>
                  取消
                </button>
              </div>
            </div>
          )}
        </section>
      ) : tab === 'captives' ? (
        <section className="personnel-captives" aria-label="俘虏列表">
          {captives.length === 0 ? (
            <p className="muted">当前没有俘虏。</p>
          ) : (
            <div className="personnel-captive-list" role="list">
              {captives.map((captive) => {
                const officer = game.officers[captive.officerId];
                return (
                  <div className="personnel-captive-row" role="listitem" key={captive.officerId}>
                    <OfficerPortrait
                      officerId={captive.officerId}
                      name={officer?.name ?? captive.officerId}
                    />
                    <span>
                      <strong>{officer?.name ?? captive.officerId}</strong>
                      <small>
                        {game.factions[captive.originalFactionId ?? '']?.name ?? '不明'} ·{' '}
                        {game.cities[captive.cityId]?.name ?? captive.cityId}
                      </small>
                    </span>
                  </div>
                );
              })}
            </div>
          )}
          <button
            type="button"
            className="primary"
            disabled={captives.length === 0}
            title={captives.length === 0 ? '当前没有俘虏' : '打开俘虏处理'}
            onClick={() => setCaptivesOpen(true)}
          >
            处理俘虏
          </button>
        </section>
      ) : (
        <div className="personnel-browser">
          <aside className="personnel-list-panel" aria-label="武将筛选列表">
            <div className="personnel-filters">
              <div className="filter-group" role="group" aria-label="排序">
                <span className="filter-label">排序</span>
                <div className="chips">
                  {SORT_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`chip-button${sortKey === option.id ? ' active' : ''}`}
                      aria-pressed={sortKey === option.id}
                      onClick={() => setSortKey(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="filter-group" role="group" aria-label="城池筛选">
                <span className="filter-label">城池</span>
                <div className="chips">
                  <button
                    type="button"
                    className={`chip-button${cityFilter === 'all' ? ' active' : ''}`}
                    aria-pressed={cityFilter === 'all'}
                    onClick={() => setCityFilter('all')}
                  >
                    全部
                  </button>
                  {cityOptions.map(([id, name]) => (
                    <button
                      key={id}
                      type="button"
                      className={`chip-button${cityFilter === id ? ' active' : ''}`}
                      aria-pressed={cityFilter === id}
                      onClick={() => setCityFilter(id)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </div>
              <div className="filter-group" role="group" aria-label="忠诚筛选">
                <span className="filter-label">忠诚</span>
                <div className="chips">
                  {LOYALTY_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`chip-button${loyalty === option.id ? ' active' : ''}`}
                      aria-pressed={loyalty === option.id}
                      onClick={() => setLoyalty(option.id)}
                    >
                      {option.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="filter-group" role="group" aria-label="特技筛选">
                <span className="filter-label">特技</span>
                <div className="chips">
                  <button
                    type="button"
                    className={`chip-button${trait === 'all' ? ' active' : ''}`}
                    aria-pressed={trait === 'all'}
                    onClick={() => setTrait('all')}
                  >
                    不限
                  </button>
                  {traitOptions.map((item) => (
                    <button
                      key={item}
                      type="button"
                      className={`chip-button${trait === item ? ' active' : ''}`}
                      aria-pressed={trait === item}
                      onClick={() => setTrait(item)}
                    >
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <ul
              className="officer-list"
              aria-label={tab === 'unaffiliated' ? '在野武将' : '武将列表'}
            >
              {visible.map((officer) => {
                const city = officer.cityId === null ? undefined : game.cities[officer.cityId];
                const officerFaction =
                  officer.factionId === null ? undefined : game.factions[officer.factionId];
                // 君主没有实际忠诚机制，列表用「君主」标识代替忠诚值。
                const isRuler = officerFaction?.rulerId === officer.id;
                return (
                  <li key={officer.id}>
                    <button
                      type="button"
                      className={`officer-row${selectedId === officer.id ? ' selected' : ''}`}
                      aria-label={`查看 ${officer.name} 详情`}
                      onClick={() => {
                        setSelectedId(officer.id);
                        setDetailOpen(false);
                        setAppointingOfficerId(null);
                      }}
                    >
                      <OfficerPortrait
                        officerId={officer.id}
                        name={officer.name}
                        factionColor={officerFaction?.color}
                      />
                      <span className="officer-identity">
                        <strong>{officer.name}</strong>
                        <span className="officer-meta">
                          {city?.name ?? '未任城'} · {officer.traits.join('／') || '无特技'}
                        </span>
                      </span>
                      <span className="officer-stats">
                        统 {officer.stats.lead} · 武 {officer.stats.might} · 智{' '}
                        {officer.stats.intel} · 政 {officer.stats.politics} · 魅{' '}
                        {officer.stats.charm}
                      </span>
                      <span
                        className={`officer-loyalty${isRuler ? ' ruler' : officer.loyalty < 40 ? ' low' : ''}`}
                      >
                        {isRuler ? '君主' : `忠 ${officer.loyalty}`}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 && (
              <p className="muted">
                {tab === 'unaffiliated' && talentPoolSize > 0
                  ? `暂无在野武将；尚有 ${talentPoolSize} 名贤才未出仕，可在城池详情 → 人事页「访贤纳士」。`
                  : '没有符合条件的武将。'}
              </p>
            )}
          </aside>

          <aside className="personnel-action-panel" aria-label="武将操作">
            {selected === undefined ? (
              <p className="muted">从左侧点选一名武将查看详情与操作。</p>
            ) : (
              <>
                <header className="personnel-selected-head">
                  <h3>{selected.name}</h3>
                  <span className="chip">
                    {selectedIsRuler ? '君主' : `忠 ${selected.loyalty}`} ·{' '}
                    {game.cities[selected.cityId ?? '']?.name ?? '未任城'}
                  </span>
                </header>
                <dl className="facts">
                  <div>
                    <dt>五维</dt>
                    <dd>
                      统 {selected.stats.lead} / 武 {selected.stats.might} / 智{' '}
                      {selected.stats.intel} / 政 {selected.stats.politics} / 魅{' '}
                      {selected.stats.charm}
                    </dd>
                  </div>
                  <div>
                    <dt>适性</dt>
                    <dd>
                      骑 {selected.troopApt.cavalry} · 步 {selected.troopApt.infantry} · 弓{' '}
                      {selected.troopApt.archer} · 水 {selected.troopApt.navy}
                    </dd>
                  </div>
                  <div>
                    <dt>特技</dt>
                    <dd>{selected.traits.join('、') || '无'}</dd>
                  </div>
                  <div>
                    <dt>当前职务</dt>
                    <dd>
                      {selectedPost === null ? '无' : postLabel(selectedPost, game, data.balance)}
                    </dd>
                  </div>
                  <div>
                    <dt>储君</dt>
                    <dd>
                      {faction.heirId === null || faction.heirId === undefined
                        ? '未立储'
                        : (game.officers[faction.heirId]?.name ?? faction.heirId)}
                    </dd>
                  </div>
                </dl>

                <div className="personnel-selected-actions">
                  <button type="button" className="ghost" onClick={() => setDetailOpen(true)}>
                    {selectedIsRuler ? '查看详情' : '查看详情 / 忠诚为何'}
                  </button>

                  {tab === 'faction' && (
                    <>
                      <button
                        type="button"
                        className="primary"
                        disabled={rewardAvailability?.ok !== true}
                        title={
                          rewardAvailability === null
                            ? '该武将不在可赏赐的城池'
                            : rewardAvailability.ok === false
                              ? rewardAvailability.message
                              : undefined
                        }
                        onClick={() => {
                          if (rewardCommand !== null) {
                            run('赏赐', rewardCommand);
                          }
                        }}
                      >
                        赏赐
                      </button>
                      {selectedPost !== null ? (
                        <button
                          type="button"
                          className="ghost"
                          onClick={() => setDismissPending(selected.id)}
                        >
                          罢免
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="ghost"
                          disabled={selectedVacantPosts.length === 0}
                          title={
                            selectedVacantPosts.length === 0
                              ? '当前没有可任命的空缺职务'
                              : '选择中央官职或本城太守'
                          }
                          onClick={() => setAppointingOfficerId(selected.id)}
                        >
                          任命
                        </button>
                      )}
                      {selected.bloodline === true && heirCommand !== null && (
                        <button
                          type="button"
                          className="ghost"
                          disabled={heirAvailability?.ok !== true}
                          title={
                            heirAvailability?.ok === false
                              ? heirAvailability.message
                              : faction.heirId === selected.id
                                ? '撤销当前储君'
                                : '立为储君'
                          }
                          onClick={() => {
                            run(faction.heirId === selected.id ? '撤销储君' : '立储', heirCommand);
                          }}
                        >
                          {faction.heirId === selected.id ? '撤销储君' : '立储'}
                        </button>
                      )}
                    </>
                  )}

                  {tab === 'unaffiliated' && (
                    <button
                      type="button"
                      className="primary"
                      disabled={recruitAvailability?.ok !== true}
                      title={
                        recruitAvailability === null
                          ? '没有可用的招募城池'
                          : recruitAvailability.ok === false
                            ? recruitAvailability.message
                            : `招募至${game.cities[recruitCityId]?.name ?? '城池'}，礼金 ${formatNumber(recruitGold)}`
                      }
                      onClick={() => {
                        // 招募成功后该武将已入仕，不应继续留在「在野」选中态，
                        // 否则右侧会显示「目标不是可招募的在野武将」与成功提示自相矛盾。
                        if (recruitCommand !== null && run('招募', recruitCommand)) {
                          setSelectedId(null);
                        }
                      }}
                    >
                      招募
                    </button>
                  )}
                </div>

                {tab === 'unaffiliated' && recruitBlockedReason !== null && (
                  <p className="error personnel-action-hint" role="status">
                    暂不可招募：{recruitBlockedReason}
                  </p>
                )}

                {appointingOfficerId === selected.id && (
                  <div className="personnel-appoint-list" aria-label="可任命职务">
                    <h4>选择职务</h4>
                    {selectedVacantPosts.length === 0 ? (
                      <p className="muted">当前没有该武将可任命的空缺职务。</p>
                    ) : (
                      selectedVacantPosts.map((post) => {
                        const availability = can({
                          type: 'personnel.appoint',
                          officerId: selected.id,
                          post
                        });
                        return (
                          <button
                            key={postKey(post)}
                            type="button"
                            className="ghost"
                            disabled={!availability.ok}
                            title={availability.ok ? undefined : availability.message}
                            onClick={() => appoint(selected.id, post)}
                          >
                            {postLabel(post, game, data.balance)}
                          </button>
                        );
                      })
                    )}
                  </div>
                )}

                {dismissPending === selected.id && (
                  <div className="office-confirm" role="alertdialog" aria-label="确认罢免">
                    <p>确认罢免{selected.name}？</p>
                    <div className="policy-confirm-actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          if (run('罢免', { type: 'personnel.dismiss', officerId: selected.id })) {
                            setDismissPending(null);
                          }
                        }}
                      >
                        确认
                      </button>
                      <button
                        type="button"
                        className="ghost"
                        onClick={() => setDismissPending(null)}
                      >
                        取消
                      </button>
                    </div>
                  </div>
                )}
              </>
            )}
          </aside>
        </div>
      )}

      {selected !== undefined && detailOpen && (
        <OfficerDetailDialog
          officer={selected}
          state={game}
          balance={data.balance}
          onClose={() => setDetailOpen(false)}
        />
      )}

      <CaptiveDialog open={captivesOpen} onOpenChange={setCaptivesOpen} />
    </section>
  );
}
