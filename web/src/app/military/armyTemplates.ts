/**
 * 编成模板（P4-12）：只保存兵种配比，不保存兵力/粮草/武将。
 * 「模板」是设备级 UI 偏好而不是游戏事实，因此存 localStorage、不写 GameState；
 * 存储不可用时退化为内存态（本次会话可用，刷新后丢失），不抛异常。
 *
 * id/name 一律由已有模板数推导，不使用 Date.now()/Math.random()，保证可测试。
 */
export const ARMY_TEMPLATE_KEY = 'sui-end.army-templates.v1';
export const ARMY_TEMPLATE_LIMIT = 6;

export interface ArmyTemplate {
  id: string;
  name: string;
  /** 兵种配比（0–100 的权重，与编成弹窗的权重滑块同口径）。 */
  mix: Record<string, number>;
}

function sanitize(value: unknown): ArmyTemplate[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const templates: ArmyTemplate[] = [];
  for (const item of value) {
    if (item === null || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || typeof record.name !== 'string') {
      continue;
    }
    const mix = record.mix;
    if (mix === null || typeof mix !== 'object') {
      continue;
    }
    const weights: Record<string, number> = {};
    for (const [key, raw] of Object.entries(mix as Record<string, unknown>)) {
      if (typeof raw === 'number' && Number.isFinite(raw)) {
        weights[key] = raw;
      }
    }
    templates.push({ id: record.id, name: record.name, mix: weights });
  }
  return templates.slice(-ARMY_TEMPLATE_LIMIT);
}

export function loadArmyTemplates(): ArmyTemplate[] {
  try {
    const raw = window.localStorage.getItem(ARMY_TEMPLATE_KEY);
    return raw === null ? [] : sanitize(JSON.parse(raw) as unknown);
  } catch {
    return [];
  }
}

export function saveArmyTemplates(templates: ArmyTemplate[]): void {
  try {
    window.localStorage.setItem(ARMY_TEMPLATE_KEY, JSON.stringify(templates));
  } catch {
    // 忽略：退化为内存态。
  }
}

/** 追加一个模板；超过上限时丢弃最旧的。 */
export function addArmyTemplate(
  existing: ArmyTemplate[],
  mix: Record<string, number>
): ArmyTemplate[] {
  const serial = existing.reduce((max, template) => {
    const value = Number.parseInt(template.id.replace('tpl-', ''), 10);
    return Number.isFinite(value) ? Math.max(max, value) : max;
  }, 0);
  const next: ArmyTemplate = {
    id: `tpl-${serial + 1}`,
    name: `模板 ${serial + 1}`,
    mix: { ...mix }
  };
  return [...existing, next].slice(-ARMY_TEMPLATE_LIMIT);
}
