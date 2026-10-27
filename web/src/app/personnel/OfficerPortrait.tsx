/**
 * 武将立绘/头像（P1-08）：默认走 PlaceholderProvider，本地渲染姓氏占位。
 * 若 Provider 返回图片且加载失败，自动回落到占位，不留下破图。
 */
import { useState, type CSSProperties } from 'react';
import { getPortraitImage } from './portraitCache';
import {
  placeholderProvider,
  type PortraitProvider,
  type PortraitVariant
} from './portraitProvider';

export type PortraitSize = 'sm' | 'lg';

interface OfficerPortraitProps {
  officerId: string;
  name: string;
  factionColor?: string;
  size?: PortraitSize;
  variant?: PortraitVariant;
  provider?: PortraitProvider;
}

function hashSeed(seed: string): number {
  let hash = 0;
  for (let index = 0; index < seed.length; index += 1) {
    hash = (hash * 31 + seed.charCodeAt(index)) >>> 0;
  }
  return hash;
}

export default function OfficerPortrait({
  officerId,
  name,
  factionColor,
  size = 'sm',
  variant = 'base',
  provider = placeholderProvider
}: OfficerPortraitProps) {
  const [imageFailed, setImageFailed] = useState(false);
  const handle = provider.get(officerId, variant);
  const className = `officer-portrait officer-portrait-${size}`;

  if (handle.kind === 'image' && !imageFailed) {
    // 先经 LRU 预载/复用图片元素：浏览器已解码，重挂载不重新请求。
    const image = getPortraitImage(officerId, variant, handle.url);
    return (
      <img className={className} src={image.src} alt={name} onError={() => setImageFailed(true)} />
    );
  }

  const seed = handle.kind === 'placeholder' ? handle.seed : officerId;
  const hue = hashSeed(seed) % 360;
  const style = {
    '--portrait-hue': `${hue}`,
    '--faction-color': factionColor ?? 'var(--line)'
  } as CSSProperties;

  return (
    <span className={`${className} officer-portrait-placeholder`} style={style} aria-hidden="true">
      <span className="officer-portrait-glyph">{name.charAt(0)}</span>
    </span>
  );
}
