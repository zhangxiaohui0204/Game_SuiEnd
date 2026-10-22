/**
 * 人事月度结算（P2-01）：忠诚、闲置、低忠诚出走/叛变。
 * 随机数只从 personnel fork 派生；遍历顺序固定，固定种子可复现。
 */
import type { Balance } from '../data/schemas';
import { appendLog } from './log';
import { aggregatePolicyModifiers } from './modifiers';
import { affinityGap, assignmentOf, careerOf, rollFork } from './personnel';
import type { DomainEvent, GameDate, GameState } from './types';

export interface PersonnelSettlement {
  state: GameState;
  events: DomainEvent[];
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

export function settlePersonnel(
  state: GameState,
  balance: Balance,
  date: GameDate = state.date
): PersonnelSettlement {
  let cities = state.cities;
  let officers = state.officers;
  let rng = state.rng;
  let log = state.log;
  const careers = { ...state.personnel.officers };
  const events: DomainEvent[] = [];
  const policyLoyalty = new Map<string, number>();
  let changed = false;

  for (const officerId of Object.keys(officers).sort()) {
    const officer = officers[officerId];
    if (officer === undefined || !officer.alive || officer.factionId === null) {
      continue;
    }
    const faction = state.factions[officer.factionId];
    if (faction === undefined || faction.rulerId === officerId) {
      continue;
    }
    const ruler = officers[faction.rulerId];
    if (ruler === undefined) {
      continue;
    }

    const career = careerOf(state, officerId);
    const inArmy = Object.values(state.armies).some(
      (army) => army.leaderId === officerId || army.deputyIds.includes(officerId)
    );
    const isGovernor = Object.values(cities).some(
      (city) => city.governorId === officerId && city.factionId === faction.id
    );
    const idleMonths =
      isGovernor || inArmy || career.officeId !== null
        ? 0
        : Math.min(career.idleMonths + 1, balance.loyalty.idleMonthsMax);

    // 俸禄先扣款再算忠诚：金不足视为欠薪，不扣金并计入 negative 分项。
    const assignment = assignmentOf(state, officerId, balance, cities);
    const officeBonus =
      assignment === null ? 0 : Math.min(assignment.loyaltyBonus, balance.loyalty.officeBonusMax);
    let salaryDelta = 0;
    if (assignment !== null && assignment.salary > 0) {
      const payer = assignment.cityId === null ? undefined : cities[assignment.cityId];
      if (
        payer !== undefined &&
        payer.factionId === faction.id &&
        payer.gold >= assignment.salary
      ) {
        cities = {
          ...cities,
          [payer.id]: { ...payer, gold: payer.gold - assignment.salary }
        };
      } else {
        salaryDelta = -balance.loyalty.salaryPenalty;
        log = appendLog({ ...state, log }, `${officer.name}欠薪`, date);
      }
    }

    let policyBonus = policyLoyalty.get(faction.id);
    if (policyBonus === undefined) {
      policyBonus = aggregatePolicyModifiers(state, faction.id, balance).loyalty;
      policyLoyalty.set(faction.id, policyBonus);
    }

    const gap = affinityGap(officer.affinity, ruler.affinity);
    const delta = round1(
      (balance.loyalty.regressionBase - officer.loyalty) * balance.loyalty.regressionRate +
        ruler.stats.charm / balance.loyalty.charmDivisor +
        balance.loyalty.affinityRange * (1 - (2 * gap) / balance.loyalty.affinityGapMax) +
        faction.prestige / balance.loyalty.prestigeDivisor -
        Math.min(idleMonths, balance.loyalty.idlePenaltyMax) +
        officeBonus +
        salaryDelta +
        policyBonus
    );
    const loyalty = clamp(Math.round(officer.loyalty + delta), 0, 100);
    changed = changed || loyalty !== officer.loyalty;

    let nextOfficer = { ...officer, loyalty };
    let nextCareer = { ...career, idleMonths };

    if (loyalty < balance.loyalty.leaveThreshold && !inArmy) {
      const chance = clamp(
        (balance.loyalty.leaveThreshold - loyalty) * balance.loyalty.leaveScale,
        balance.loyalty.leaveMinChance,
        balance.loyalty.leaveMaxChance
      );
      const [roll, nextRng] = rollFork(rng, `personnel.leave.${officerId}`);
      rng = nextRng;
      if (roll < chance) {
        const eventType =
          loyalty < balance.loyalty.betrayThreshold ? 'officer.betrayed' : 'officer.left';
        events.push({
          type: eventType,
          officerId,
          factionId: officer.factionId
        });
        nextOfficer = { ...nextOfficer, factionId: null };
        nextCareer = { ...nextCareer, officeId: null };
        if (isGovernor) {
          cities = Object.fromEntries(
            Object.entries(cities).map(([cityId, city]) => [
              cityId,
              city.governorId === officerId ? { ...city, governorId: null } : city
            ])
          );
        }
        log = appendLog(
          { ...state, log },
          eventType === 'officer.betrayed'
            ? `${officer.name}背叛${faction.name}，成为在野`
            : `${officer.name}离开${faction.name}，成为在野`,
          date
        );
      }
    }

    officers = { ...officers, [officerId]: nextOfficer };
    careers[officerId] = nextCareer;
  }

  if (!changed && events.length === 0) {
    log = appendLog({ ...state, log }, '人事：本月忠诚无变化', date);
  }

  return {
    state: {
      ...state,
      cities,
      officers,
      personnel: { ...state.personnel, officers: careers },
      rng,
      log
    },
    events
  };
}
