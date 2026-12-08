#!/usr/bin/env node
// 工单交付命令：
//   node tools/order.js                         用随仓样例工单生成全部交付物到 out/
//   node tools/order.js --order wo.json --wav in.wav [--out out]
//   node tools/order.js --session order-session.json [--out out]   重开复现
//
// 产出：
//   workorder.json              规范化工单（含按帧监听值）
//   order-source-pcm16.wav      原录 PCM16（逐码血缘基准）
//   master-clean-pcm16.wav      净声母带 PCM16（可立体声播出、可折单声道）
//   removed-delta-int32.wav     移除差分整数 PCM WAV（32 位，超 PCM16 不截顶）
//   decision.json               签发/保护/缺证/有证未入选复核与裁决依据
//   verify.json                 成品硬规则独立复核结果
//   order-session.json          重开会话包（工单+原录+报告，可复现签发与成品）

import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { orderSample } from '../src/demo/order-sample.js';
import { processOrder } from '../src/order/pipeline.js';
import { decisionReport, sessionBundle, orderToJSON, bundleToWave } from '../src/order/report.js';
import { readWave } from '../src/wave/wav-read.js';
import { writeWave } from '../src/wave/wav-write.js';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--help' || token === '-h') flags.help = true;
    else if (token.startsWith('--')) {
      const key = token.slice(2);
      const eq = key.indexOf('=');
      if (eq >= 0) flags[key.slice(0, eq)] = key.slice(eq + 1);
      else flags[key] = argv[++i];
    }
  }
  return flags;
}

const asBuffer = bytes => Buffer.from(bytes);

async function writeArtifacts(outDir, result, { sourceWave, reopenedFrom = null }) {
  await mkdir(outDir, { recursive: true });
  const report = decisionReport(result);
  const bundle = sessionBundle(result, { savedAt: new Date().toISOString() });

  await writeFile(resolve(outDir, 'workorder.json'), JSON.stringify(orderToJSON(result.order), null, 2) + '\n');
  await writeFile(resolve(outDir, 'order-source-pcm16.wav'), asBuffer(writeWave(result.rate, sourceWave.tracks)));
  await writeFile(resolve(outDir, 'master-clean-pcm16.wav'), asBuffer(writeWave(result.rate, result.cleaned)));
  await writeFile(resolve(outDir, 'removed-delta-int32.wav'), asBuffer(writeWave(result.rate, result.delta, { bitsPerSample: 32 })));
  await writeFile(resolve(outDir, 'decision.json'), JSON.stringify(report, null, 2) + '\n');
  await writeFile(resolve(outDir, 'verify.json'), JSON.stringify(result.verification, null, 2) + '\n');
  await writeFile(resolve(outDir, 'order-session.json'), JSON.stringify(bundle, null, 2) + '\n');

  // 读回两份 WAV，按原帧与声道逐码相加，必须精确还原原录。
  const cleanBack = readWave(await readFile(resolve(outDir, 'master-clean-pcm16.wav')));
  const deltaBack = readWave(await readFile(resolve(outDir, 'removed-delta-int32.wav')));
  let lineageErrors = 0;
  for (let ch = 0; ch < 2; ch++) for (let f = 0; f < result.frames; f++) {
    if (cleanBack.tracks[ch][f] + deltaBack.tracks[ch][f] !== result.source[ch][f]) lineageErrors++;
  }
  return {
    outDir,
    lineageErrors,
    cleanBits: cleanBack.bitsPerSample,
    deltaBits: deltaBack.bitsPerSample,
    reopenedFrom,
  };
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help) {
    console.log('用法: node tools/order.js [--order wo.json --wav in.wav] [--session bundle.json] [--out dir]');
    return;
  }
  const outDir = resolve(flags.out ?? resolve(repoRoot, 'out'));

  let order;
  let wave;
  let reopenedFrom = null;

  if (flags.session) {
    const bundle = JSON.parse(await readFile(resolve(flags.session), 'utf8'));
    if (bundle.kind !== 'groove-order-session') throw new Error('不是工单重开会话包');
    order = bundle.order;
    wave = bundleToWave(bundle);
    const result = processOrder(order, wave);
    const expected = bundle.report?.selection?.winnerIds ?? null;
    if (expected && JSON.stringify(expected) !== JSON.stringify(result.decision.winnerIds))
      throw new Error(`重开复现失败：原签发 ${expected.join(',')}，复算 ${result.decision.winnerIds.join(',')}`);
    reopenedFrom = flags.session;
    const readback = await writeArtifacts(outDir, result, { sourceWave: wave, reopenedFrom });
    console.log(JSON.stringify({ mode: 'reopen', session: flags.session, outDir, ...summary(result, readback) }, null, 2));
    return;
  }

  if (flags.order && flags.wav) {
    order = JSON.parse(await readFile(resolve(flags.order), 'utf8'));
    const wavBuffer = await readFile(resolve(flags.wav));
    wave = readWave(wavBuffer);
    if (wave.bitsPerSample !== 16) throw new Error('原录须为 16 位 PCM WAV（差分导出才使用 32 位整数）');
  } else if (flags.order || flags.wav) {
    throw new Error('--order 与 --wav 必须同时提供；或使用 --session；或不带参数运行样例');
  } else {
    const sample = orderSample();
    order = sample.order;
    wave = { rate: sample.rate, tracks: sample.tracks };
  }

  const result = processOrder(order, wave);
  const readback = await writeArtifacts(outDir, result, { sourceWave: wave });
  if (!result.verification.ok) throw new Error(`成品复核未通过：${JSON.stringify(result.verification.violations)}`);
  if (readback.lineageErrors !== 0) throw new Error(`两份 WAV 读回相加有 ${readback.lineageErrors} 帧不能还原原录`);
  console.log(JSON.stringify({ mode: flags.order ? 'order' : 'sample', outDir, ...summary(result, readback) }, null, 2));
}

function summary(result, readback) {
  const byCategory = {};
  for (const c of result.clips) byCategory[c.category] = (byCategory[c.category] ?? 0) + 1;
  return {
    orderId: result.order.id,
    frames: result.frames,
    issued: result.decision.winnerIds,
    categories: byCategory,
    priorityCounts: result.decision.tiers,
    masks: result.decision.totalMasks,
    evaluatedBeforeWinner: result.decision.evaluatedMasks,
    verificationOk: result.verification.ok,
    metrics: result.verification.metrics,
    readback,
    artifacts: [
      'workorder.json', 'order-source-pcm16.wav', 'master-clean-pcm16.wav',
      'removed-delta-int32.wav', 'decision.json', 'verify.json', 'order-session.json',
    ].map(name => resolve(readback?.outDir ?? '', name)),
  };
}

main().catch(error => { console.error(`工单交付失败：${error.message}`); process.exit(1); });
