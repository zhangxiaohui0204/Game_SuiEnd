/**
 * 背景图 manifest 的 schema 与类型（P6-01）。
 *
 * 约束来自 `docs/code-design/05-backend-interactions.md` §10.2 与
 * `docs/superpowers/specs/2026-11-05-background-scene-layer-design.md` §3.6：
 * 路径必须相对 `backgrounds/`、六种地形缺一即失败、禁止绝对 URL 与 `..`。
 */
import { z } from 'zod';

export const TERRAIN_KEYS = ['plain', 'hill', 'mountain', 'river', 'pass', 'desert'] as const;

const BACKGROUND_PATH_PATTERN = /^(main|city|battle|event|diplomacy|ending)\/[a-z0-9_]+\.webp$/;

/** 发布图路径：`{场景}/{文件名}.webp`，无前导斜杠、无域名、无 `..`。 */
export const backgroundPathSchema = z
  .string()
  .regex(BACKGROUND_PATH_PATTERN, '背景图路径必须形如 city/city_plain.webp');

const terrainMapSchema = z
  .object({
    plain: backgroundPathSchema,
    hill: backgroundPathSchema,
    mountain: backgroundPathSchema,
    river: backgroundPathSchema,
    pass: backgroundPathSchema,
    desert: backgroundPathSchema
  })
  .strict();

const sceneSchema = z
  .object({
    default: backgroundPathSchema,
    bySeason: z.record(backgroundPathSchema).optional(),
    byTerrainWeather: z.record(backgroundPathSchema).optional(),
    byEvent: z.record(backgroundPathSchema).optional(),
    byEnding: z.record(backgroundPathSchema).optional()
  })
  .strict();

/** 城池场景必须写全六种地形；P2 起 `pass` / `desert` 使用独立图片。 */
const citySceneSchema = sceneSchema.extend({ byTerrain: terrainMapSchema });

export const backgroundManifestSchema = z
  .object({
    version: z.number().int(),
    default: backgroundPathSchema,
    fallback: z.string().min(1),
    scenes: z
      .object({
        main: sceneSchema,
        city: citySceneSchema,
        battle: sceneSchema,
        event: sceneSchema,
        diplomacy: sceneSchema,
        ending: sceneSchema
      })
      .strict()
  })
  .strict();

export type BackgroundManifest = z.infer<typeof backgroundManifestSchema>;
export type BackgroundScene = keyof BackgroundManifest['scenes'];
export type BackgroundTerrain = (typeof TERRAIN_KEYS)[number];
