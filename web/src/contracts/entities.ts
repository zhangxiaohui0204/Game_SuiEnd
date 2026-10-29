/**
 * 实体契约层（共享内核）：城池 / 势力 / 武将的 Zod schema 与推导类型。
 *
 * 这些实体具有双重身份：既是 data 层数据文件（cities/factions/officers.json）
 * 的加载契约，也是 core GameState 中运行时实体的形状定义。为避免
 * `core → data` 的运行时值依赖（check:arch R4）与校验逻辑漂移，
 * schema 定义上移到本中立层——core 与 data 都单向依赖这里，
 * 本目录不得 import core/data/app（check:arch R5）。
 */
import { z } from 'zod';

// ---------- 基础枚举 ----------

export const TerrainSchema = z.enum(['plain', 'hill', 'mountain', 'river', 'pass', 'desert']);
export type Terrain = z.infer<typeof TerrainSchema>;

export const AptitudeSchema = z.enum(['S', 'A', 'B', 'C']);
export type Aptitude = z.infer<typeof AptitudeSchema>;

// ---------- 城池 ----------

const CityStat = z.number().int().min(0).max(100);

const GarrisonMixSchema = z.object({
  infantry: z.number().int().min(0),
  cavalry: z.number().int().min(0),
  archer: z.number().int().min(0),
  navy: z.number().int().min(0)
});

const GarrisonQualitySchema = z.object({
  rookie: z.number().int().min(0),
  veteran: z.number().int().min(0),
  elite: z.number().int().min(0)
});

export const CitySchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    factionId: z.string().min(1),
    population: z.number().int().min(0),
    morale: CityStat,
    order: CityStat,
    agriculture: CityStat,
    commerce: CityStat,
    defense: CityStat,
    culture: CityStat,
    garrison: z.number().int().min(0),
    training: CityStat,
    food: z.number().min(0),
    gold: z.number().min(0),
    governorId: z.string().min(1).nullable(),
    adjacent: z.array(z.string().min(1)),
    terrain: TerrainSchema,
    siege: z.number().int().min(0),
    /** P4-04a：缺省时按地形推导。 */
    garrisonMix: GarrisonMixSchema.optional(),
    garrisonQuality: GarrisonQualitySchema.optional(),
    /** 可选：当前可征兵役人口；旧档按 serviceCap - garrison 推导。 */
    manpower: z.number().int().min(0).optional()
  })
  .refine((city) => !city.adjacent.includes(city.id), {
    message: 'adjacent 不能包含城池自身',
    path: ['adjacent']
  })
  .refine(
    (city) =>
      city.garrisonMix === undefined ||
      city.garrisonMix.infantry +
        city.garrisonMix.cavalry +
        city.garrisonMix.archer +
        city.garrisonMix.navy ===
        city.garrison,
    { message: 'garrisonMix 总数必须等于 garrison', path: ['garrisonMix'] }
  )
  .refine(
    (city) =>
      city.garrisonQuality === undefined ||
      city.garrisonQuality.rookie + city.garrisonQuality.veteran + city.garrisonQuality.elite ===
        city.garrison,
    { message: 'garrisonQuality 总数必须等于 garrison', path: ['garrisonQuality'] }
  );
export type City = z.infer<typeof CitySchema>;

// ---------- 势力 ----------

export const FactionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rulerId: z.string().min(1),
  /** P2-12 储君；旧档/数据可缺省。 */
  heirId: z.string().min(1).nullable().optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color 必须是 #RRGGBB 格式'),
  prestige: z.number().int().min(0).max(100),
  legitimacy: z.number().int().min(0).max(100),
  /** 可选：势力马匹池；旧档缺省 0。 */
  horses: z.number().int().min(0).optional()
});
export type Faction = z.infer<typeof FactionSchema>;

// ---------- 武将 ----------

export const OfficerSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  factionId: z.string().min(1).nullable(),
  cityId: z.string().min(1).nullable(),
  stats: z.object({
    lead: z.number().int().min(1).max(100),
    might: z.number().int().min(1).max(100),
    intel: z.number().int().min(1).max(100),
    politics: z.number().int().min(1).max(100),
    charm: z.number().int().min(1).max(100)
  }),
  loyalty: z.number().int().min(0).max(100),
  affinity: z.number().int().min(0).max(149),
  traits: z.array(z.string().min(1)),
  troopApt: z.object({
    cavalry: AptitudeSchema,
    infantry: AptitudeSchema,
    archer: AptitudeSchema,
    navy: AptitudeSchema
  }),
  birthYear: z.number().int(),
  /** P2-12 血缘标记；只有血缘武将可被立储。 */
  bloodline: z.boolean().optional(),
  alive: z.boolean(),
  portrait: z.object({ key: z.string().min(1) }).optional()
});
export type Officer = z.infer<typeof OfficerSchema>;
