/**
 * P4-03 平衡模拟 CLI：
 *   npm run sim -- --games=1000 --seed=617 --max-years=8 --out=sim-output
 * 输出 metrics.json + games.csv；默认 1000 局、8 年视野、4 个 worker。
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { validateGameData } from '../data/loader';
import { simulateGame, type SimGameResult } from './simulate';

interface SimArgs {
  games: number;
  seed: number;
  maxYears: number;
  outDir: string;
  workers: number;
  worker: boolean;
  workerStart: number;
  workerGames: number;
  /** rotate 或具体势力 id；平衡模拟默认轮换。 */
  player: string;
}

function readArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = process.argv.find((arg) => arg.startsWith(prefix));
  if (inline !== undefined) {
    return inline.slice(prefix.length);
  }
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function parseArgs(): SimArgs {
  const games = Number(readArg('games') ?? 1000);
  const seed = Number(readArg('seed') ?? 617);
  // 默认 8 年视野，保证 1000 局可在 5 分钟内完成；深跑用 --max-years=15/20。
  const maxYears = Number(readArg('max-years') ?? 8);
  if (!Number.isInteger(games) || games <= 0) {
    throw new Error('--games 必须是正整数');
  }
  if (!Number.isInteger(seed) || seed < 0) {
    throw new Error('--seed 必须是非负整数');
  }
  if (!Number.isFinite(maxYears) || maxYears <= 0) {
    throw new Error('--max-years 必须是正数');
  }
  const workers = Number(readArg('workers') ?? Math.min(4, os.cpus().length, games));
  return {
    games,
    seed,
    maxYears,
    outDir: path.resolve(process.cwd(), readArg('out') ?? 'sim-output'),
    workers: Number.isInteger(workers) && workers > 0 ? workers : 1,
    worker: process.argv.includes('--worker'),
    workerStart: Number(readArg('worker-start') ?? 0),
    workerGames: Number(readArg('worker-games') ?? games),
    player: readArg('player') ?? 'rotate'
  };
}

function readJson(name: string): unknown {
  return JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public', 'data', name), 'utf8'));
}

function median(values: number[]): number {
  if (values.length === 0) {
    return 0;
  }
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function aggregate(results: SimGameResult[], args: SimArgs) {
  const unified = results.filter((result) => result.endReason === 'unified');
  const years = results.map((result) => result.years);
  const winCounts: Record<string, number> = {};
  for (const result of unified) {
    if (result.winner !== null) {
      winCounts[result.winner] = (winCounts[result.winner] ?? 0) + 1;
    }
  }
  return {
    schemaVersion: 1,
    options: {
      games: args.games,
      seed: args.seed,
      maxYears: args.maxYears,
      player: args.player
    },
    summary: {
      games: results.length,
      unified: unified.length,
      unificationRate: results.length === 0 ? 0 : unified.length / results.length,
      errors: results.filter((result) => result.endReason === 'error').length,
      noCities: results.filter((result) => result.endReason === 'no_cities').length,
      avgYears: years.reduce((sum, value) => sum + value, 0) / Math.max(1, years.length),
      medianYears: median(years),
      avgFactionsAlive:
        results.reduce((sum, result) => sum + result.factionsAlive, 0) /
        Math.max(1, results.length),
      avgCities:
        results.reduce((sum, result) => sum + result.cities, 0) / Math.max(1, results.length),
      avgGold:
        results.reduce((sum, result) => sum + result.totalGold, 0) / Math.max(1, results.length),
      avgFood:
        results.reduce((sum, result) => sum + result.totalFood, 0) / Math.max(1, results.length),
      totalBattles: results.reduce((sum, result) => sum + result.battles, 0),
      totalCityCaptures: results.reduce((sum, result) => sum + result.cityCaptures, 0),
      totalAttackerWins: results.reduce((sum, result) => sum + result.attackerWins, 0),
      avgPowerRatio:
        results.reduce((sum, result) => sum + result.attackerPowerSum, 0) /
        Math.max(
          1,
          results.reduce((sum, result) => sum + result.defenderPowerSum, 0)
        ),
      avgTroopRatio:
        results.reduce((sum, result) => sum + result.attackerTroopsSum, 0) /
        Math.max(
          1,
          results.reduce((sum, result) => sum + result.defenderTroopsSum, 0)
        ),
      totalEliminations: results.reduce((sum, result) => sum + result.eliminations, 0),
      totalAiCommands: results.reduce((sum, result) => sum + result.aiCommands, 0),
      totalEventChoices: results.reduce((sum, result) => sum + result.eventChoices, 0)
    },
    winCounts,
    results
  };
}

function toCsv(results: SimGameResult[]): string {
  const columns: Array<keyof SimGameResult> = [
    'seed',
    'playerFactionId',
    'months',
    'years',
    'endReason',
    'winner',
    'factionsAlive',
    'cities',
    'totalGold',
    'totalFood',
    'totalGarrison',
    'battles',
    'cityCaptures',
    'attackerWins',
    'attackerPowerSum',
    'defenderPowerSum',
    'attackerTroopsSum',
    'defenderTroopsSum',
    'eliminations',
    'firstEliminationYear',
    'aiCommands',
    'aiEvaluations',
    'eventChoices',
    'error'
  ];
  const escape = (value: unknown): string => {
    const text = value === null || value === undefined ? '' : String(value);
    return /[",\n]/.test(text) ? `"${text.split('"').join('""')}"` : text;
  };
  return [
    columns.join(','),
    ...results.map((result) => columns.map((column) => escape(result[column])).join(','))
  ].join('\n');
}

function loadData() {
  return validateGameData({
    cities: readJson('cities.json') as unknown[],
    factions: readJson('factions.json') as unknown[],
    officers: readJson('officers.json') as unknown[],
    balance: readJson('balance.json')
  });
}

function runGames(
  args: SimArgs,
  start: number,
  count: number,
  data: ReturnType<typeof loadData>
): SimGameResult[] {
  const results: SimGameResult[] = [];
  for (let index = 0; index < count; index += 1) {
    const gameIndex = start + index;
    const playerFactionId =
      args.player === 'rotate' ? data.factions[gameIndex % data.factions.length]?.id : args.player;
    results.push(
      simulateGame(data, {
        seed: args.seed + gameIndex,
        maxYears: args.maxYears,
        playerFactionId
      })
    );
    if ((index + 1) % 100 === 0 || index + 1 === count) {
      process.stdout.write(`\r模拟 ${index + 1}/${count}`);
    }
  }
  process.stdout.write('\n');
  return results;
}

function workerMain(args: SimArgs): void {
  const results = runGames(args, args.workerStart, args.workerGames, loadData());
  process.stdout.write(`__SIM_RESULTS__${JSON.stringify(results)}\n`);
}

function runWorker(args: SimArgs, start: number, count: number): Promise<SimGameResult[]> {
  return new Promise((resolve, reject) => {
    const entry = path.resolve(process.cwd(), 'node_modules/vite-node/vite-node.mjs');
    const child = spawn(
      process.execPath,
      [
        entry,
        'src/sim/run.ts',
        '--worker',
        `--seed=${args.seed}`,
        `--worker-start=${start}`,
        `--worker-games=${count}`,
        `--max-years=${args.maxYears}`,
        `--player=${args.player}`
      ],
      { cwd: process.cwd(), stdio: ['ignore', 'pipe', 'inherit'] }
    );
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => {
      output += chunk.toString();
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`模拟 worker 退出码 ${code}`));
        return;
      }
      const marker = '__SIM_RESULTS__';
      const index = output.lastIndexOf(marker);
      if (index < 0) {
        reject(new Error('模拟 worker 未返回结果'));
        return;
      }
      try {
        resolve(JSON.parse(output.slice(index + marker.length).trim()) as SimGameResult[]);
      } catch (error) {
        reject(error);
      }
    });
  });
}

async function main(): Promise<void> {
  const args = parseArgs();
  if (args.worker) {
    workerMain(args);
    return;
  }

  const data = loadData();
  const started = Date.now();
  let results: SimGameResult[];
  if (args.workers <= 1) {
    results = runGames(args, 0, args.games, data);
  } else {
    const workerCount = Math.min(args.workers, args.games);
    const base = Math.floor(args.games / workerCount);
    const remainder = args.games % workerCount;
    let cursor = 0;
    const tasks: Array<Promise<SimGameResult[]>> = [];
    for (let index = 0; index < workerCount; index += 1) {
      const count = base + (index < remainder ? 1 : 0);
      if (count > 0) {
        tasks.push(runWorker(args, cursor, count));
      }
      cursor += count;
    }
    const chunks = await Promise.all(tasks);
    results = chunks.flat().sort((a, b) => a.seed - b.seed);
  }

  const report = aggregate(results, args);
  fs.mkdirSync(args.outDir, { recursive: true });
  fs.writeFileSync(path.join(args.outDir, 'metrics.json'), `${JSON.stringify(report, null, 2)}\n`);
  fs.writeFileSync(path.join(args.outDir, 'games.csv'), `${toCsv(results)}\n`);

  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`完成 ${args.games} 局，用时 ${elapsed}s（workers=${args.workers}）`);
  console.log(
    `统一 ${report.summary.unified}/${args.games}（${(report.summary.unificationRate * 100).toFixed(1)}%），中位年限 ${report.summary.medianYears.toFixed(2)}，错误 ${report.summary.errors}`
  );
  console.log(`输出：${path.join(args.outDir, 'metrics.json')}`);
  console.log(`输出：${path.join(args.outDir, 'games.csv')}`);
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
