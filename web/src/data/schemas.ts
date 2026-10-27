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

// ---------- 城池内政指令（P1-04：每城每月 1 条） ----------

/** 城池指令可作用的属性；与 City 字段同名，便于统一读写。 */
export const CityStatNameSchema = z.enum([
  'agriculture',
  'commerce',
  'defense',
  'culture',
  'morale',
  'order',
  'training'
]);
export type CityStatName = z.infer<typeof CityStatNameSchema>;

const CityActionConfigSchema = z.object({
  name: z.string().min(1),
  /** 主加成的城池属性；征兵等不直接加属性的指令为 null。 */
  stat: CityStatNameSchema.nullable(),
  goldCost: z.number().min(0),
  foodCost: z.number().min(0),
  baseMin: z.number().min(0),
  baseMax: z.number().min(0),
  /** 附带民心变化（征兵为负）；缺省视为 0。 */
  moraleMin: z.number().min(-100).max(100).optional(),
  moraleMax: z.number().min(-100).max(100).optional(),
  /** 执行所需的最低驻军（屯田占用兵力）；缺省视为 0。 */
  minGarrison: z.number().min(0).optional(),
  /** 征兵量占兵役上限的比例；非征兵指令缺省为 0。 */
  recruitShare: z.number().min(0).max(1).optional(),
  /** 一次性粮产占当月粮产的比例（屯田）；缺省为 0。 */
  foodYieldRatio: z.number().min(0).max(1).optional(),
  /** 被围困时是否禁止执行（修城）；缺省视为 false。 */
  blockedWhenSieged: z.boolean().optional(),
  /** P4-04a 练兵质量升级；仅 drill 使用。 */
  qualityUpgrade: z
    .object({
      veteranAtTraining: z.number().min(0).max(100),
      veteranShare: z.number().min(0).max(1),
      eliteAtTraining: z.number().min(0).max(100),
      eliteShare: z.number().min(0).max(1)
    })
    .optional()
});

const TroopWeightsSchema = z.object({
  infantry: z.number().min(0).max(1),
  cavalry: z.number().min(0).max(1),
  archer: z.number().min(0).max(1),
  navy: z.number().min(0).max(1)
});

const FactionTraitSchema = z.object({
  initialHorses: z.number().int().min(0),
  horseRegen: z.number().int().min(0),
  horseCap: z.number().int().min(0),
  horsesPerCavalry: z.number().min(0),
  recruitMix: TroopWeightsSchema.optional()
});

export const CityActionMapSchema = z.object({
  reclaim: CityActionConfigSchema,
  commerce: CityActionConfigSchema,
  fortify: CityActionConfigSchema,
  recruit: CityActionConfigSchema,
  drill: CityActionConfigSchema,
  relief: CityActionConfigSchema,
  patrol: CityActionConfigSchema,
  school: CityActionConfigSchema,
  farm: CityActionConfigSchema
});
export type CityActionConfig = z.infer<typeof CityActionConfigSchema>;

// ---------- 地图（P1-05） ----------

/** 等距经纬度投影参数：把经纬度线性映射到 SVG 视口。 */
export const ProjectionSchema = z
  .object({
    lonMin: z.number().min(-180).max(180),
    lonMax: z.number().min(-180).max(180),
    latMin: z.number().min(-90).max(90),
    latMax: z.number().min(-90).max(90),
    width: z.number().positive(),
    height: z.number().positive(),
    padding: z.number().min(0).optional()
  })
  .superRefine((value, ctx) => {
    if (value.lonMax <= value.lonMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'lonMax 必须大于 lonMin',
        path: ['lonMax']
      });
    }
    if (value.latMax <= value.latMin) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'latMax 必须大于 latMin',
        path: ['latMax']
      });
    }
    const padding = value.padding ?? 0;
    if (padding * 2 >= Math.min(value.width, value.height)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'padding 过大，可用绘图区必须为正',
        path: ['padding']
      });
    }
  });

export const MapCityNodeSchema = z.object({
  lon: z.number().min(-180).max(180),
  lat: z.number().min(-90).max(90),
  /** 标签相对节点的像素偏移，避免遮住道路。 */
  label: z.object({ dx: z.number().optional(), dy: z.number().optional() }).optional()
});

export const MapRoadSchema = z.object({
  from: z.string().min(1),
  to: z.string().min(1),
  /** land=陆路，pass=关隘/山道，river=沿河或渡口路线；仅用于表现层，不参与规则。 */
  kind: z.enum(['land', 'river', 'pass']),
  /** 经纬度折线控制点（不含端点），用于让道路沿河谷/关隘走。 */
  waypoints: z.array(z.tuple([z.number(), z.number()])).optional()
});

export const MapRiverSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  points: z.array(z.tuple([z.number(), z.number()])).min(2)
});

export const MapSchema = z.object({
  id: z.string().min(1),
  projection: ProjectionSchema,
  cities: z.record(z.string(), MapCityNodeSchema),
  roads: z.array(MapRoadSchema),
  rivers: z.array(MapRiverSchema).optional()
});
export type MapProjection = z.infer<typeof ProjectionSchema>;
export type MapCityNode = z.infer<typeof MapCityNodeSchema>;
export type MapRoad = z.infer<typeof MapRoadSchema>;
export type MapRiver = z.infer<typeof MapRiverSchema>;
export type MapData = z.infer<typeof MapSchema>;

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

// ---------- 平衡系数（数值锚点见 GAME_DESIGN 第 5 节，调参只改 JSON） ----------

const POLICY_MODIFIER_KEYS = [
  'goldIncome',
  'foodIncome',
  'morale',
  'loyalty',
  'recruitChance',
  'defense',
  'attack',
  'moveSpeed',
  'supplyCost',
  'buildSpeed',
  'populationGrowth',
  'order'
] as const;

const HistoryDateSchema = z.object({
  year: z.number().int().positive(),
  month: z.number().int().min(1).max(12)
});

const HistoryOwnerSchema = z.object({
  cityId: z.string().min(1),
  factionId: z.string().min(1)
});

const HistoryConditionsSchema = z.object({
  cityOwner: z.array(HistoryOwnerSchema).optional(),
  cityNotOwner: z.array(HistoryOwnerSchema).optional(),
  minCities: z.number().int().min(0).optional(),
  maxCities: z.number().int().min(0).optional(),
  relationBelow: z
    .object({
      targetFactionId: z.string().min(1),
      value: z.number().min(-100).max(100)
    })
    .optional(),
  flag: z.string().min(1).optional(),
  notFlag: z.string().min(1).optional()
});

const HistoryAnchorSchema = z.object({
  id: z.string().min(1),
  factionId: z.string().min(1),
  weight: z.number().min(0).max(100),
  window: z.object({
    from: HistoryDateSchema,
    to: HistoryDateSchema
  }),
  conditions: HistoryConditionsSchema,
  targetCityId: z.string().min(1),
  setFlag: z.string().min(1).optional(),
  scheduleEvent: z
    .object({
      eventId: z.string().min(1),
      months: z.number().int().positive()
    })
    .optional(),
  breakEffect: z
    .object({
      grudgeTargetCityId: z.string().min(1),
      value: z.number().min(0).max(100),
      months: z.number().int().min(0)
    })
    .optional()
});

const EventKeySchema = z
  .string()
  .min(1)
  .regex(/^[a-z][a-z0-9_]*$/, '事件/选项 ID 只能使用小写字母、数字与下划线');

const EventConditionsSchema = z
  .object({
    minCities: z.number().int().min(0).optional(),
    maxCities: z.number().int().min(0).optional(),
    minGold: z.number().min(0).optional(),
    minFood: z.number().min(0).optional(),
    minPrestige: z.number().min(0).max(100).optional(),
    maxMorale: z.number().min(0).max(100).optional(),
    relationBelow: z
      .object({
        targetFactionId: z.string().min(1),
        value: z.number().min(-100).max(100)
      })
      .strict()
      .optional(),
    flag: z.string().min(1).optional(),
    notFlag: z.string().min(1).optional()
  })
  .strict();

const EventEffectsSchema = z
  .object({
    gold: z.number().int().optional(),
    food: z.number().int().optional(),
    morale: z.number().optional(),
    order: z.number().optional(),
    loyalty: z.number().optional(),
    prestige: z.number().optional(),
    legitimacy: z.number().optional(),
    relation: z
      .object({
        targetFactionId: z.string().min(1),
        delta: z.number()
      })
      .strict()
      .optional(),
    setFlag: z.string().min(1).optional(),
    clearFlag: z.string().min(1).optional(),
    schedule: z
      .object({
        eventId: EventKeySchema,
        months: z.number().int().positive()
      })
      .strict()
      .optional()
  })
  .strict();

const EventOptionSchema = z
  .object({
    id: EventKeySchema,
    label: z.string().min(1),
    description: z.string().min(1),
    effects: EventEffectsSchema
  })
  .strict();

const EventConfigSchema = z
  .object({
    id: EventKeySchema,
    category: z.enum(['historical', 'random', 'fallback']),
    /** 随机事件权重；缺省 1。 */
    weight: z.number().positive().optional(),
    name: z.string().min(1),
    description: z.string().min(1),
    scheduledOnly: z.boolean().optional(),
    /** P4-02：条件被破坏时的通用降级事件。 */
    fallbackEventId: EventKeySchema.optional(),
    conditions: EventConditionsSchema,
    options: z.array(EventOptionSchema).min(2).max(4)
  })
  .strict()
  .superRefine((event, ctx) => {
    if (
      event.conditions.minCities !== undefined &&
      event.conditions.maxCities !== undefined &&
      event.conditions.minCities > event.conditions.maxCities
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'minCities 不能大于 maxCities',
        path: ['conditions', 'minCities']
      });
    }
    const optionIds = new Set<string>();
    event.options.forEach((option, index) => {
      if (optionIds.has(option.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `事件选项 ID 重复：${option.id}`,
          path: ['options', index, 'id']
        });
      }
      optionIds.add(option.id);
    });
  });

export const BalanceSchema = z
  .object({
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
      siegeDefenseDivisor: z.number().positive(),
      siegePenaltyPerLevel: z.number().min(0).max(1),
      siegeMaxLevel: z.number().int().min(0),
      siegeRetreatMorale: z.number().min(0).max(100),
      duelMinMight: z.number().min(0).max(100),
      duelMoraleWin: z.number().min(0).max(100),
      duelMoraleLoss: z.number().min(0).max(100),
      captureBase: z.number().min(0).max(1),
      captureMightWeight: z.number().min(0),
      captureMax: z.number().min(0).max(1),
      captureSiegeBonus: z.number().min(0),
      maxTactics: z.number().int().positive(),
      /** P4-04a 可配置项；缺省时使用战斗模块默认值。 */
      quality: z
        .object({
          rookie: z.number().positive(),
          veteran: z.number().positive(),
          elite: z.number().positive()
        })
        .optional(),
      counter: z
        .object({
          advantage: z.number().positive(),
          disadvantage: z.number().positive()
        })
        .optional(),
      aptitude: z
        .object({
          S: z.number().positive(),
          A: z.number().positive(),
          B: z.number().positive(),
          C: z.number().positive()
        })
        .optional(),
      stage: z
        .object({
          rounds: z.number().int().positive(),
          lossSlope: z.number().positive(),
          lossExponent: z.number().positive(),
          lossMin: z.number().min(0).max(1),
          lossMax: z.number().min(0).max(1),
          moraleLossBase: z.number().min(0),
          moraleLossPerCasualty: z.number().min(0),
          moraleGain: z.number().min(0)
        })
        .optional(),
      break: z
        .object({
          morale: z.number().min(0).max(100),
          defenderTroopRatio: z.number().min(0).max(1),
          attackerTroopRatio: z.number().min(0).max(1),
          overwhelmPowerRatio: z.number().positive().optional(),
          overwhelmDefenderRatio: z.number().min(0).max(1).optional()
        })
        .optional(),
      capture: z
        .object({
          minChance: z.number().min(0).max(1),
          maxChance: z.number().min(0).max(1),
          powerWeight: z.number().min(0),
          moraleWeight: z.number().min(0),
          defenseWeight: z.number().min(0)
        })
        .optional(),
      /** P4-05c-d：按势力配置战斗修正；缺省 1。 */
      factionModifiers: z
        .record(
          z.string().min(1),
          z.object({
            attack: z.number().positive().optional(),
            defense: z.number().positive().optional()
          })
        )
        .optional(),
      cityDefenseDivisor: z.number().positive().optional(),
      terrain: z
        .record(
          z.string(),
          z.object({
            infantry: z.number().positive(),
            cavalry: z.number().positive(),
            archer: z.number().positive(),
            navy: z.number().positive(),
            defense: z.number().positive(),
            initialMix: z
              .object({
                infantry: z.number().min(0).max(1),
                cavalry: z.number().min(0).max(1),
                archer: z.number().min(0).max(1),
                navy: z.number().min(0).max(1)
              })
              .optional(),
            recruitMix: z
              .object({
                infantry: z.number().min(0).max(1),
                cavalry: z.number().min(0).max(1),
                archer: z.number().min(0).max(1),
                navy: z.number().min(0).max(1)
              })
              .optional()
          })
        )
        .optional(),
      formations: z.record(
        z.string().min(1),
        z.object({
          name: z.string().min(1),
          attack: z.number().positive(),
          defense: z.number().positive()
        })
      ),
      tactics: z.record(
        z.string().min(1),
        z.object({
          name: z.string().min(1),
          attack: z.number().positive(),
          defense: z.number().positive()
        })
      )
    }),
    loyalty: z.object({
      regressionBase: z.number().min(0).max(100),
      regressionRate: z.number().min(0).max(1),
      officeBonusMax: z.number().min(0),
      salaryPenalty: z.number().min(0),
      charmDivisor: z.number().positive(),
      prestigeDivisor: z.number().positive(),
      idlePenaltyMax: z.number().min(0),
      affinityRange: z.number().min(0).max(10),
      affinityGapMax: z.number().positive(),
      leaveThreshold: z.number().min(0).max(100),
      betrayThreshold: z.number().min(0).max(100),
      leaveScale: z.number().positive(),
      leaveMinChance: z.number().min(0).max(1),
      leaveMaxChance: z.number().min(0).max(1),
      idleMonthsMax: z.number().int().positive(),
      persuadeFailLoyalty: z.number().min(0)
    }),
    personnel: z.object({
      recruit: z.object({
        baseChance: z.number().min(0).max(1),
        charmWeight: z.number().min(0),
        prestigeWeight: z.number().min(0),
        goldWeight: z.number().min(0),
        affinityWeight: z.number().min(0),
        minGold: z.number().int().positive(),
        maxGold: z.number().int().positive(),
        fameThreshold: z.number().int().min(1).max(100),
        prestigeGate: z.number().min(0).max(100),
        successMin: z.number().min(0).max(1),
        successMax: z.number().min(0).max(1)
      }),
      reward: z.object({
        goldCost: z.number().int().positive(),
        baseGain: z.number().int().positive(),
        decayPerUse: z.number().int().min(0),
        minGain: z.number().int().positive()
      }),
      persuade: z.object({
        baseChance: z.number().min(0).max(1),
        loyaltyWeight: z.number().min(0),
        affinityWeight: z.number().min(0),
        goldWeight: z.number().min(0),
        minGold: z.number().int().positive(),
        maxGold: z.number().int().positive(),
        successMin: z.number().min(0).max(1),
        successMax: z.number().min(0).max(1)
      }),
      releasePrestige: z.number().min(-100).max(100),
      executePrestige: z.number().min(-100).max(100)
    }),
    office: z.object({
      governor: z.object({
        name: z.string().min(1),
        loyaltyBonus: z.number().int().min(0),
        salary: z.number().int().min(0),
        efficiencyBonus: z.number().min(0).max(1)
      }),
      central: z.record(
        z.string().min(1),
        z.object({
          name: z.string().min(1),
          loyaltyBonus: z.number().int().min(0),
          salary: z.number().int().min(0)
        })
      )
    }),
    diplomacy: z.object({
      giftGold: z.number().int().positive(),
      giftRelation: z.number().min(0),
      giftRelationMax: z.number().min(0).max(100),
      allianceRelationMin: z.number().min(-100).max(100),
      allianceAcceptRelation: z.number().min(-100).max(100),
      allianceMonths: z.number().int().positive(),
      truceAcceptRelation: z.number().min(-100).max(100),
      truceMonths: z.number().int().positive(),
      marriageRelationMin: z.number().min(-100).max(100),
      marriageAcceptRelation: z.number().min(-100).max(100),
      marriageMonths: z.number().int().positive(),
      vassalRelationMin: z.number().min(-100).max(100),
      vassalMonths: z.number().int().positive(),
      persuadeRelationMin: z.number().min(-100).max(100),
      borrowRelationMin: z.number().min(-100).max(100),
      borrowGold: z.number().int().positive(),
      borrowTroops: z.number().int().positive(),
      intrigueGold: z.number().int().positive(),
      intrigueLoyalty: z.number().min(0).max(100),
      intrigueRelation: z.number().min(-100).max(0),
      declareWarRelation: z.number().min(-100).max(0),
      declareWarPrestigeLoss: z.number().min(0).max(100),
      breakTreatyPrestigeLoss: z.number().min(0).max(100),
      rejectRelation: z.number().min(0).max(100),
      replyDelayMonths: z.number().int().positive(),
      relationDecayPerMonth: z.number().min(0)
    }),
    policy: z.object({
      slots: z.number().int().min(1).max(3),
      policies: z.record(
        z.string().min(1),
        z.object({
          name: z.string().min(1),
          description: z.string().min(1),
          goldCost: z.number().int().min(0),
          upkeep: z.number().int().min(0),
          progressPerMonth: z.number().int().positive(),
          cooldownMonths: z.number().int().min(0),
          conflicts: z.array(z.string()),
          effects: z
            .record(z.string(), z.number())
            .refine(
              (effects) =>
                Object.keys(effects).every((key) =>
                  (POLICY_MODIFIER_KEYS as readonly string[]).includes(key)
                ),
              { message: '未知政策效果键' }
            )
        })
      )
    }),
    events: z.array(EventConfigSchema),
    ai: z.object({
      budget: z.object({
        maxCommands: z.number().int().positive(),
        maxEvaluations: z.number().int().positive()
      }),
      /** P4-05a：一势力最多同时存在的 AI 军团数。 */
      maxArmiesPerFaction: z.number().int().positive().optional(),
      defaultProfile: z.object({
        aggression: z.number().min(0).max(1),
        economy: z.number().min(0).max(1),
        caution: z.number().min(0).max(1),
        minGarrison: z.number().int().min(0),
        armyRatio: z.number().min(0).max(1),
        troopMix: TroopWeightsSchema.optional(),
        /** P4-04a：低于该预计城破概率不出兵；缺省 0.6。 */
        attackThreshold: z.number().min(0).max(1).optional(),
        maxArmies: z.number().int().positive().optional(),
        minMorale: z.number().min(0).max(100),
        recruitGold: z.number().int().min(0),
        preferredPolicyId: z.string().min(1),
        preferredFormation: z.string().min(1),
        develop: z.array(z.string().min(1))
      }),
      factions: z.record(
        z.string().min(1),
        z.object({
          aggression: z.number().min(0).max(1),
          economy: z.number().min(0).max(1),
          caution: z.number().min(0).max(1),
          minGarrison: z.number().int().min(0),
          armyRatio: z.number().min(0).max(1),
          troopMix: TroopWeightsSchema.optional(),
          attackThreshold: z.number().min(0).max(1).optional(),
          maxArmies: z.number().int().positive().optional(),
          minMorale: z.number().min(0).max(100),
          recruitGold: z.number().int().min(0),
          preferredPolicyId: z.string().min(1),
          preferredFormation: z.string().min(1),
          develop: z.array(z.string().min(1))
        })
      )
    }),
    /** P4-04b：势力马匹与兵种经济。 */
    factionTraits: z.record(z.string().min(1), FactionTraitSchema).optional(),
    succession: z.object({
      ageThreshold: z.number().int().min(0).max(100),
      middleAgeMax: z.number().int().min(0).max(120),
      middleRate: z.number().min(0).max(1),
      oldRate: z.number().min(0).max(1),
      minHeirAge: z.number().int().min(0).max(100),
      prestigeLoss: z.number().min(0).max(100),
      loyaltyLoss: z.number().min(0).max(100),
      charmCorrectionDivisor: z.number().positive(),
      charmCorrectionMax: z.number().min(0).max(100)
    }),
    intel: z
      .object({
        reconGoldMin: z.number().int().positive(),
        reconGoldMax: z.number().int().positive(),
        reconIntelMin: z.number().min(0).max(100),
        infiltrateIntelMin: z.number().min(0).max(100),
        durationMonths: z.number().int().positive(),
        infiltrateBaseChance: z.number().min(0).max(1),
        infiltrateOrderPenalty: z.number().min(0).max(1),
        exposePrestigeLoss: z.number().min(0).max(100),
        borderBandLow: z.number().positive(),
        borderBandHigh: z.number().positive(),
        intrigueMinLevel: z.number().int().min(0).max(3)
      })
      .refine((config) => config.reconGoldMax >= config.reconGoldMin, {
        message: 'reconGoldMax 必须不小于 reconGoldMin',
        path: ['reconGoldMax']
      })
      .refine((config) => config.borderBandHigh > config.borderBandLow, {
        message: 'borderBandHigh 必须大于 borderBandLow',
        path: ['borderBandHigh']
      }),
    history: z.object({
      anchors: z.array(HistoryAnchorSchema)
    }),
    logistics: z.object({
      transportLossPerHop: z.number().min(0).max(1),
      supplyReserveMonths: z.number().min(0),
      supplyCutMoralePenalty: z.number().min(0).max(100)
    }),
    cityAction: z
      .object({
        /** 无官员时的最低执行效率（GAME_DESIGN §4.2）。 */
        efficiencyBase: z.number().min(0).max(1),
        politicsDivisor: z.number().positive(),
        scaleBase: z.number().positive(),
        scalePerMillionPop: z.number().positive(),
        scaleMax: z.number().positive(),
        jitterMin: z.number().positive(),
        jitterMax: z.number().positive(),
        capBase: z.number().positive(),
        capPopFactor: z.number().positive(),
        capCultureFactor: z.number().positive(),
        /** 兵役上限：每万人口可征兵数（GAME_DESIGN §5.1）。 */
        servicePerTenThousand: z.number().positive(),
        serviceMoraleDivisor: z.number().positive(),
        /** 每月恢复的兵役池比例；缺省 0.05。 */
        manpowerRegen: z.number().min(0).max(1).optional(),
        actions: CityActionMapSchema
      })
      .refine((config) => config.jitterMax >= config.jitterMin, {
        message: 'jitterMax 必须不小于 jitterMin',
        path: ['jitterMax']
      })
  })
  .superRefine((balance, ctx) => {
    const eventIds = new Set<string>();
    balance.events.forEach((event, index) => {
      if (eventIds.has(event.id)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `事件 ID 重复：${event.id}`,
          path: ['events', index, 'id']
        });
      }
      eventIds.add(event.id);
    });

    balance.events.forEach((event, eventIndex) => {
      event.options.forEach((option, optionIndex) => {
        const scheduledId = option.effects.schedule?.eventId;
        if (scheduledId !== undefined && !eventIds.has(scheduledId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `schedule 指向不存在的事件：${scheduledId}`,
            path: ['events', eventIndex, 'options', optionIndex, 'effects', 'schedule', 'eventId']
          });
        }
      });
      if (event.fallbackEventId !== undefined) {
        if (!eventIds.has(event.fallbackEventId)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `fallbackEventId 指向不存在的事件：${event.fallbackEventId}`,
            path: ['events', eventIndex, 'fallbackEventId']
          });
        }
        if (event.fallbackEventId === event.id) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'fallbackEventId 不能指向自身',
            path: ['events', eventIndex, 'fallbackEventId']
          });
        }
      }
    });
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
