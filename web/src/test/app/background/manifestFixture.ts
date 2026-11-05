/** 背景图测试用的合法 manifest（与 spec §3.6 的字段顺序一致）。 */
import type { BackgroundManifest } from '../../../app/background/manifestSchema';

export function createManifestFixture(): BackgroundManifest {
  return {
    version: 1,
    default: 'main/main_default.webp',
    fallback: 'linear-gradient(180deg, #171512 0%, #2a231b 100%)',
    scenes: {
      main: {
        default: 'main/main_default.webp',
        bySeason: {
          spring: 'main/main_spring.webp',
          winter: 'main/main_winter.webp'
        }
      },
      city: {
        default: 'city/city_plain.webp',
        byTerrain: {
          plain: 'city/city_plain.webp',
          hill: 'city/city_hill.webp',
          mountain: 'city/city_mountain.webp',
          river: 'city/city_river.webp',
          pass: 'city/city_mountain.webp',
          desert: 'city/city_plain.webp'
        }
      },
      battle: {
        default: 'battle/battle_default.webp',
        byTerrainWeather: {
          plain_clear: 'battle/battle_plain_clear.webp'
        }
      },
      event: {
        default: 'event/event_default.webp',
        byEvent: {
          famine: 'event/event_famine.webp'
        }
      },
      diplomacy: {
        default: 'diplomacy/diplomacy_default.webp'
      },
      ending: {
        default: 'ending/ending_default.webp',
        byEnding: {
          victory: 'ending/ending_victory.webp'
        }
      }
    }
  };
}
