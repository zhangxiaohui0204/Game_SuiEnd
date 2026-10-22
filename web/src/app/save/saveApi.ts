/**
 * 宿主存档 API 客户端（P1-10c）。
 * 宿主契约见 docs/superpowers/specs/2026-10-19-save-system-design.md §5：
 * - 槽位白名单固定为 slot1/slot2/slot3；
 * - 列表只回传摘要，完整档需 GET 单槽；
 * - 写入与删除成功均为 204。
 * 所有失败统一抛 Error（中文可读），由 store 转成 UI 状态。
 */
import type { SaveFile, SaveMeta } from '../../core/save';

export const SAVE_SLOTS = ['slot1', 'slot2', 'slot3'] as const;
export type SaveSlot = (typeof SAVE_SLOTS)[number];

export interface SlotSummary {
  format: string;
  version: number;
  updatedAt: string;
  meta: SaveMeta;
}

export type SlotEntry =
  | { slot: SaveSlot; exists: false }
  | { slot: SaveSlot; exists: true; summary: SlotSummary }
  | { slot: SaveSlot; exists: true; summaryMissing: true };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isGameDate(value: unknown): boolean {
  return (
    isRecord(value) &&
    typeof value.year === 'number' &&
    Number.isInteger(value.year) &&
    typeof value.month === 'number' &&
    Number.isInteger(value.month) &&
    value.month >= 1 &&
    value.month <= 12
  );
}

/** 摘要来自宿主原样回传；这里做一次轻量形状校验，损坏按 summaryMissing 处理。 */
function isSaveMeta(value: unknown): value is SaveMeta {
  return (
    isRecord(value) &&
    typeof value.factionId === 'string' &&
    typeof value.factionName === 'string' &&
    isGameDate(value.date) &&
    typeof value.playtimeSec === 'number' &&
    Number.isInteger(value.playtimeSec) &&
    value.playtimeSec >= 0 &&
    typeof value.scenarioId === 'string' &&
    typeof value.turnCount === 'number' &&
    Number.isInteger(value.turnCount) &&
    value.turnCount >= 1 &&
    typeof value.thumbnail === 'string'
  );
}

/** 缩略图只接受内联 data:image，避免被篡改的存档触发外部网络请求。 */
function safeThumbnail(value: string): string {
  return value === '' || value.startsWith('data:image/') ? value : '';
}

function toSummary(value: unknown): SlotSummary | null {
  if (
    !isRecord(value) ||
    typeof value.format !== 'string' ||
    typeof value.version !== 'number' ||
    typeof value.updatedAt !== 'string' ||
    !isSaveMeta(value.meta)
  ) {
    return null;
  }
  return {
    format: value.format,
    version: value.version,
    updatedAt: value.updatedAt,
    meta: { ...value.meta, thumbnail: safeThumbnail(value.meta.thumbnail) }
  };
}

/** 运行时白名单校验：调用方即使传入任意字符串也不会拼出越界路径。 */
export function isSaveSlot(value: string): value is SaveSlot {
  return (SAVE_SLOTS as readonly string[]).includes(value);
}

function assertSlot(slot: string): SaveSlot {
  if (!isSaveSlot(slot)) {
    throw new Error(`非法槽位：${slot}（只允许 slot1/slot2/slot3）`);
  }
  return slot;
}

async function request(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(path, { cache: 'no-store', ...init });
  } catch {
    throw new Error('无法连接宿主，存档服务不可用');
  }
  if (!response.ok) {
    throw new Error(`存档服务返回 HTTP ${response.status}`);
  }
  return response;
}

/** 解析列表响应；缺失的槽位补成空槽，保证 UI 始终渲染 3 张卡。 */
export function parseSlotList(raw: unknown): SlotEntry[] {
  if (!isRecord(raw) || !Array.isArray(raw.slots)) {
    throw new Error('存档列表响应格式非法');
  }
  const bySlot = new Map<SaveSlot, SlotEntry>();
  for (const item of raw.slots) {
    if (!isRecord(item) || typeof item.slot !== 'string' || !isSaveSlot(item.slot)) {
      continue;
    }
    const summary = toSummary(item.summary);
    if (item.exists !== true) {
      bySlot.set(item.slot, { slot: item.slot, exists: false });
    } else if (summary !== null) {
      bySlot.set(item.slot, { slot: item.slot, exists: true, summary });
    } else {
      bySlot.set(item.slot, { slot: item.slot, exists: true, summaryMissing: true });
    }
  }
  return SAVE_SLOTS.map((slot) => bySlot.get(slot) ?? { slot, exists: false });
}

export async function listSlots(): Promise<SlotEntry[]> {
  const response = await request('/api/saves');
  let raw: unknown;
  try {
    raw = await response.json();
  } catch {
    throw new Error('存档列表不是合法 JSON');
  }
  return parseSlotList(raw);
}

/** 读取完整存档；返回值保持 unknown，交由 core/save.ts 做 fail-closed 校验。 */
export async function readSlot(slot: SaveSlot): Promise<unknown> {
  const response = await request(`/api/saves/${assertSlot(slot)}`);
  try {
    return await response.json();
  } catch {
    throw new Error('存档文件不是合法 JSON');
  }
}

export async function writeSlot(slot: SaveSlot, file: SaveFile): Promise<void> {
  await request(`/api/saves/${assertSlot(slot)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(file)
  });
}

export async function deleteSlot(slot: SaveSlot): Promise<void> {
  await request(`/api/saves/${assertSlot(slot)}`, { method: 'DELETE' });
}
