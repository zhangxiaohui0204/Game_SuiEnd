import { describe, expect, it } from 'vitest';
import { resolveGameBackground, type GameBackgroundInput } from '../../app/game/gameBackground';

const base: GameBackgroundInput = {
  battleCityTerrain: null,
  outcomeKind: null,
  eventId: null,
  activeView: 'map',
  cityTerrain: 'plain'
};

describe('resolveGameBackground', () => {
  it('战报优先：使用战报城市地形与 clear 天气', () => {
    expect(
      resolveGameBackground({
        ...base,
        battleCityTerrain: 'hill',
        outcomeKind: 'victory',
        eventId: 'event.offer',
        activeView: 'diplomacy'
      })
    ).toEqual({ scene: 'battle', context: { terrain: 'hill', weather: 'clear' } });
  });

  it('无战报时终局优先', () => {
    expect(
      resolveGameBackground({
        ...base,
        outcomeKind: 'defeat',
        eventId: 'event.offer',
        activeView: 'diplomacy'
      })
    ).toEqual({ scene: 'ending', context: { endingId: 'defeat' } });
  });

  it('事件弹窗打开时用事件场景', () => {
    expect(
      resolveGameBackground({
        ...base,
        eventId: 'event.famine',
        activeView: 'diplomacy'
      })
    ).toEqual({ scene: 'event', context: { eventId: 'event.famine' } });
  });

  it('外交视图用外交场景', () => {
    expect(resolveGameBackground({ ...base, activeView: 'diplomacy' })).toEqual({
      scene: 'diplomacy',
      context: {}
    });
  });

  it('默认城池场景跟随选中地形', () => {
    expect(resolveGameBackground({ ...base, cityTerrain: 'river' })).toEqual({
      scene: 'city',
      context: { terrain: 'river' }
    });
  });
});
