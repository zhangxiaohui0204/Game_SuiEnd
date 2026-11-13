#!/usr/bin/env node
/**
 * 人物立绘转码：把 assets/portraits/raw/ 的原图转成发布用 WebP，并生成立绘 manifest。
 *
 * 按原图目录增量处理：新增 `{officerId}.jpg` 后重跑即可，未变化的旧图会原样重压。
 * - 原图必须是 2:3 半身像；
 * - 生成器可能在右下角留下水印，统一裁掉底部约 6.7% 后再按 2:3 取中；
 * - 输出 `web/public/portraits/{id}/base.webp`（1024×1536，≤180KB）
 *   与 `avatar.webp`（256×256，≤60KB）；个别铠甲细节多的图会降到 q40。
 * - 读取 `officers.json` 的 birthYear，写入 born / ageAtStart（以 617 年开局为基准）；
 * - 对产物内容取 hash 前 8 位作为 rev，provider 用 `?v=rev` 让旧缓存自动失效；
 * - 同时写入 `web/src/app/personnel/portraitManifest.json`，供 provider 在构建期直接引用。
 *
 * 用法：node scripts/optimize-portraits.mjs
 */
import { createHash } from 'node:crypto';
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

const BASE_WIDTH = 1024;
const BASE_HEIGHT = 1536;
const AVATAR_SIZE = 256;
const MAX_BASE_BYTES = 180 * 1024;
const MAX_AVATAR_BYTES = 60 * 1024;
const QUALITY_STEPS = [80, 70, 60, 50, 40];
/** 底部水印裁切比例：生成器水印位于最底部，6.7% 可完整去掉且不伤衣摆。 */
const BOTTOM_TRIM_RATIO = 0.067;
/**
 * 开局年份：与 `web/src/data/scenario.ts` 的 SUI_617_SCENARIO.startDate.year 保持一致。
 * 脚本无法 import TS，故在此硬编码；`portraitManifest.test.ts` 会用 scenario 复算并比对。
 */
const START_YEAR = 617;
/** 年龄带：只用于出图与登记，UI 不展示档位，避免两套定义漂移。 */
const AGE_BANDS = [
  { max: 25, key: 'youth', label: '少年' },
  { max: 35, key: 'young', label: '青壮' },
  { max: 45, key: 'prime', label: '壮年' },
  { max: 55, key: 'middle', label: '中年' },
  { max: Infinity, key: 'old', label: '老成' }
];

function ageBandOf(age) {
  return AGE_BANDS.find((band) => age <= band.max);
}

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

async function loadOfficers(ids) {
  const officers = JSON.parse(await readFile(OFFICERS_PATH, 'utf8'));
  const byId = new Map(officers.map((officer) => [officer.id, officer]));
  for (const id of ids) {
    const officer = byId.get(id);
    if (officer === undefined) {
      throw new Error(`officers.json 中找不到 ${id}`);
    }
    if (!Number.isInteger(officer.birthYear)) {
      throw new Error(`${id} 缺少合法 birthYear，无法登记年龄`);
    }
    const ageAtStart = START_YEAR - officer.birthYear;
    if (ageAtStart < 0 || ageAtStart > 100) {
      throw new Error(
        `${id} 的 birthYear=${officer.birthYear} 推算开局年龄 ${ageAtStart}，超出合理范围`
      );
    }
  }
  return byId;
}

/** 按品质阶梯压到上限内；全部超限则报错，不留下超限文件。 */
async function encodeUnderLimit(pipeline, maxBytes, label) {
  let lastSize = 0;
  for (const quality of QUALITY_STEPS) {
    const buffer = await pipeline.clone().webp({ quality, effort: 6 }).toBuffer();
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

async function convert(id, officer) {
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

  // 头像取头肩区域：水平居中、从顶部 2% 起取 42% 高度的正方形。
  // 第二批部分立绘头部更靠下，裁切过小会只截到盔顶；这里同时留足冠帽与面部空间。
  const avatarSide = Math.round(metadata.height * 0.42);
  const avatarPipeline = sharp(source).extract({
    left: Math.round((metadata.width - avatarSide) / 2),
    top: Math.round(metadata.height * 0.02),
    width: avatarSide,
    height: avatarSide
  });
  const avatar = await encodeUnderLimit(
    avatarPipeline.resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover' }),
    MAX_AVATAR_BYTES,
    `${id}/avatar.webp`
  );
  await writeFile(path.join(baseDir, 'avatar.webp'), avatar.buffer);

  const ageAtStart = START_YEAR - officer.birthYear;
  const band = ageBandOf(ageAtStart);
  // rev 只取产物的内容 hash：换图即换 URL，浏览器缓存自动失效；文件名保持稳定，避免孤儿文件。
  const rev = createHash('sha1')
    .update(base.buffer)
    .update(avatar.buffer)
    .digest('hex')
    .slice(0, 8);

  return {
    id,
    name: officer.name,
    born: officer.birthYear,
    ageAtStart,
    band: band.label,
    rev,
    baseBytes: base.buffer.byteLength,
    avatarBytes: avatar.buffer.byteLength,
    baseQuality: base.quality,
    avatarQuality: avatar.quality
  };
}

async function main() {
  const ids = await listRawIds();
  if (ids.length === 0) {
    throw new Error(`原图目录为空：${path.relative(ROOT, RAW_DIR)}`);
  }

  const officers = await loadOfficers(ids);
  const results = [];
  for (const id of ids) {
    results.push(await convert(id, officers.get(id)));
  }

  const manifest = {
    version: 2,
    portraits: Object.fromEntries(
      results.map((result) => [
        result.id,
        {
          name: result.name,
          born: result.born,
          ageAtStart: result.ageAtStart,
          rev: result.rev,
          base: `/portraits/${result.id}/base.webp`,
          avatar: `/portraits/${result.id}/avatar.webp`
        }
      ])
    )
  };
  await writeFile(MANIFEST_PATH, `${JSON.stringify(manifest, null, 2)}\n`);

  for (const result of results) {
    console.log(
      `${result.id}（${result.name}）${result.ageAtStart} 岁/${result.band} · ` +
        `base ${(result.baseBytes / 1024).toFixed(1)}KB q${result.baseQuality} · ` +
        `avatar ${(result.avatarBytes / 1024).toFixed(1)}KB q${result.avatarQuality} · ` +
        `rev ${result.rev}`
    );
  }
  console.log(
    `完成：${results.length} 人写入 web/public/portraits/，manifest v${manifest.version} 写入 ` +
      path.relative(ROOT, MANIFEST_PATH)
  );
}

main().catch((error) => {
  console.error(`[optimize-portraits] ${error.message}`);
  process.exit(1);
});
