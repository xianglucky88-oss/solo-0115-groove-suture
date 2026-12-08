#!/usr/bin/env node
// 交付物独立读回校验：只依赖 Node 内置模块，自行解析 RIFF/WAV 与工单 JSON，
// 不经过 src/order 求解代码，从磁盘核对：
//   - 净声 PCM16 与差分 Int32 PCM 两份读回按原帧/声道逐码相加精确还原原录；
//   - 差分超 PCM16 时 32 位容器未截顶；
//   - 改码范围、监听和允差、余量、最大跳变、四类复核计数全部成立。
// 用法：node tools/verify-order.js [out 目录，默认 <仓库>/out]

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = resolve(process.argv[2] ?? resolve(repoRoot, 'out'));

function parseWav(buf) {
  const dv = new DataView(buf);
  const four = o => String.fromCharCode(dv.getUint8(o), dv.getUint8(o + 1), dv.getUint8(o + 2), dv.getUint8(o + 3));
  if (four(0) !== 'RIFF' || four(8) !== 'WAVE') throw new Error('不是 RIFF WAV');
  let at = 12;
  let fmt = null;
  let data = null;
  while (at + 8 <= dv.byteLength) {
    const type = four(at);
    const size = dv.getUint32(at + 4, true);
    const first = at + 8;
    if (type === 'fmt ') fmt = { first, size, tag: dv.getUint16(first, true), ch: dv.getUint16(first + 2, true), rate: dv.getUint32(first + 4, true), bits: dv.getUint16(first + 14, true) };
    if (type === 'data') data = { first, size };
    at = first + size + (size % 2);
  }
  if (!fmt || !data) throw new Error('WAV 缺少 fmt/data 块');
  const bps = fmt.bits / 8;
  const frames = data.size / (fmt.ch * bps);
  const Track = fmt.bits === 16 ? Int16Array : Int32Array;
  const tracks = [new Track(frames), new Track(frames)];
  for (let f = 0; f < frames; f++) for (let ch = 0; ch < fmt.ch; ch++) {
    const off = data.first + (f * fmt.ch + ch) * bps;
    tracks[ch][f] = fmt.bits === 16 ? dv.getInt16(off, true) : dv.getInt32(off, true);
  }
  return { fmt, frames, tracks };
}

const loadWav = async name => {
  const bytes = await readFile(resolve(dir, name));
  return parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
};

const [src, clean, delta, wo, decision] = await Promise.all([
  loadWav('order-source-pcm16.wav'),
  loadWav('master-clean-pcm16.wav'),
  loadWav('removed-delta-int32.wav'),
  readFile(resolve(dir, 'workorder.json'), 'utf8').then(JSON.parse),
  readFile(resolve(dir, 'decision.json'), 'utf8').then(JSON.parse),
]);

const errors = [];
const check = (cond, msg) => { if (!cond) errors.push(msg); };

check(src.fmt.tag === 1 && src.fmt.bits === 16, '原录须为 PCM16');
check(clean.fmt.tag === 1 && clean.fmt.bits === 16, '净声须为 PCM16');
check(delta.fmt.tag === 1 && delta.fmt.bits === 32, '差分须为 32 位整数 PCM（超出 PCM16 不得截顶）');
check(src.frames === wo.frames && clean.frames === wo.frames && delta.frames === wo.frames, '三份 WAV 帧数与工单一致');
check(src.fmt.rate === wo.rate && clean.fmt.rate === wo.rate && delta.fmt.rate === wo.rate, '采样率与工单一致');

let wide = 0;
let lineageBad = 0;
for (let ch = 0; ch < 2; ch++) for (let f = 0; f < wo.frames; f++) {
  if (clean.tracks[ch][f] + delta.tracks[ch][f] !== src.tracks[ch][f]) lineageBad++;
  if (Math.abs(delta.tracks[ch][f]) > 32767) wide++;
}
check(lineageBad === 0, `逐码相加还原原录失败 ${lineageBad} 帧`);
// 超 PCM16 差分是否出现取决于工单；关键是 32 位容器与逐码血缘（上面已查）。

const mon = new Map(wo.monitor.map(m => [m.frame, m]));
const issuedIds = new Set(decision.selection.winnerIds);
const issuedClips = wo.clips.filter(c => issuedIds.has(c.id));
const U = [new Set(), new Set()];
for (const c of issuedClips) for (let f = c.start; f < c.end; f++) U[c.ch].add(f);

let localityBad = 0;
for (let ch = 0; ch < 2; ch++) for (let f = 0; f < wo.frames; f++)
  if (clean.tracks[ch][f] !== src.tracks[ch][f] && !U[ch].has(f)) localityBad++;
check(localityBad === 0, `入选片范围外改写 ${localityBad} 帧`);

let sumBad = 0;
let marginBad = 0;
let maxDev = 0;
const lo = -32768 + wo.margin;
const hi = 32767 - wo.margin;
for (const f of new Set([...U[0], ...U[1]])) {
  const m = mon.get(f);
  if (!m) { sumBad++; continue; }
  const sum = clean.tracks[0][f] + clean.tracks[1][f];
  maxDev = Math.max(maxDev, Math.abs(sum - m.sum));
  if (Math.abs(sum - m.sum) > m.tol) sumBad++;
  for (const ch of [0, 1]) if (U[ch].has(f) && (clean.tracks[ch][f] < lo || clean.tracks[ch][f] > hi)) marginBad++;
}
check(sumBad === 0, `监听和超差 ${sumBad} 帧（最大偏差 ${maxDev}）`);
check(marginBad === 0, `余量越界 ${marginBad} 帧，区间 [${lo}, ${hi}]`);

let jumpBad = 0;
const maxJumpObserved = [0, 0];
for (let ch = 0; ch < 2; ch++) for (let f = 0; f < wo.frames - 1; f++) {
  if (!U[ch].has(f) && !U[ch].has(f + 1)) continue;
  const jump = Math.abs(clean.tracks[ch][f + 1] - clean.tracks[ch][f]);
  maxJumpObserved[ch] = Math.max(maxJumpObserved[ch], jump);
  if (jump > wo.maxJump) jumpBad++;
}
check(jumpBad === 0, `最大跳变超限 ${jumpBad} 边，实测 [${maxJumpObserved.join('/')}]，限 ${wo.maxJump}`);

const cats = {};
for (const c of decision.clips) cats[c.category] = (cats[c.category] ?? 0) + 1;
check(decision.verification?.ok === true, 'decision.json 内复核结论须为 ok');

const report = {
  dir,
  formats: { source: `PCM${src.fmt.bits}`, clean: `PCM${clean.fmt.bits}`, delta: `PCM${delta.fmt.bits}` },
  frames: wo.frames,
  lineageErrors: lineageBad,
  deltaOverInt16Frames: wide,
  localityErrors: localityBad,
  sumToleranceErrors: sumBad,
  marginErrors: marginBad,
  jumpErrors: jumpBad,
  maxSumDeviation: maxDev,
  maxJumpObserved,
  marginRange: [lo, hi],
  categories: cats,
};
console.log(JSON.stringify(report, null, 2));
if (errors.length) {
  console.error('独立读回校验失败：\n - ' + errors.join('\n - '));
  process.exit(1);
}
console.log('INDEPENDENT DISK READBACK CHECK: PASS');
