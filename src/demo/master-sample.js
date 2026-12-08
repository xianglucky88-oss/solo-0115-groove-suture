// 母带交付演示：两面不同采样率的单面审核包，含一个高于输出频带的试音。
import { processGroove } from '../session/workflow.js';
import { reviewPacket } from '../master/lineage.js';

// 目标率 8 kHz：奈奎斯特 4 kHz。6 kHz 试音高于输出频带，须被抗混叠压制。
export const REFERENCE_HZ = 300;

function tone(rate, frames, channel, seed) {
  return Int16Array.from({ length: frames }, (_, i) => Math.round(
    3200 * Math.sin(i * 0.061 + seed) + 900 * Math.cos(i * 0.097 + channel * 0.4)
    + 2600 * Math.sin(2 * Math.PI * REFERENCE_HZ * (i / rate) + channel))); // 目标带内参考试音
}

// 在指定声道注入一个仅存在于源采样率、高于目标奈奎斯特的试音。
function injectProbe(tracks, rate, at, probeHz) {
  for (let i = 0; i < 64; i++) {
    const fade = Math.sin((Math.PI * i) / 64);
    tracks[0][at + i] = Math.round(tracks[0][at + i] + 24000 * fade * Math.sin(2 * Math.PI * probeHz * (i / rate)));
  }
}

function makeSide(sideId, rate, frames, mark, rewritable, probeHz) {
  const tracks = [0, 1].map(ch => tone(rate, frames, ch, sideId.length));
  tracks[0][mark] = 27700; // 可修短脉冲
  if (probeHz) injectProbe(tracks, rate, Math.floor(frames * 0.6), probeHz);
  const groove = processGroove({ rate, tracks });
  return reviewPacket(sideId, groove, rewritable);
}

// 目标率 8 kHz：奈奎斯特 4 kHz。6 kHz 试音高于输出频带，须被抗混叠压制。
export function masterSample() {
  const targetRate = 8000;
  const sideA = makeSide('A', 16000, 16000, 2301, true, 6000);
  const sideB = makeSide('B', 24000, 12000, 4120, false, 12000);
  const packets = [sideA, sideB];
  const workOrder = {
    rate: targetRate,
    order: ['A', 'B'],
    gapSeconds: 0.5,
    gainErrorDb: 0.5,
    transientDb: -12, // 正常交付可达到的新增带内瞬态上限
    referenceHz: { A: REFERENCE_HZ, B: REFERENCE_HZ },
    // 面 B 保护区避开其修补点（4120），核验目标频带变换后保护原声仍与未修原声一致。
    protectedBySide: { B: [{ ch: 0, start: 100, end: 140 }] },
  };
  return { targetRate, packets, workOrder };
}

// 6 kHz 在 16 kHz 源、8 kHz 输出下折返到 2 kHz；12 kHz/24 kHz 源在 8 kHz 下折返到 4 kHz 边界外，取 3 kHz。
export const PROBE_ALIAS = { A: { probeHz: 6000, aliasHz: 2000 }, B: { probeHz: 12000, aliasHz: 3000 } };
