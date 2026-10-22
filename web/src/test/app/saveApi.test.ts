import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  deleteSlot,
  listSlots,
  parseSlotList,
  readSlot,
  writeSlot,
  type SlotSummary
} from '../../app/save/saveApi';
import { buildSaveMeta, serializeSave } from '../../core/save';
import { initGame } from '../../core/state';
import { validateGameData } from '../../data/loader';
import { SUI_617_SCENARIO } from '../../data/scenario';
import balanceJson from '../../../public/data/balance.json';
import citiesJson from '../../../public/data/cities.json';
import factionsJson from '../../../public/data/factions.json';
import officersJson from '../../../public/data/officers.json';

const data = validateGameData({
  cities: citiesJson,
  factions: factionsJson,
  officers: officersJson,
  balance: balanceJson
});
const state = initGame(data, SUI_617_SCENARIO, 42);
const meta = buildSaveMeta(state, SUI_617_SCENARIO.id, 90, '');
const summary: SlotSummary = {
  format: 'sui-end-save',
  version: 1,
  updatedAt: '2026-10-22T08:00:00.000Z',
  meta
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('存档 API 客户端', () => {
  it('列表始终补齐 3 个槽位，损坏摘要按 summaryMissing 处理', () => {
    const slots = parseSlotList({
      slots: [
        { slot: 'slot1', exists: false },
        { slot: 'slot2', exists: true, summary },
        { slot: 'slot3', exists: true, summary: { format: 'sui-end-save', meta: {} } },
        { slot: 'slot9', exists: true, summary }
      ]
    });

    expect(slots.map((entry) => entry.slot)).toEqual(['slot1', 'slot2', 'slot3']);
    expect(slots[0].exists).toBe(false);
    expect(slots[1]).toEqual({ slot: 'slot2', exists: true, summary });
    expect(slots[2]).toEqual({ slot: 'slot3', exists: true, summaryMissing: true });
  });

  it('外部 URL 缩略图被清空，只保留内联 data:image', () => {
    const slots = parseSlotList({
      slots: [
        {
          slot: 'slot1',
          exists: true,
          summary: { ...summary, meta: { ...summary.meta, thumbnail: 'https://evil.test/x.webp' } }
        },
        {
          slot: 'slot2',
          exists: true,
          summary: {
            ...summary,
            meta: { ...summary.meta, thumbnail: 'data:image/webp;base64,AAAA' }
          }
        }
      ]
    });

    expect(slots[0].exists && 'summary' in slots[0] ? slots[0].summary.meta.thumbnail : null).toBe(
      ''
    );
    expect(slots[1].exists && 'summary' in slots[1] ? slots[1].summary.meta.thumbnail : null).toBe(
      'data:image/webp;base64,AAAA'
    );
  });

  it('列表响应不是对象或 slots 非数组时 fail-closed', () => {
    expect(() => parseSlotList(null)).toThrow(/格式非法/);
    expect(() => parseSlotList({ slots: 'x' })).toThrow(/格式非法/);
  });

  it('listSlots 走 GET /api/saves 并解析摘要', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(JSON.stringify({ slots: [{ slot: 'slot1', exists: true, summary }] }), {
          status: 200
        })
    );
    vi.stubGlobal('fetch', fetchMock);

    const slots = await listSlots();
    expect(fetchMock).toHaveBeenCalledWith('/api/saves', { cache: 'no-store' });
    expect(slots).toHaveLength(3);
    expect(slots[0]).toEqual({ slot: 'slot1', exists: true, summary });
    expect(slots[1].exists).toBe(false);
  });

  it('writeSlot 发送 JSON 与 Content-Type', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await writeSlot('slot2', serializeSave(state, meta, '2026-10-22T08:00:00.000Z'));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/saves/slot2');
    expect(init.method).toBe('PUT');
    expect((init.headers as Record<string, string>)['Content-Type']).toBe('application/json');
    const body = JSON.parse(String(init.body)) as { format: string; meta: { factionId: string } };
    expect(body.format).toBe('sui-end-save');
    expect(body.meta.factionId).toBe('tang');
  });

  it('非法槽位在发请求前就被拒绝', async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(writeSlot('slot4' as never, serializeSave(state, meta, 'x'))).rejects.toThrow(
      /非法槽位/
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('readSlot 在 404 时抛出可读错误，deleteSlot 使用 DELETE', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status: 404 }))
    );
    await expect(readSlot('slot1')).rejects.toThrow(/HTTP 404/);

    const fetchMock = vi.fn(async () => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);
    await deleteSlot('slot3');
    expect(fetchMock).toHaveBeenCalledWith('/api/saves/slot3', {
      cache: 'no-store',
      method: 'DELETE'
    });
  });
});
