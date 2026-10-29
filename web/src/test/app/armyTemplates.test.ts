// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ARMY_TEMPLATE_KEY,
  ARMY_TEMPLATE_LIMIT,
  addArmyTemplate,
  loadArmyTemplates,
  saveArmyTemplates
} from '../../app/military/armyTemplates';

const MIX = { infantry: 40, cavalry: 30, archer: 20, navy: 10 };

beforeEach(() => {
  window.localStorage.removeItem(ARMY_TEMPLATE_KEY);
});

describe('P4-12 编成模板', () => {
  it('保存后可读回，且配比一致', () => {
    const next = addArmyTemplate([], MIX);
    expect(next).toHaveLength(1);
    saveArmyTemplates(next);

    const loaded = loadArmyTemplates();
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.name).toBe('模板 1');
    expect(loaded[0]?.mix).toEqual(MIX);
  });

  it('id 与名称按已有数量递增，不用时间戳（可复现）', () => {
    const first = addArmyTemplate([], MIX);
    const second = addArmyTemplate(first, { ...MIX, navy: 0 });
    expect(second.map((template) => template.id)).toEqual(['tpl-1', 'tpl-2']);
    expect(second.map((template) => template.name)).toEqual(['模板 1', '模板 2']);
  });

  it(`超过 ${ARMY_TEMPLATE_LIMIT} 个时丢弃最旧的`, () => {
    let templates = addArmyTemplate([], MIX);
    for (let index = 0; index < ARMY_TEMPLATE_LIMIT + 2; index += 1) {
      templates = addArmyTemplate(templates, MIX);
    }
    expect(templates).toHaveLength(ARMY_TEMPLATE_LIMIT);
    expect(templates.at(-1)?.name).toBe(`模板 ${ARMY_TEMPLATE_LIMIT + 3}`);
  });

  it('存储内容损坏时返回空数组而不是抛异常', () => {
    window.localStorage.setItem(ARMY_TEMPLATE_KEY, '{not json');
    expect(loadArmyTemplates()).toEqual([]);

    window.localStorage.setItem(ARMY_TEMPLATE_KEY, JSON.stringify([{ id: 1 }, null]));
    expect(loadArmyTemplates()).toEqual([]);
  });
});
