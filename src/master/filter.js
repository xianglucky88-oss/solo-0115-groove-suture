// 带限工具：加窗 sinc 低通、单频试音（Goertzel）与带内能量。
// 全部为纯计算，不依赖浏览器或 Node API，可在两侧复用。
import { toDb } from './rate.js';

const sinc = x => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

// 归一化截止频率 fc（相对采样率的 cycles/sample，0 < fc <= 0.5）的 FIR 核。
export function lowPassKernel(fc, halfTaps = 24) {
  if (!(fc > 0 && fc <= 0.5)) throw new Error('低通截止频率超出奈奎斯特频带');
  const kernel = new Float64Array(halfTaps * 2 + 1);
  let gain = 0;
  for (let i = -halfTaps; i <= halfTaps; i++) {
    const window = 0.5 + 0.5 * Math.cos((Math.PI * i) / halfTaps); // Hann
    const value = 2 * fc * sinc(2 * fc * i) * window;
    kernel[i + halfTaps] = value;
    gain += value;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= gain; // 归一为单位直流增益
  return kernel;
}

// 以指定模拟频带（Hz）为上限做带限，返回浮点带内信号。
export function applyLowPass(track, sampleRate, bandHz, halfTaps = 24) {
  const fc = Math.min(0.5, bandHz / sampleRate);
  const kernel = lowPassKernel(fc, halfTaps);
  const mid = kernel.length >> 1;
  const out = new Float64Array(track.length);
  for (let i = 0; i < track.length; i++) {
    let sum = 0;
    for (let k = 0; k < kernel.length; k++) {
      const j = i + (k - mid);
      if (j >= 0 && j < track.length) sum += track[j] * kernel[k];
    }
    out[i] = sum;
  }
  return out;
}

// Goertzel：单一试音频率的幅度，避免完整 FFT。
export function goertzel(track, frequency, sampleRate) {
  if (!(frequency > 0 && frequency < sampleRate / 2)) throw new Error('试音频率超出可测频带');
  const w = (2 * Math.PI * frequency) / sampleRate;
  const coeff = 2 * Math.cos(w);
  let prev = 0, current = 0;
  for (let i = 0; i < track.length; i++) {
    const next = track[i] + coeff * current - prev;
    prev = current;
    current = next;
  }
  return Math.sqrt(current * current + prev * prev - coeff * current * prev) / track.length;
}

// 带内 RMS，用于把瞬态差额换算成相对电平（dB）。
export function bandRms(track) {
  let energy = 0;
  for (const value of track) energy += value * value;
  return Math.sqrt(energy / Math.max(1, track.length));
}

// 相邻帧曲率峰值：带内新增瞬态以相对参考带内 RMS 的分贝值表示。
export function transientPeakDb(referenceBand, masterBand) {
  if (referenceBand.length !== masterBand.length) throw new Error('瞬态比对须逐帧对齐');
  let peak = 0;
  for (let i = 1; i + 1 < referenceBand.length; i++) {
    const refCurve = Math.abs(referenceBand[i] - (referenceBand[i - 1] + referenceBand[i + 1]) / 2);
    const newCurve = Math.abs(masterBand[i] - (masterBand[i - 1] + masterBand[i + 1]) / 2) - refCurve;
    if (newCurve > peak) peak = newCurve;
  }
  const floor = Math.max(1, bandRms(referenceBand));
  return { db: toDb(peak / floor), linear: peak / floor };
}
