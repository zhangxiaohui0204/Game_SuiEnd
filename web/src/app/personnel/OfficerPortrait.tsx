/**
 * 武将立绘/头像（P1-08）：默认走 staticPortraitProvider，命中清单显示真实立绘，
 * 未命中或图片加载失败时回落到本地占位，不留下破图。
 */
import { useState, type CSSProperties } from 'react';
import { getPortraitImage } from './portraitCache';
import {
  staticPortraitProvider,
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
  provider = staticPortraitProvider
}: OfficerPortraitProps) {
  // 记录失败的具体 URL：换人/换尺寸得到新地址时可重试，不会被上一次失败永久锁死。
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const handle = provider.get(officerId, variant);
  const className = `officer-portrait officer-portrait-${size}`;
  const imageUrl =
    handle.kind === 'image'
      ? size === 'sm' && handle.avatarUrl !== undefined
        ? handle.avatarUrl
        : handle.url
      : null;

  if (imageUrl !== null && failedUrl !== imageUrl) {
    // 先经 LRU 预载/复用图片元素：浏览器已解码，重挂载不重新请求。
    const image = getPortraitImage(officerId, variant, imageUrl);
    return (
      <img
        className={className}
        src={image.src}
        alt={name}
        onError={() => setFailedUrl(imageUrl)}
      />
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
