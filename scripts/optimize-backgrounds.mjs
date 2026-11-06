#!/usr/bin/env node
/**
 * P6-01：把 assets/backgrounds/raw/ 的原图转成发布用 WebP。
 *
 * 约定（spec §3.1）：文件名主干在第一个 `_` 处切开，左段是场景目录，整段主干是文件名；
 * `main_default.png` → `web/public/backgrounds/main/main_default.webp`。
 * 规格：1920×1080、WebP 质量从 80 起、单张 ≤300KB，超限按 80 → 70 → 60 降质重试，
 * 仍超限则报错退出，不留下超限文件。
 *
 * 用法：node scripts/optimize-backgrounds.mjs
 */
import { createRequire } from 'node:module';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// sharp 装在 web 的 devDependencies 里，脚本放在仓库根 scripts/ 下，因此显式从 web 解析。
const require = createRequire(new URL('../web/package.json', import.meta.url));
const sharp = require('sharp');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'assets', 'backgrounds', 'raw');
const OUT_DIR = path.join(ROOT, 'web', 'public', 'backgrounds');

const ALLOWED_SCENES = new Set(['main', 'city', 'battle', 'event', 'diplomacy', 'ending']);
const EXPECTED_COUNT = 18;
const MAX_BYTES = 300 * 1024;
const QUALITY_STEPS = [80, 70, 60];
const WIDTH = 1920;
const HEIGHT = 1080;

async function listRawSources() {
  let entries;
  try {
    entries = await readdir(RAW_DIR, { withFileTypes: true });
  } catch {
    throw new Error(`缺少原图目录：${path.relative(ROOT, RAW_DIR)}`);
  }
  return entries
    .filter((entry) => entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function targetPaths(fileName) {
  const stem = fileName.replace(/\.(png|jpe?g)$/i, '');
  const separator = stem.indexOf('_');
  if (separator <= 0 || separator === stem.length - 1) {
    throw new Error(`文件名必须是 {场景}_{名称}.png 或 .jpg，实际为 ${fileName}`);
  }
  const scene = stem.slice(0, separator);
  if (!ALLOWED_SCENES.has(scene)) {
    throw new Error(`场景目录只允许 ${[...ALLOWED_SCENES].join(' / ')}，实际为 ${scene}`);
  }
  return {
    relative: path.posix.join(scene, `${stem}.webp`),
    absolute: path.join(OUT_DIR, scene, `${stem}.webp`)
  };
}

async function convert(sourceName) {
  const { relative, absolute } = targetPaths(sourceName);
  const source = path.join(RAW_DIR, sourceName);
  await mkdir(path.dirname(absolute), { recursive: true });

  let lastSize = 0;
  for (const quality of QUALITY_STEPS) {
    const buffer = await sharp(source)
      .resize(WIDTH, HEIGHT, { fit: 'cover' })
      .webp({ quality })
      .toBuffer();
    lastSize = buffer.byteLength;
    if (lastSize <= MAX_BYTES) {
      await writeFile(absolute, buffer);
      return { relative, bytes: lastSize, quality };
    }
  }

  await rm(absolute, { force: true });
  throw new Error(
    `${sourceName} 压到 q${QUALITY_STEPS[QUALITY_STEPS.length - 1]} 仍有 ${Math.round(
      lastSize / 1024
    )}KB，超过 ${MAX_BYTES / 1024}KB 上限`
  );
}

async function main() {
  const sources = await listRawSources();
  if (sources.length !== EXPECTED_COUNT) {
    throw new Error(
      `本期预期恰好 ${EXPECTED_COUNT} 张原图，实际 ${sources.length} 张：${sources.join(', ') || '无'}`
    );
  }

  const results = [];
  for (const source of sources) {
    results.push({ source, ...(await convert(source)) });
  }

  for (const result of results) {
    const dimensions = await sharp(path.join(OUT_DIR, result.relative)).metadata();
    const kb = (result.bytes / 1024).toFixed(1);
    console.log(
      `${result.source} → ${result.relative} · ${dimensions.width}×${dimensions.height} · ` +
        `${kb}KB · q${result.quality}`
    );
    const info = await stat(path.join(OUT_DIR, result.relative));
    if (info.size > MAX_BYTES) {
      throw new Error(`${result.relative} 落盘后被检出超过上限`);
    }
  }
  console.log(`完成：${results.length} 张 WebP 写入 web/public/backgrounds/`);
}

main().catch((error) => {
  console.error(`[optimize-backgrounds] ${error.message}`);
  process.exit(1);
});
