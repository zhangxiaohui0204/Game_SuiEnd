#!/usr/bin/env node
/**
 * 人物立绘第一阶段：把 assets/portraits/raw/ 的原图转成发布用 WebP，并生成立绘 manifest。
 *
 * 约定：
 * - 原图按 `{officerId}.jpg` 命名，必须是 2:3 半身像；
 * - 生成器可能在右下角留下水印，统一裁掉底部约 6.7% 后再按 2:3 取中；
 * - 输出 `web/public/portraits/{id}/base.webp`（1024×1536，≤180KB）
 *   与 `avatar.webp`（256×256，≤60KB）；
 * - 同时写入 `web/src/app/personnel/portraitManifest.json`，供 provider 在构建期直接引用。
 *
 * 用法：node scripts/optimize-portraits.mjs
 */
import { createRequire } from 'node:module';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(new URL('../web/package.json', import.meta.url));
const sharp = require('sharp');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW_DIR = path.join(ROOT, 'assets', 'portraits', 'raw');
const OUT_DIR = path.join(ROOT, 'web', 'public', 'portraits');
const MANIFEST_PATH = path.join(ROOT, 'web', 'src', 'app', 'personnel', 'portraitManifest.json');
const OFFICERS_PATH = path.join(ROOT, 'web', 'public', 'data', 'officers.json');

/** 第一阶段名单：6 位君主 + 4 位核心历史人物。顺序只影响日志与 manifest 键序。 */
const EXPECTED_IDS = [
  'li_yuan',
  'wang_shichong',
  'dou_jiande',
  'yang_guang',
  'li_mi',
  'du_fuwei',
  'li_shimin',
  'li_jing',
  'wei_zheng',
  'qin_shubao'
];

const BASE_WIDTH = 1024;
const BASE_HEIGHT = 1536;
const AVATAR_SIZE = 256;
const MAX_BASE_BYTES = 180 * 1024;
const MAX_AVATAR_BYTES = 60 * 1024;
const QUALITY_STEPS = [80, 70, 60];
/** 底部水印裁切比例：生成器水印位于最底部，6.7% 可完整去掉且不伤衣摆。 */
const BOTTOM_TRIM_RATIO = 0.067;

function rawPath(id) {
  return path.join(RAW_DIR, `${id}.jpg`);
}

async function listRawIds() {
  let entries;
  try {
    entries = await readdir(RAW_DIR, { withFileTypes: true });
  } catch {
    throw new Error(`缺少原图目录：${path.relative(ROOT, RAW_DIR)}`);
  }
  return entries
    .filter((entry) => entry.isFile() && /\.(png|jpe?g)$/i.test(entry.name))
    .map((entry) => entry.name.replace(/\.(png|jpe?g)$/i, ''))
    .sort();
}

async function loadOfficerNames() {
  const officers = JSON.parse(await readFile(OFFICERS_PATH, 'utf8'));
  const names = new Map(officers.map((officer) => [officer.id, officer.name]));
  for (const id of EXPECTED_IDS) {
    if (!names.has(id)) {
      throw new Error(`officers.json 中找不到 ${id}`);
    }
  }
  return names;
}

/** 按品质阶梯压到上限内；全部超限则报错，不留下超限文件。 */
async function encodeUnderLimit(pipeline, maxBytes, label) {
  let lastSize = 0;
  for (const quality of QUALITY_STEPS) {
    const buffer = await pipeline.clone().webp({ quality }).toBuffer();
    lastSize = buffer.byteLength;
    if (lastSize <= maxBytes) {
      return { buffer, quality };
    }
  }
  throw new Error(
    `${label} 压到 q${QUALITY_STEPS[QUALITY_STEPS.length - 1]} 仍有 ` +
      `${Math.round(lastSize / 1024)}KB，超过 ${maxBytes / 1024}KB 上限`
  );
}

async function convert(id, name) {
  const source = rawPath(id);
  const metadata = await sharp(source).metadata();
  if (metadata.width === undefined || metadata.height === undefined) {
    throw new Error(`${id} 原图缺少尺寸信息`);
  }

  const trim = Math.round(metadata.height * BOTTOM_TRIM_RATIO);
  const usableHeight = metadata.height - trim;
  const cropWidth = Math.min(metadata.width, Math.round((usableHeight * 2) / 3));
  const left = Math.round((metadata.width - cropWidth) / 2);

  const baseDir = path.join(OUT_DIR, id);
  await mkdir(baseDir, { recursive: true });

  const basePipeline = sharp(source).extract({
    left,
    top: 0,
    width: cropWidth,
    height: usableHeight
  });
  const base = await encodeUnderLimit(
    basePipeline.resize(BASE_WIDTH, BASE_HEIGHT, { fit: 'cover' }),
    MAX_BASE_BYTES,
    `${id}/base.webp`
  );
  await writeFile(path.join(baseDir, 'base.webp'), base.buffer);

  // 头像取头肩区域：水平居中、从顶部 3% 起取 33% 高度的正方形，兼顾 44px 列表辨识度与冠帽完整。
  const avatarSide = Math.round(metadata.height * 0.33);
  const avatarPipeline = sharp(source).extract({
    left: Math.round((metadata.width - avatarSide) / 2),
    top: Math.round(metadata.height * 0.03),
    width: avatarSide,
    height: avatarSide
  });
  const avatar = await encodeUnderLimit(
    avatarPipeline.resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' }),
    MAX_AVATAR_BYTES,
    `${id}/avatar.webp`
  );
  await writeFile(path.join(baseDir, 'avatar.webp'), avatar.buffer);

  return {
    id,
    name,
    baseBytes: base.buffer.byteLength,
    avatarBytes: avatar.buffer.byteLength,
    baseQuality: base.quality,
    avatarQuality: avatar.quality
  };
}

async function main() {
  const rawIds = await listRawIds();
  const expected = [...EXPECTED_IDS].sort();
  if (rawIds.length !== expected.length || rawIds.some((id, index) => id !== expected[index])) {
    throw new Error(
      `第一阶段预期恰好 ${expected.length} 张原图（${expected.join(', ')}），` +
        `实际 ${rawIds.length} 张：${rawIds.join(', ') || '无'}`
    );
  }

  const names = await loadOfficerNames();
  const results = [];
  for (const id of EXPECTED_IDS) {
    results.push(await convert(id, names.get(id)));
  }

  const manifest = {
    version: 1,
    portraits: Object.fromEntries(
      results.map((result) => [
        result.id,
        {
          name: result.name,
          base: `/portraits/${result.id}/base.webp`,
          avatar: `/portraits/${result.id}/avatar.webp`
        }
      ])
    )
  };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  for (const result of results) {
    console.log(
      `${result.id} → base ${(result.baseBytes / 1024).toFixed(1)}KB q${result.baseQuality} · ` +
        `avatar ${(result.avatarBytes / 1024).toFixed(1)}KB q${result.avatarQuality}`
    );
  }
  console.log(
    `完成：${results.length} 人写入 web/public/portraits/，manifest 写入 ` +
      path.relative(ROOT, MANIFEST_PATH)
  );
}

main().catch((error) => {
  console.error(`[optimize-portraits] ${error.message}`);
  process.exit(1);
});
