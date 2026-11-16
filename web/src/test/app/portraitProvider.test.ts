import { describe, expect, it } from 'vitest';
import { staticPortraitProvider } from '../../app/personnel/portraitProvider';

describe('staticPortraitProvider', () => {
  it('为已出图人物返回带内容版本的立绘与头像 URL', () => {
    const handle = staticPortraitProvider.get('li_yuan');

    expect(handle.kind).toBe('image');
    if (handle.kind !== 'image') {
      return;
    }
    expect(handle.url).toMatch(/^\/portraits\/li_yuan\/base\.webp\?v=[0-9a-f]{8}$/);
    expect(handle.avatarUrl).toMatch(/^\/portraits\/li_yuan\/avatar\.webp\?v=[0-9a-f]{8}$/);
  });

  it('未登记人物返回占位，不产生网络请求', () => {
    // 全部 100 人已出图，用未知 id 覆盖未来新增人物的缺失场景。
    const handle = staticPortraitProvider.get('unknown_officer');

    expect(handle).toEqual({ kind: 'placeholder', seed: 'unknown_officer' });
  });
});
