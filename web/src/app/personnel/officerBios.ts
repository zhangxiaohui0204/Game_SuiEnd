/**
 * 武将生平（2026-11-12）：构建期静态文案，不进入 GameState 与存档。
 *
 * 设计取舍：若把 bio 放进 officers.json，会随 GameState 一起写入存档；
 * 旧档读入后没有该字段，详情页生平会消失。因此独立成静态表，UI 按 id 查。
 * 新增人物时补 officerBios.json；缺失时详情不渲染生平区块。
 */
import { z } from 'zod';
import biosJson from './officerBios.json';

const OfficerBiosSchema = z
  .object({
    version: z.literal(1),
    /** 单条 40–200 字；内容规范见 GAME_DESIGN §8.2，正文建议 60–120 字。 */
    bios: z.record(z.string().min(1), z.string().min(40).max(200))
  })
  .strict();

export type OfficerBios = z.infer<typeof OfficerBiosSchema>;

const DATA: OfficerBios = (() => {
  const parsed = OfficerBiosSchema.safeParse(biosJson);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((issue) => issue.path.join('.') || '(root)').join(', ');
    throw new Error(`officerBios.json 校验失败，字段：${fields}`);
  }
  return parsed.data;
})();

const BIOS = new Map(Object.entries(DATA.bios));

/** 未登记的人物返回 undefined，由调用方决定是否渲染；不抛错，避免旧数据阻断界面。 */
export function getOfficerBio(officerId: string): string | undefined {
  return BIOS.get(officerId);
}

/** 已登记条数（测试与诊断用）。 */
export function officerBioCount(): number {
  return BIOS.size;
}
