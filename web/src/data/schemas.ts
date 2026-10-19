import { z } from 'zod';

// ---------- 基础枚举 ----------

export const TerrainSchema = z.enum(['plain', 'hill', 'mountain', 'river', 'pass', 'desert']);
export type Terrain = z.infer<typeof TerrainSchema>;

export const AptitudeSchema = z.enum(['S', 'A', 'B', 'C']);
export type Aptitude = z.infer<typeof AptitudeSchema>;

// ---------- 城池 ----------

const CityStat = z.number().int().min(0).max(100);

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
    siege: z.number().int().min(0)
  })
  .refine((city) => !city.adjacent.includes(city.id), {
    message: 'adjacent 不能包含城池自身',
    path: ['adjacent']
  });
export type City = z.infer<typeof CitySchema>;

// ---------- 势力 ----------

export const FactionSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  rulerId: z.string().min(1),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color 必须是 #RRGGBB 格式'),
  prestige: z.number().int().min(0).max(100),
  legitimacy: z.number().int().min(0).max(100)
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
  alive: z.boolean(),
  portrait: z.object({ key: z.string().min(1) }).optional()
});
export type Officer = z.infer<typeof OfficerSchema>;

// ---------- 平衡系数（数值锚点见 GAME_DESIGN 第 5 节，调参只改 JSON） ----------

export const BalanceSchema = z.object({
  seasonCoeff: z.object({
    spring: z.number().min(0).max(3),
    summer: z.number().min(0).max(3),
    autumn: z.number().min(0).max(3),
    winter: z.number().min(0).max(3)
  }),
  income: z.object({
    foodPerAgrPop: z.number().positive(),
    goldPerComPop: z.number().positive(),
    moraleScale: z.number().positive(),
    orderScale: z.number().positive()
  }),
  combat: z.object({
    casualtySlope: z.number().positive(),
    casualtyExponent: z.number().positive(),
    minCasualty: z.number().min(0).max(1),
    maxCasualty: z.number().min(0).max(1),
    siegeDefenseDivisor: z.number().positive()
  }),
  loyalty: z.object({
    regressionBase: z.number().min(0).max(100),
    regressionRate: z.number().min(0).max(1),
    officeBonusMax: z.number().min(0),
    salaryPenalty: z.number().min(0),
    charmDivisor: z.number().positive(),
    prestigeDivisor: z.number().positive(),
    idlePenaltyMax: z.number().min(0)
  })
});
export type Balance = z.infer<typeof BalanceSchema>;

// ---------- 汇总 ----------

export interface GameFiles {
  cities: unknown[];
  factions: unknown[];
  officers: unknown[];
  balance: unknown;
}

export interface GameData {
  cities: City[];
  factions: Faction[];
  officers: Officer[];
  balance: Balance;
}
