#!/usr/bin/env node
/**
 * P4-07 Task 5：浏览器性能探针（FPS / 内存）。
 *
 * 目标：在真实浏览器（Firefox headless + geckodriver）里跑三条动线，
 * 采集交互帧率与浏览器进程树内存，输出 JSON 与可读摘要。
 *
 * 零新依赖：只用 Node ≥18 内置的 fetch / child_process / fs，直连 W3C WebDriver HTTP API。
 *
 * ── 口径说明（务必与设计稿 §3.6 对齐）────────────────────────────────
 * 1) 帧时间采样：注入 requestAnimationFrame 采样器，把「相邻两帧的时间差（ms）」
 *    逐个写入 window.__perfFrames。只采 rAF 回调时间戳，不做任何业务计时，
 *    因此它是「合成器刷新节拍」的观测量：一帧被 JS 长任务阻塞，就会体现为
 *    一个偏大的 delta。avgFps = 帧数 / 总耗时；p95FrameMs / maxFrameMs 直接
 *    取自 delta 的分位数，代表最差 5% 帧与最长帧。
 *    每条动线开工前会把 __perfLast 重置为 performance.now()，避免把
 *    「WebDriver 往返 + 等待」这段空闲时间算成一次超长帧。
 * 2) RSS 统计范围：只统计「本探针自己拉起的进程树」——即以我们 spawn 的
 *    geckodriver 进程为根，沿 /proc/<pid>/stat 的 PPID 递归收集全部子孙
 *    （geckodriver → firefox 父进程 → 各 content/GPU 子进程），逐个读
 *    /proc/<pid>/status 的 VmRSS（失败回落 `ps -o rss= -p <pid>`）。
 *    绝不 pkill firefox，绝不触碰用户自己开的浏览器。
 *    该数值**包含浏览器自身的基座开销**，属于保守上界（设计稿 §3.6 明确如此）。
 * 3) 失败即失败：任何 WebDriver 调用失败都会把 HTTP 状态码 + 响应原文
 *    原样打印并写入 JSON 的 errors[]，绝不静默降级为「通过」。
 * 4) 探针不进 CI（依赖本机 Firefox/geckodriver），只要求本机可复现。
 * 5) 环境上限：Firefox headless 的 rAF 节拍并不保证 60Hz。实测本机 p50 恒为 17.06ms
 *    （≈58.6Hz），即「平均 FPS ≥ 60」在这个环境里存在天然天花板；解读结果时
 *    应以 p50 为基准、p95/最长帧为卡顿信号，而不是只看平均 FPS 是否到 60。
 * 6) 内存分三档（避免把浏览器基座算到游戏头上）：
 *    - baselineRssMb：同一个 Firefox 会话、**导航到游戏之前**的 about:blank 状态，
 *      对同一棵进程树采样的 RSS（浏览器基座 + geckodriver）；
 *    - gameRssMb：两条动线全部跑完后的同一棵进程树 RSS；
 *    - deltaRssMb = gameRssMb - baselineRssMb，才是游戏本身带来的增量。delta 里仍含
 *      它触发的 content/GPU 子进程增长，属保守上界；单看 total 会永远超过 500MB。
 * 7) 冷/热两遍：cold 含首次懒加载 chunk 解析与首次 Radix 弹层挂载（一次性开销），
 *    warm 在页面不刷新、chunk 已加载的状态下重跑同样三条动线，反映稳定态帧率。
 *    判定以 warm 为基准，cold 仅用于定位一次性长帧。
 * 8) idle 对照段：动线跑完后停在地图、**不做任何交互**，用同一个 rAF 采样器采 2 秒，
 *    再追加一段 `window.focus()` 后的 2 秒。用途是判定约 250ms 的 max 帧到底来自
 *    应用阻塞还是 headless 环境的节流——若 idle 段自己也出现同量级长帧，
 *    则该数值属环境噪声，不能算到「切换面板/抽屉」头上。
 */

import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createWriteStream } from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const ELEMENT_KEY = 'element-6066-11e4-a52e-4f735466cecf';

/** W3C 元素引用：pointer actions 的 origin 与 execute 的 args 都必须用这个形状。 */
const elementRef = (elementId) => ({ [ELEMENT_KEY]: elementId });

// ── 命令行参数 ──────────────────────────────────────────────────────────
function parseArgs(argv) {
  const opts = {
    port: 8080,
    driverPort: 4444,
    out: '/tmp/p4-07-probe.json',
    saves: '/tmp/p4-07-saves',
    driver: '/snap/bin/geckodriver',
    binary: null, // 显式指定 Firefox 可执行文件；给到时直接用它建会话
    headless: true,
    keepSaves: false,
    windowWidth: 1600,
    windowHeight: 1000,
    hoverDwellMs: 60, // 悬停 40 城时，每城停留时长（给 rAF 留出采样窗口）
    idleDurationMs: 2000, // idle 对照段采样时长
    noBlur: false, // A/B 实验：运行时注入 CSS 关掉遮罩的 backdrop-filter
    inject: null // 归因实验预设：no-tooltip / no-hover-scale / both
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      return argv[i];
    };
    if (arg === '--port') {
      opts.port = Number(next());
    } else if (arg === '--driver-port') {
      opts.driverPort = Number(next());
    } else if (arg === '--out') {
      opts.out = next();
    } else if (arg === '--saves') {
      opts.saves = next();
    } else if (arg === '--driver') {
      opts.driver = next();
    } else if (arg === '--binary') {
      opts.binary = next();
    } else if (arg === '--no-headless') {
      opts.headless = false;
    } else if (arg === '--keep-saves') {
      opts.keepSaves = true;
    } else if (arg === '--hover-dwell-ms') {
      opts.hoverDwellMs = Number(next());
    } else if (arg === '--idle-ms') {
      opts.idleDurationMs = Number(next());
    } else if (arg === '--no-blur') {
      opts.noBlur = true;
    } else if (arg.startsWith('--inject=')) {
      const preset = arg.slice('--inject='.length);
      if (!(preset in INJECT_PRESETS)) {
        console.error(
          `未知注入预设：${preset}（可用：${Object.keys(INJECT_PRESETS).join(' / ')}）`
        );
        process.exit(2);
      }
      opts.inject = preset;
    } else {
      console.error(`未知参数：${arg}`);
      process.exit(2);
    }
  }
  return opts;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// ── WebDriver 原始响应错误：保留状态码与响应体，供报告贴原文 ──────────────
class WebDriverError extends Error {
  constructor(stage, message, httpStatus = null, body = null) {
    super(message);
    this.name = 'WebDriverError';
    this.stage = stage;
    this.httpStatus = httpStatus;
    this.body = body;
  }

  /** 组装成 errors[] 里的一条记录。 */
  toRecord() {
    return {
      stage: this.stage,
      message: this.message,
      httpStatus: this.httpStatus,
      responseBody: this.body
    };
  }
}

// ── 极简 W3C WebDriver 客户端 ───────────────────────────────────────────
class WebDriver {
  constructor(driverPort) {
    this.base = `http://127.0.0.1:${driverPort}`;
    this.sessionId = null;
  }

  async raw(method, urlPath, payload, stage) {
    let res;
    try {
      res = await fetch(`${this.base}${urlPath}`, {
        method,
        headers: payload === undefined ? {} : { 'content-type': 'application/json' },
        body: payload === undefined ? undefined : JSON.stringify(payload)
      });
    } catch (err) {
      throw new WebDriverError(stage, `请求失败：${err.message}`, null, null);
    }
    const text = await res.text();
    let json;
    try {
      json = text === '' ? null : JSON.parse(text);
    } catch {
      json = null;
    }
    if (!res.ok) {
      throw new WebDriverError(
        stage,
        `HTTP ${res.status} ${res.statusText}`,
        res.status,
        text || null
      );
    }
    if (json !== null && json.value !== undefined && json.value !== null && json.value.error) {
      throw new WebDriverError(
        stage,
        `WebDriver 错误 ${json.value.error}：${json.value.message ?? ''}`,
        res.status,
        text
      );
    }
    return json;
  }

  /** 带 session 前缀的调用，返回 value。 */
  async call(method, urlPath, payload, stage) {
    const json = await this.raw(method, `/session/${this.sessionId}${urlPath}`, payload, stage);
    return json === null ? null : json.value;
  }

  async status() {
    const json = await this.raw('GET', '/status', undefined, 'geckodriver /status');
    return json?.value ?? null;
  }

  /**
   * 创建会话。先按设计稿用 moz:firefoxOptions.args=['-headless']；
   * 若驱动找不到浏览器，再显式给出 binary 重试一次（设计稿 §5 的降级路径）。
   */
  async newSession({ headless, binary }) {
    const attempts = [];
    const first = { args: headless ? ['-headless'] : [] };
    attempts.push(first);
    if (binary !== null) {
      attempts.push({ args: headless ? ['-headless'] : [], binary });
    } else {
      // snap geckodriver 若不认系统路径，退回显式 binary（不覆盖用户传入的 --binary）。
      attempts.push({ args: headless ? ['-headless'] : [], binary: '/usr/bin/firefox' });
    }
    const failures = [];
    for (const [index, options] of attempts.entries()) {
      try {
        const json = await this.raw(
          'POST',
          '/session',
          {
            capabilities: {
              alwaysMatch: { browserName: 'firefox', 'moz:firefoxOptions': options }
            }
          },
          `POST /session（第 ${index + 1} 次尝试，options=${JSON.stringify(options)}）`
        );
        // 注意：W3C New Session 的响应与其他命令不同 —— sessionId 嵌在 value 里，
        // 形如 {"value":{"sessionId":"...","capabilities":{...}}}。
        const value = json.value;
        if (value === null || typeof value?.sessionId !== 'string') {
          throw new WebDriverError(
            'POST /session',
            `响应缺少 sessionId：${JSON.stringify(json)}`,
            null,
            JSON.stringify(json)
          );
        }
        this.sessionId = value.sessionId;
        return value.capabilities ?? null;
      } catch (err) {
        failures.push(err);
        console.error(`[probe] 建会话第 ${index + 1} 次尝试失败：`);
        console.error(`         ${err.message}`);
        if (err.body !== null) {
          console.error(`         原始响应体：${err.body}`);
        }
      }
    }
    throw failures[failures.length - 1];
  }

  async navigate(url) {
    return this.call('POST', '/url', { url }, `POST /url ${url}`);
  }

  async setTimeouts() {
    return this.call(
      'POST',
      '/timeouts',
      { implicit: 0, pageLoad: 60000, script: 60000 },
      'POST /timeouts'
    );
  }

  async setWindowRect(width, height) {
    return this.call('POST', '/window/rect', { width, height, x: 0, y: 0 }, 'POST /window/rect');
  }

  /** 注入 JSON 可序列化脚本，返回脚本的 return 值。 */
  async execute(script, args = []) {
    return this.call('POST', '/execute/sync', { script, args }, 'POST /execute/sync');
  }

  /** 单元素查找，返回 element id 或 null。 */
  async findElement(css) {
    try {
      const value = await this.call(
        'POST',
        '/element',
        { using: 'css selector', value: css },
        `POST /element ${css}`
      );
      return value === null ? null : value[ELEMENT_KEY];
    } catch (err) {
      // 找不到元素不是致命错误：轮询 waitFor 会继续试。
      if (err.httpStatus === 404) {
        return null;
      }
      throw err;
    }
  }

  /** 批量查找，返回 element id 数组。 */
  async findElements(css) {
    const value = await this.call(
      'POST',
      '/elements',
      { using: 'css selector', value: css },
      `POST /elements ${css}`
    );
    if (!Array.isArray(value)) {
      return [];
    }
    return value.map((item) => item[ELEMENT_KEY]);
  }

  async clickElement(elementId) {
    return this.call('POST', `/element/${elementId}/click`, {}, `POST /element/${elementId}/click`);
  }

  /** 用 W3C actions 串一次指针动作序列（真实鼠标事件，用于悬停/点 SVG 节点）。 */
  async performPointer(actions) {
    return this.call(
      'POST',
      '/actions',
      {
        actions: [
          {
            type: 'pointer',
            id: 'probe-mouse',
            parameters: { pointerType: 'mouse' },
            actions
          }
        ]
      },
      'POST /actions'
    );
  }

  async releasePointer() {
    try {
      await this.call('DELETE', '/actions', undefined, 'DELETE /actions');
    } catch {
      // 释放失败无所谓：会话马上要销毁。
    }
  }

  async deleteSession() {
    if (this.sessionId === null) {
      return;
    }
    await this.call('DELETE', '', undefined, 'DELETE /session');
    this.sessionId = null;
  }
}

// ── 进程树 / 内存 ───────────────────────────────────────────────────────
/** 扫 /proc/<pid>/stat 建立 pid → ppid 映射（用 stat 而非 ps，避免额外进程开销）。 */
function readProcessTable() {
  const table = new Map();
  let entries;
  try {
    entries = readdirSync('/proc');
  } catch {
    return table;
  }
  for (const entry of entries) {
    if (!/^\d+$/.test(entry)) {
      continue;
    }
    try {
      const stat = readFileSync(`/proc/${entry}/stat`, 'utf8');
      const close = stat.lastIndexOf(')');
      if (close < 0) {
        continue;
      }
      const name = stat.slice(stat.indexOf('(') + 1, close);
      const rest = stat.slice(close + 2).split(' ');
      const ppid = Number(rest[1]);
      table.set(Number(entry), { ppid, name });
    } catch {
      // 进程在读取瞬间退出：忽略。
    }
  }
  return table;
}

/** 从给定的若干根进程出发，递归收集整棵进程树（含根本身）。 */
function collectTree(rootPids) {
  const table = readProcessTable();
  const roots = [...new Set(rootPids.filter((pid) => Number.isInteger(pid) && pid > 0))];
  const included = new Set(roots);
  let changed = true;
  while (changed) {
    changed = false;
    for (const [pid, info] of table) {
      if (!included.has(pid) && included.has(info.ppid)) {
        included.add(pid);
        changed = true;
      }
    }
  }
  return [...included].map((pid) => ({
    pid,
    ppid: table.get(pid)?.ppid ?? -1,
    name: table.get(pid)?.name ?? '?'
  }));
}

/** 读单个进程的 RSS（KB）；/proc 优先，失败回落 ps。 */
function readRssKb(pid) {
  try {
    const status = readFileSync(`/proc/${pid}/status`, 'utf8');
    const match = status.match(/^VmRSS:\s+(\d+)\s+kB$/m);
    if (match) {
      return Number(match[1]);
    }
  } catch {
    // 落到 ps。
  }
  try {
    const res = spawnSync('ps', ['-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' });
    const value = Number((res.stdout ?? '').trim());
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

/**
 * 汇总「本探针自己拉起的进程树」的 RSS。
 * 范围 = geckodriver 根进程的全部子孙（含 firefox 及其 content/GPU 子进程）。
 * 数值含浏览器基座开销，是设计稿认可的保守上界。
 */
function sampleMemory(rootPids) {
  const tree = collectTree(rootPids);
  const processes = tree.map((entry) => ({
    ...entry,
    rssKb: readRssKb(entry.pid)
  }));
  const totalKb = processes.reduce((sum, entry) => sum + entry.rssKb, 0);
  return {
    scope: '本探针 spawn 的 geckodriver 进程树（含 firefox 及其 content/GPU 子进程）',
    includesBrowserOverhead: true,
    processCount: processes.length,
    totalRssKb: totalKb,
    totalRssMb: Number((totalKb / 1024).toFixed(1)),
    processes
  };
}

/** 找出监听指定端口的 geckodriver 进程（spawn 的 pid 可能只是 snap 包装器）。 */
function findGeckodriverPids(driverPort) {
  const table = readProcessTable();
  const found = [];
  for (const pid of table.keys()) {
    try {
      const cmdline = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0').join(' ');
      if (cmdline.includes('geckodriver') && cmdline.includes(`--port ${driverPort}`)) {
        found.push(pid);
      }
    } catch {
      // 忽略。
    }
  }
  return found;
}

/** 只杀我们收集到的进程树，绝不做 pkill。SIGTERM → 1s → SIGKILL。 */
async function killTree(pids) {
  const alive = [];
  for (const pid of pids) {
    if (pid === process.pid) {
      continue;
    }
    try {
      process.kill(pid, 'SIGTERM');
      alive.push(pid);
    } catch {
      // 已退出。
    }
  }
  await sleep(1000);
  for (const pid of alive) {
    try {
      process.kill(pid, 'SIGKILL');
    } catch {
      // 已退出。
    }
  }
}

// ── 统计 ────────────────────────────────────────────────────────────────
function percentile(sortedAsc, p) {
  if (sortedAsc.length === 0) {
    return null;
  }
  const index = Math.min(
    sortedAsc.length - 1,
    Math.max(0, Math.ceil((p / 100) * sortedAsc.length) - 1)
  );
  return sortedAsc[index];
}

function summarizeFrames(deltas) {
  const clean = deltas.filter((value) => Number.isFinite(value) && value > 0);
  if (clean.length === 0) {
    return {
      samples: 0,
      avgFps: null,
      p50FrameMs: null,
      p95FrameMs: null,
      maxFrameMs: null,
      totalMs: 0
    };
  }
  const totalMs = clean.reduce((sum, value) => sum + value, 0);
  const sorted = [...clean].sort((a, b) => a - b);
  return {
    samples: clean.length,
    avgFps: Number((clean.length / (totalMs / 1000)).toFixed(1)),
    p50FrameMs: Number(percentile(sorted, 50).toFixed(2)),
    p95FrameMs: Number(percentile(sorted, 95).toFixed(2)),
    maxFrameMs: Number(Math.max(...clean).toFixed(2)),
    totalMs: Number(totalMs.toFixed(1))
  };
}

// ── 注入的 rAF 采样器 ───────────────────────────────────────────────────
// 口径：只记录相邻 rAF 回调的时间差；mark 会把基准时间重置为「此刻」，
// 从而把 WebDriver 往返期间的空闲时间排除在动线采样之外。
const SAMPLER_SCRIPT = `
window.__perfFrames = [];
window.__perfRunning = true;
window.__perfLast = performance.now();
function __perfTick(now) {
  if (!window.__perfRunning) { return; }
  window.__perfFrames.push(now - window.__perfLast);
  window.__perfLast = now;
  window.requestAnimationFrame(__perfTick);
}
window.__perfTick = __perfTick;
window.requestAnimationFrame(__perfTick);
window.__perfMark = function () {
  window.__perfLast = performance.now();
  return window.__perfFrames.length;
};
window.__perfSlice = function (from) {
  return window.__perfFrames.slice(from);
};
return true;
`;

/**
 * A/B 实验注入：把带 backdrop-filter 的遮罩在运行时改成 none（只覆盖，不改源文件）。
 * 真实类名以 web/src/app/styles.css 为准：`.city-drawer-overlay`（:803）、
 * `.event-dialog-overlay`（:3668）——全仓仅这两处使用 backdrop-filter。
 */
const NO_BLUR_CSS =
  '.city-drawer-overlay, .event-dialog-overlay { backdrop-filter: none !important; }';

/**
 * 归因实验用的覆盖样式预设（只注入，不改源文件）。
 * 选择器均已核对存在于 web/src/app/styles.css：
 *   - `.map-tooltip`（:776）
 *   - `.map-node:hover .map-node-inner` / `.map-node:focus-visible .map-node-inner`（:664-666，含 scale(1.12)）
 */
const NO_TOOLTIP_CSS = '.map-tooltip { display: none !important; }';
const NO_HOVER_SCALE_CSS =
  '.map-node:hover .map-node-inner, .map-node:focus-visible .map-node-inner { transform: none !important; }';
const INJECT_PRESETS = {
  'no-tooltip': NO_TOOLTIP_CSS,
  'no-hover-scale': NO_HOVER_SCALE_CSS,
  both: `${NO_TOOLTIP_CSS}\n${NO_HOVER_SCALE_CSS}`
};

// ── 主流程 ──────────────────────────────────────────────────────────────
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const errors = [];
  const started = new Date();
  const pageUrl = `http://127.0.0.1:${opts.port}/#/`;
  const driverLogPath = opts.out.replace(/\.json$/i, '') + '-geckodriver.log';

  // 临时存档目录：每次跑都从干净状态开始，绝不污染真实存档。
  rmSync(opts.saves, { recursive: true, force: true });
  mkdirSync(opts.saves, { recursive: true });
  mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });

  let driverProcess = null;
  let driverLogStream = null;
  const driver = new WebDriver(opts.driverPort);
  let createdSession = false;
  let roots = [];
  /** passLabel -> { deltas, flows: { 动线名: 结果 } }，逐条写入，失败也保留已完成部分。 */
  const passes = {};
  let idle = null;
  let idleFocused = null;
  let experiment = null;
  let memory = null;
  let environment = null;
  let health = null;
  let sessionId = null;

  try {
    // 0) 宿主预检：宿主由外部启动（--no-browser --port <port> --saves <dir>）。
    health = await waitForHost(opts.port);

    // 1) 拉起 geckodriver 子进程（记录 PID）。
    driverLogStream = createWriteStream(driverLogPath, { flags: 'w' });
    driverProcess = spawn(opts.driver, ['--port', String(opts.driverPort), '--log', 'info'], {
      stdio: ['ignore', 'pipe', 'pipe']
    });
    driverProcess.stdout.pipe(driverLogStream);
    driverProcess.stderr.pipe(driverLogStream);
    console.error(`[probe] geckodriver 已启动 pid=${driverProcess.pid}（日志：${driverLogPath}）`);

    await waitForDriver(driver, 20000);

    // 2) 创建 Firefox headless 会话（失败自动退回显式 binary）。
    const capabilities =
      (await driver.newSession({
        headless: opts.headless,
        binary: opts.binary
      })) ?? {};
    createdSession = true;
    sessionId = driver.sessionId;
    environment = {
      node: process.version,
      platform: `${process.platform} ${process.arch}`,
      os: readOsRelease(),
      firefox: capabilities.browserVersion ?? null,
      firefoxUserAgent: capabilities.userAgent ?? null,
      firefoxBuildId: capabilities['moz:buildID'] ?? null,
      geckodriver: capabilities['moz:geckodriverVersion'] ?? null,
      headless: capabilities['moz:headless'] ?? null,
      firefoxProcessId: capabilities['moz:processID'] ?? null
    };
    console.error(
      `[probe] 会话已建立：Firefox ${environment.firefox}（headless=${environment.headless}）`
    );

    await driver.setTimeouts();
    await driver.setWindowRect(opts.windowWidth, opts.windowHeight);

    // 3) 基线内存：同一个会话、导航到游戏之前（about:blank）先采一次同一棵进程树。
    const initialUrl = await driver.execute('return location.href;');
    if (initialUrl !== 'about:blank') {
      await driver.navigate('about:blank');
    }
    await sleep(1500); // 等浏览器把内容/合成子进程拉齐，否则基线会偏低。
    roots = collectRootPids(driverProcess, opts.driverPort, environment);
    const baselineMemory = sampleMemory(roots);
    console.error(
      `[probe] 基线 RSS：${baselineMemory.totalRssMb} MB（${baselineMemory.processCount} 个进程，about:blank）`
    );

    // 4) 打开主菜单，等待「在槽位 1 开新局」可用。
    await driver.navigate(pageUrl);
    await waitForJs(
      driver,
      `return !!document.querySelector('button[aria-label="在槽位 1 开新局"]:not([disabled])');`,
      30000,
      '主菜单「在槽位 1 开新局」按钮'
    );
    const newGameButton = await driver.findElement('button[aria-label="在槽位 1 开新局"]');
    if (newGameButton === null) {
      throw new WebDriverError('开新局', '找不到「在槽位 1 开新局」按钮');
    }
    await driver.clickElement(newGameButton);

    // 5) 等对局加载完成（地图 SVG 出现），并关掉可能自动弹出的待处理事件弹窗。
    await waitForJs(driver, `return !!document.querySelector('svg.map-svg');`, 40000, '主地图 SVG');
    await dismissEventDialog(driver);
    await waitForJs(
      driver,
      `return document.querySelectorAll('.map-nodes > g[role="button"]').length >= 30;`,
      20000,
      '地图城池节点（≥30）'
    );

    // 6) 实验注入（可选）：--no-blur / --inject=<preset>，都只注入覆盖样式，不改源文件。
    const injections = [];
    if (opts.noBlur) {
      injections.push(['no-blur', NO_BLUR_CSS]);
    }
    if (opts.inject !== null) {
      injections.push([opts.inject, INJECT_PRESETS[opts.inject]]);
    }
    experiment = {
      noBlur: opts.noBlur,
      inject: opts.inject,
      names: [],
      injectedCss: [],
      injected: false
    };
    if (injections.length > 0) {
      const results = await driver.execute(
        `const applied = [];
         for (const pair of arguments[0]) {
           const style = document.createElement('style');
           style.setAttribute('data-perf-probe', pair[0]);
           style.textContent = pair[1];
           document.head.appendChild(style);
           applied.push(document.querySelector('style[data-perf-probe="' + pair[0] + '"]') !== null);
         }
         return applied;`,
        [injections]
      );
      experiment = {
        noBlur: opts.noBlur,
        inject: opts.inject,
        names: injections.map((pair) => pair[0]),
        injectedCss: injections.map((pair) => pair[1]),
        injected: Array.isArray(results) && results.every((flag) => flag === true)
      };
      console.error(
        `[probe] 注入实验：${experiment.names.join(', ')}（applied=${experiment.injected}）`
      );
    }
    await driver.execute(SAMPLER_SCRIPT);

    // 7) 冷/热两遍：cold 含首次懒加载与首次 Radix 挂载；warm 页面不刷新重跑同样动线。
    await runPass(driver, opts, passes, 'cold', null);
    await runPass(driver, opts, passes, 'warm', async () => {
      // warm 遍必须从地图起步：切面板会卸载地图，起点不一致会让对比失真。
      await clickNavButton(driver, 0, '地图');
      await waitForJs(
        driver,
        `return !!document.querySelector('.map-nodes');`,
        15000,
        '地图节点层'
      );
      await sleep(300);
    });

    // 7b) idle 对照：页面停在地图、零交互。用来区分「环境节流」与「应用阻塞」。
    idle = await runIdleSegment(driver, opts, {
      label: 'idle',
      detail: '停在地图、不做任何交互',
      focus: false
    });
    idleFocused = await runIdleSegment(driver, opts, {
      label: 'idleFocused',
      detail: 'window.focus() 后不做任何交互',
      focus: true
    });

    // 8) 游戏跑完后再采一次同一棵进程树 RSS，与基线相减得到游戏自身增量。
    await driver.execute('window.__perfRunning = false; return true;');
    const gameMemory = sampleMemory(roots);
    memory = {
      scope: '本探针 spawn 的 geckodriver 进程树（含 firefox 及其 content/GPU 子进程）',
      includesBrowserOverhead: true,
      baseline: baselineMemory,
      game: gameMemory,
      baselineRssMb: baselineMemory.totalRssMb,
      gameRssMb: gameMemory.totalRssMb,
      deltaRssMb: Number((gameMemory.totalRssMb - baselineMemory.totalRssMb).toFixed(1)),
      baselineProcessCount: baselineMemory.processCount,
      gameProcessCount: gameMemory.processCount,
      // 兼容旧字段：totalRssMb 仍然是 game 快照的全量（含浏览器基座）。
      totalRssMb: gameMemory.totalRssMb,
      processCount: gameMemory.processCount,
      processes: gameMemory.processes
    };

    await driver.releasePointer();
  } catch (err) {
    const record =
      err instanceof WebDriverError
        ? err.toRecord()
        : {
            stage: 'probe',
            message: String(err && err.stack ? err.stack : err),
            httpStatus: null,
            responseBody: null
          };
    errors.push(record);
    if (err instanceof WebDriverError && err.body !== null) {
      console.error(`[probe] 失败（${record.stage}）：${err.message}`);
      console.error(`[probe] 原始响应：${err.body}`);
    } else {
      console.error(`[probe] 失败：${record.message}`);
    }
    // 失败时也要把已完成的那部分动线数字留下（passes 里已逐条写入）。
    if (memory === null) {
      try {
        roots = collectRootPids(driverProcess, opts.driverPort, environment);
        if (roots.length > 0) {
          const snapshot = sampleMemory(roots);
          memory = {
            scope: '本探针 spawn 的 geckodriver 进程树（含 firefox 及其 content/GPU 子进程）',
            includesBrowserOverhead: true,
            baseline: null,
            game: snapshot,
            baselineRssMb: null,
            gameRssMb: snapshot.totalRssMb,
            deltaRssMb: null,
            baselineProcessCount: null,
            gameProcessCount: snapshot.processCount,
            totalRssMb: snapshot.totalRssMb,
            processCount: snapshot.processCount,
            processes: snapshot.processes
          };
        }
      } catch {
        // 保底失败不覆盖主错误。
      }
    }
  } finally {
    // 收尾：销毁会话 → 杀掉自己拉起的整棵进程树 → 清理临时存档目录。
    if (createdSession) {
      await driver.deleteSession().catch(() => {});
    }
    const killRoots = [...new Set([...(roots ?? []), driverProcess?.pid].filter(Boolean))];
    if (killRoots.length > 0) {
      await killTree(collectTree(killRoots).map((entry) => entry.pid));
    }
    if (driverProcess !== null && driverProcess.exitCode === null) {
      try {
        driverProcess.kill('SIGKILL');
      } catch {
        // 已退出。
      }
    }
    if (driverLogStream !== null) {
      await new Promise((resolve) => driverLogStream.end(resolve));
    }
    if (!opts.keepSaves) {
      rmSync(opts.saves, { recursive: true, force: true });
    }
  }

  const cold = summarizePass(passes.cold);
  const warm = summarizePass(passes.warm);
  const idleSummary =
    idle === null
      ? null
      : {
          detail: idle.detail,
          ...summarizeFrames(Array.isArray(idle.deltas) ? idle.deltas : [])
        };
  const idleFocusedSummary =
    idleFocused === null
      ? null
      : {
          detail: idleFocused.detail,
          focusApplied: idleFocused.focusApplied,
          ...summarizeFrames(Array.isArray(idleFocused.deltas) ? idleFocused.deltas : [])
        };

  const targetAvgFps = 60;
  const targetP95 = 20;
  const targetRssMb = 500;
  // 判定以 warm（稳定态）为基准：cold 含首次懒加载/首次挂载的一次性开销。
  const verdictBasis = warm;
  const verdict = {
    avgFps:
      verdictBasis.avgFps === null
        ? 'UNMEASURED'
        : verdictBasis.avgFps >= targetAvgFps
          ? 'PASS'
          : 'FAIL',
    p95FrameMs:
      verdictBasis.p95FrameMs === null
        ? 'UNMEASURED'
        : verdictBasis.p95FrameMs <= targetP95
          ? 'PASS'
          : 'FAIL',
    // 内存以 delta（游戏增量）判定；total 含浏览器基座，不作为验收口径。
    rssMb:
      memory === null || memory.deltaRssMb === null
        ? 'UNMEASURED'
        : memory.deltaRssMb <= targetRssMb
          ? 'PASS'
          : 'FAIL',
    rssScope: 'delta（gameRssMb - baselineRssMb）',
    fpsBasis: 'warm 遍（稳定态）',
    thresholds: { avgFps: targetAvgFps, p95FrameMs: targetP95, rssMb: targetRssMb }
  };

  const report = {
    timestamp: started.toISOString(),
    finishedAt: new Date().toISOString(),
    host: { url: pageUrl, port: opts.port, health },
    driver: {
      binary: opts.driver,
      port: opts.driverPort,
      pid: driverProcess?.pid ?? null,
      logPath: driverLogPath,
      launchedFirefox: createdSession,
      sessionId
    },
    environment,
    experiment,
    fps: {
      sampleUnit: '相邻 rAF 回调时间差（ms）',
      cold,
      warm,
      idle: idleSummary,
      idleFocused: idleFocusedSummary
    },
    memory,
    verdict,
    errors
  };

  writeFileSync(opts.out, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  printSummary(report, opts);

  if (errors.length > 0) {
    process.exitCode = 1;
  }
}

/** 帧数据统计：把一帧一帧的 delta 汇总为 avgFps/p50/p95/max。 */
function summarizePass(pass) {
  if (pass === undefined) {
    return { samples: 0, avgFps: null, p50FrameMs: null, p95FrameMs: null, maxFrameMs: null };
  }
  const flows = {};
  for (const [name, flow] of Object.entries(pass.flows ?? {})) {
    flows[name] = {
      detail: flow.detail,
      overlayBackdropFilter: flow.overlayBackdropFilter ?? null,
      ...summarizeFrames(Array.isArray(flow.deltas) ? flow.deltas : [])
    };
  }
  return { ...summarizeFrames(Array.isArray(pass.deltas) ? pass.deltas : []), flows };
}

// ── 辅助 ────────────────────────────────────────────────────────────────
function readOsRelease() {
  try {
    const text = readFileSync('/etc/os-release', 'utf8');
    const match = text.match(/^PRETTY_NAME="?([^"\n]+)"?$/m);
    return match ? match[1] : process.platform;
  } catch {
    return process.platform;
  }
}

/** 汇总内存统计的根进程：spawn 的 geckodriver + 残留包装进程 + Firefox 主进程。 */
function collectRootPids(driverProcess, driverPort, environment) {
  return [
    driverProcess?.pid,
    ...findGeckodriverPids(driverPort),
    ...(environment?.firefoxProcessId ? [environment.firefoxProcessId] : [])
  ].filter(Boolean);
}

/**
 * 跑一遍三条动线，并把这遍的帧切片与分动线结果写入 passes[label]。
 * prepare 用于把页面恢复到统一起点（warm 遍需要先切回地图）。
 */
async function runPass(driver, opts, passes, label, prepare) {
  if (prepare !== null) {
    await prepare();
  }
  const start = await driver.execute('return window.__perfMark();');
  const pass = { deltas: [], flows: {} };
  passes[label] = pass;
  console.error(`[probe] ${label} 遍开始`);
  pass.flows['悬停 40 城'] = await runHoverCities(driver, opts);
  pass.flows['切换 5 面板'] = await runSwitchPanels(driver);
  pass.flows['开合城池抽屉'] = await runOpenCloseDrawer(driver);
  pass.deltas = (await driver.execute('return window.__perfSlice(arguments[0]);', [start])) ?? [];
}

/**
 * idle 对照段：不做任何交互，只让 rAF 采样器跑固定时长。
 * 起点先 mark 一次，确保只统计这 2 秒内的帧（前面 WebDriver 往返的空闲不算）。
 * focus=true 时先执行 window.focus()，并记录 document.hasFocus() 的真实返回值
 * ——headless 下 focus 可能无效，这里如实记录，不做假设。
 */
async function runIdleSegment(driver, opts, { label, detail, focus }) {
  let focusApplied = null;
  if (focus) {
    focusApplied = await driver.execute('window.focus(); return document.hasFocus();');
  }
  const start = await driver.execute('return window.__perfMark();');
  console.error(`[probe] ${label} 对照段开始（${opts.idleDurationMs}ms）`);
  await sleep(opts.idleDurationMs);
  const deltas = (await driver.execute('return window.__perfSlice(arguments[0]);', [start])) ?? [];
  return {
    category: 'idle',
    label,
    detail,
    focusApplied,
    deltas: Array.isArray(deltas) ? deltas : []
  };
}

/** 预检宿主：/api/health 必须可达（宿主由外部以 --no-browser 启动）。 */
async function waitForHost(port) {
  const url = `http://127.0.0.1:${port}/api/health`;
  let lastError = null;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    try {
      const res = await fetch(url);
      if (res.ok) {
        return await res.json().catch(() => null);
      }
      lastError = new WebDriverError(
        '宿主预检',
        `HTTP ${res.status}`,
        res.status,
        await res.text()
      );
    } catch (err) {
      lastError = new WebDriverError('宿主预检', `无法连接 ${url}：${err.message}`);
    }
    await sleep(500);
  }
  throw lastError ?? new WebDriverError('宿主预检', '宿主不可达');
}

/** 等 geckodriver 的 /status 变为 ready。 */
async function waitForDriver(driver, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const status = await driver.status();
      if (status?.ready === true) {
        return status;
      }
    } catch {
      // 端口还没起来。
    }
    await sleep(300);
  }
  throw new WebDriverError('geckodriver 启动', `${timeoutMs}ms 内 /status 未就绪`);
}

/** 轮询注入的 JS 条件表达式，直到为真。 */
async function waitForJs(driver, script, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    last = await driver.execute(script);
    if (last) {
      return last;
    }
    await sleep(150);
  }
  throw new WebDriverError(
    '等待超时',
    `等待「${label}」超过 ${timeoutMs}ms（最后一次取值：${JSON.stringify(last)}）`
  );
}

/** 新局可能自动弹出待处理事件对话框；点它头部的按钮关掉，避免挡住后续点击。 */
async function dismissEventDialog(driver) {
  const found = await driver.execute(
    `const dialog = document.querySelector('.event-dialog');
     if (!dialog) { return false; }
     const btn = dialog.querySelector('.event-dialog-head button');
     if (btn) { btn.click(); }
     return true;`
  );
  if (found) {
    await sleep(400);
  }
}

/**
 * 动线①：地图上依次悬停 40 座城池。
 * 用 W3C pointer 动作真实移动鼠标（不是合成事件），每个节点之间 pause 一段时间，
 * 让 rAF 有采样窗口，也能触发 React 的 mouseenter → tooltip 重渲染。
 */
async function runHoverCities(driver, opts) {
  const start = await driver.execute('return window.__perfMark();');
  const nodes = await driver.findElements('.map-nodes > g[role="button"]');
  const labels = await driver.execute(
    'return Array.from(document.querySelectorAll(\'.map-nodes > g[role="button"]\')).map((el) => el.getAttribute("aria-label"));'
  );
  const actions = [];
  for (const elementId of nodes) {
    actions.push({ type: 'pointerMove', duration: 0, origin: elementRef(elementId), x: 0, y: 0 });
    actions.push({ type: 'pause', duration: opts.hoverDwellMs });
  }
  await driver.performPointer(actions);
  const deltas = (await driver.execute('return window.__perfSlice(arguments[0]);', [start])) ?? [];
  return {
    category: 'hover-cities',
    detail: `悬停 ${nodes.length} 座城池（每城停留 ${opts.hoverDwellMs}ms）`,
    hoveredCount: nodes.length,
    labels: Array.isArray(labels) ? labels : null,
    deltas: Array.isArray(deltas) ? deltas : []
  };
}

/**
 * 点击左侧导航的第 index 个按钮。
 * 必须每次现查元素：路由在 #/game 与 #/city/:id 之间切换时，App 的分支位置不同，
 * GameShell 会整体重挂载，之前拿到的 element 引用立即变成 stale。
 */
async function clickNavButton(driver, index, label) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const buttons = await driver.findElements('.game-nav button');
    const target = buttons[index];
    if (target === undefined) {
      throw new WebDriverError('导航', `导航按钮索引 ${index}（${label}）不存在`);
    }
    try {
      await driver.clickElement(target);
      return;
    } catch (err) {
      const stale = typeof err.body === 'string' && err.body.includes('stale element reference');
      if (!stale || attempt === 2) {
        throw err;
      }
      await sleep(250);
    }
  }
}

/**
 * 动线②：依次切换左侧五个面板（内政/人事/军务/外交/朝政）。
 * 内政项会打开君主所在城的抽屉，抽屉遮罩挡住左侧导航；这里按真实路径先点「关闭详情」
 * 再继续，否则后面的点击会被 overlay 拦截。每次点击后等目标面板根节点出现，
 * 保证 lazy chunk 已完成加载（否则测到的是骨架屏）。
 */
async function runSwitchPanels(driver) {
  const start = await driver.execute('return window.__perfMark();');
  const plan = [
    { index: 1, label: '内政', selector: '.city-drawer', closeDrawer: true },
    { index: 2, label: '人事', selector: '.personnel-screen' },
    { index: 3, label: '军务', selector: '.military-screen' },
    { index: 4, label: '外交', selector: '.diplomacy-panel' },
    { index: 5, label: '朝政', selector: '.policy-panel' }
  ];
  const visited = [];
  let overlayBackdropFilter = null;
  for (const step of plan) {
    await clickNavButton(driver, step.index, step.label);
    await waitForJs(
      driver,
      `return !!document.querySelector('${step.selector}');`,
      20000,
      `面板「${step.label}」根节点`
    );
    await sleep(500); // 让面板完成首次渲染，给 rAF 留采样窗口。
    visited.push(step.label);
    if (step.closeDrawer === true) {
      // 记录遮罩的实际计算值，用于证明 --no-blur 覆盖样式是否生效。
      overlayBackdropFilter = await driver.execute(
        `const el = document.querySelector('.city-drawer-overlay');
         return el === null ? null : getComputedStyle(el).backdropFilter;`
      );
      await closeCityDrawer(driver);
    }
  }
  const deltas = (await driver.execute('return window.__perfSlice(arguments[0]);', [start])) ?? [];
  return {
    category: 'switch-panels',
    detail: `依次切换 ${visited.join(' → ')}`,
    visited,
    overlayBackdropFilter: overlayBackdropFilter ?? null,
    deltas: Array.isArray(deltas) ? deltas : []
  };
}

/** 点抽屉头部的「关闭详情」，等抽屉与遮罩一起消失。 */
async function closeCityDrawer(driver) {
  const closeButton = await driver.findElement('.city-drawer-head button');
  if (closeButton === null) {
    throw new WebDriverError('关闭城池抽屉', '找不到抽屉的「关闭详情」按钮');
  }
  await driver.clickElement(closeButton);
  await waitForJs(driver, `return !document.querySelector('.city-drawer');`, 20000, '城池抽屉关闭');
  await sleep(300);
}

/** 动线③：回地图 → 点开一座城池抽屉 → 关闭。 */
async function runOpenCloseDrawer(driver) {
  await clickNavButton(driver, 0, '地图');
  await waitForJs(driver, `return !!document.querySelector('.map-nodes');`, 15000, '地图节点层');
  await sleep(300);

  const start = await driver.execute('return window.__perfMark();');
  const nodes = await driver.findElements('.map-nodes > g[role="button"]');
  if (nodes.length === 0) {
    throw new WebDriverError('城池抽屉', '地图上没有可点击的城池节点');
  }
  const label = await driver
    .execute('return arguments[0].getAttribute("aria-label");', [elementRef(nodes[0])])
    .catch(() => null);
  await driver.performPointer([
    { type: 'pointerMove', duration: 0, origin: elementRef(nodes[0]), x: 0, y: 0 },
    { type: 'pointerDown', button: 0 },
    { type: 'pointerUp', button: 0 }
  ]);
  await waitForJs(driver, `return !!document.querySelector('.city-drawer');`, 20000, '城池抽屉');
  await sleep(700);
  await closeCityDrawer(driver);
  await sleep(400);
  const deltas = (await driver.execute('return window.__perfSlice(arguments[0]);', [start])) ?? [];
  return {
    category: 'open-close-drawer',
    detail: `打开并关闭城池抽屉（${label ?? '首个节点'}）`,
    cityLabel: label,
    deltas: Array.isArray(deltas) ? deltas : []
  };
}

function fmt(value, suffix = '') {
  return value === null || value === undefined ? 'n/a' : `${value}${suffix}`;
}

function printSummary(report, opts) {
  const line = '─'.repeat(68);
  console.log(line);
  console.log('P4-07 浏览器性能探针结果');
  console.log(line);
  console.log(`时间        : ${report.timestamp}`);
  console.log(`页面        : ${report.host.url}`);
  console.log(
    `环境        : Node ${report.environment?.node ?? '?'} · Firefox ${
      report.environment?.firefox ?? '?'
    } · geckodriver ${report.environment?.geckodriver ?? '?'} · headless=${
      report.environment?.headless ?? '?'
    }`
  );
  console.log(line);
  console.log('帧率：cold（含首次懒加载/首次挂载） vs warm（稳定态，判定基准） vs idle 对照');
  const rows = [
    ['cold', report.fps.cold],
    ['warm', report.fps.warm],
    ['idle', report.fps.idle],
    ['idleF', report.fps.idleFocused]
  ];
  for (const [label, pass] of rows) {
    if (pass === null || pass === undefined) {
      console.log(`  ${label.padEnd(5, ' ')} n/a`);
      continue;
    }
    console.log(
      `  ${label.padEnd(5, ' ')} 平均 ${fmt(pass.avgFps).padStart(6, ' ')} fps · ` +
        `p50 ${fmt(pass.p50FrameMs, 'ms').padStart(8, ' ')} · ` +
        `p95 ${fmt(pass.p95FrameMs, 'ms').padStart(8, ' ')} · ` +
        `max ${fmt(pass.maxFrameMs, 'ms').padStart(9, ' ')} · ${fmt(pass.samples)} 帧`
    );
  }
  if (report.fps.idleFocused !== null && report.fps.idleFocused !== undefined) {
    console.log(`  idleF 的 document.hasFocus() = ${report.fps.idleFocused.focusApplied}`);
  }
  if (report.experiment !== null && (report.experiment.names ?? []).length > 0) {
    const bg = report.fps.warm?.flows?.['切换 5 面板']?.overlayBackdropFilter ?? null;
    console.log(
      `  注入实验    : ${report.experiment.names.join(', ')} · applied=${report.experiment.injected}` +
        (bg === null ? '' : ` · 遮罩 backdrop-filter=${bg}`)
    );
  }
  console.log('  分动线（p95 / max）：');
  for (const [label, pass] of rows.slice(0, 2)) {
    for (const [name, flow] of Object.entries(pass.flows ?? {})) {
      console.log(
        `    ${label.padEnd(5, ' ')} ${name.padEnd(12, ' ')} ` +
          `平均 ${fmt(flow.avgFps).padStart(6, ' ')} fps · ` +
          `p95 ${fmt(flow.p95FrameMs, 'ms').padStart(8, ' ')} · ` +
          `max ${fmt(flow.maxFrameMs, 'ms').padStart(9, ' ')} · ${fmt(flow.samples)} 帧`
      );
    }
  }
  console.log(line);
  console.log('内存分档（探针自身进程树 RSS，含浏览器基座，保守上界）');
  if (report.memory === null) {
    console.log('  未能测量');
  } else {
    console.log(
      `  baseline  : ${fmt(report.memory.baselineRssMb, ' MB')}（${
        report.memory.baselineProcessCount ?? '?'
      } 个进程，about:blank，导航到游戏之前）`
    );
    console.log(
      `  game      : ${fmt(report.memory.gameRssMb, ' MB')}（${report.memory.gameProcessCount} 个进程）`
    );
    console.log(
      `  delta     : ${fmt(report.memory.deltaRssMb, ' MB')}   （目标 ≤ 500 MB，只算游戏增量）`
    );
    const top = [...report.memory.processes].sort((a, b) => b.rssKb - a.rssKb).slice(0, 5);
    for (const entry of top) {
      console.log(`    - pid ${entry.pid} ${entry.name} : ${(entry.rssKb / 1024).toFixed(1)} MB`);
    }
  }
  console.log(line);
  console.log(
    `判定        : FPS(warm) ${report.verdict.avgFps} · p95(warm) ${report.verdict.p95FrameMs} · ` +
      `RSS(delta) ${report.verdict.rssMb}`
  );
  if (report.errors.length > 0) {
    console.log(line);
    console.log(`错误 ${report.errors.length} 条：`);
    for (const error of report.errors) {
      console.log(`  [${error.stage}] ${error.message}`);
      if (error.responseBody !== null) {
        console.log(`    原始响应：${error.responseBody}`);
      }
    }
  }
  console.log(line);
  console.log(`JSON 已写入：${opts.out}`);
}

main().catch((err) => {
  console.error(`[probe] 未捕获异常：${err && err.stack ? err.stack : err}`);
  process.exit(1);
});
