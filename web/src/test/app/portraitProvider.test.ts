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

  it('未出图人物返回占位，不产生网络请求', () => {
    const handle = staticPortraitProvider.get('wang_xuan');

    expect(handle).toEqual({ kind: 'placeholder', seed: 'wang_xuan' });
  });
});
