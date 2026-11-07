/**
 * 场景背景层（P6-01）：只按 props 渲染，不读 store、不自己 fetch。
 *
 * 层序（spec §3.4）：`body` 渐变在最底 → 本层根节点（`z-index: -1`）→
 * 图片 → 0.35 的 `#0f0d0b` 遮罩 → 48px 网格。
 * 网格必须画在组件内：`#root` 有 `overflow-x: hidden`，自成叠层后会把 `body::before` 压在不透明图片下。
 */
import { useEffect, useState } from 'react';
import { loadBackground } from './backgroundProvider';
import type { BackgroundScene } from './manifestSchema';
import type { BackgroundContext } from './resolveBackground';

interface SceneBackgroundProps {
  scene: BackgroundScene;
  context?: BackgroundContext;
  /** 解析结果回调：供地图等局部容器复用同一张图，不必重复加载。 */
  onLoaded?: (url: string | null) => void;
}

export default function SceneBackground({ scene, context, onLoaded }: SceneBackgroundProps) {
  const [url, setUrl] = useState<string | null>(null);

  const season = context?.season ?? '';
  const terrain = context?.terrain ?? '';
  const weather = context?.weather ?? '';
  const eventId = context?.eventId ?? '';
  const endingId = context?.endingId ?? '';

  useEffect(() => {
    let active = true;
    const request: BackgroundContext = {
      season: season === '' ? undefined : season,
      terrain: terrain === '' ? undefined : terrain,
      weather: weather === '' ? undefined : weather,
      eventId: eventId === '' ? undefined : eventId,
      endingId: endingId === '' ? undefined : endingId
    };
    void loadBackground(scene, request)
      .then((handle) => {
        if (!active) {
          return;
        }
        // 切换地形时旧图保留到新图解码完成（provider 已 await 解码），不闪空层。
        const nextUrl = handle.kind === 'image' ? handle.url : null;
        setUrl(nextUrl);
        onLoaded?.(nextUrl);
      })
      .catch(() => {
        // provider 契约是不抛异常；万一抛了也只当无图，不让背景层拖垮整页。
        if (active) {
          setUrl(null);
          onLoaded?.(null);
        }
      });
    return () => {
      active = false;
    };
  }, [scene, season, terrain, weather, eventId, endingId, onLoaded]);

  return (
    <div className="scene-background" aria-hidden="true">
      {url !== null && <img key={url} className="scene-background-image" src={url} alt="" />}
      <div className="scene-background-shade" />
      <div className="scene-background-grid" />
    </div>
  );
}
