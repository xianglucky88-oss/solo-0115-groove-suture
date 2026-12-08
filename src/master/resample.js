// 任意整数比重采样：先按比例上采样、再以输出奈奎斯特为上限抗混叠，
// 每个输出帧都记录其在源面中的采样位置与支撑区间，保证母带编辑可溯源。
import { ratio } from './rate.js';
import { lowPassKernel } from './filter.js';

const HALF_TAPS = 16;

export function resample(track, sourceRate, targetRate, halfTaps = HALF_TAPS) {
  if (sourceRate === targetRate) {
    const samples = Float64Array.from(track, v => v);
    const map = Array.from({ length: track.length }, (_, i) => ({ at: i, lo: i, hi: i, phase: 0 }));
    return { samples, rate: targetRate, map, sourceRate };
  }
  const { up, down } = ratio(sourceRate, targetRate);
  // 截止取两侧奈奎斯特的较小者：降采样时挡住会折返的高频。
  const fc = Math.min(0.5, 0.5 * Math.min(1, up / down));
  const kernel = lowPassKernel(fc, halfTaps);
  const mid = kernel.length >> 1;
  const outFrames = Math.floor((track.length * up) / down);
  const samples = new Float64Array(outFrames);
  const map = new Array(outFrames);
  for (let n = 0; n < outFrames; n++) {
    // 输出帧 n 对应上采样域位置 n*down，回源域为 n*down/up。
    const center = (n * down) / up;
    const base = Math.floor(center);
    const frac = center - base;
    let sum = 0;
    let lo = Infinity, hi = -Infinity;
    for (let k = 0; k < kernel.length; k++) {
      // 上采样域偏移 (k-mid)*down，回源域再除以 up。
      const sourceIndex = base + Math.round(((k - mid) * down) / up + frac);
      if (sourceIndex >= 0 && sourceIndex < track.length) {
        sum += track[sourceIndex] * kernel[k];
        lo = Math.min(lo, sourceIndex);
        hi = Math.max(hi, sourceIndex);
      }
    }
    samples[n] = sum;
    map[n] = { at: center, lo: lo === Infinity ? base : lo, hi: hi === -Infinity ? base : hi, phase: frac };
  }
  return { samples, rate: targetRate, map, sourceRate, up, down };
}

// 对每一声道应用同一重采样，并保证各声道帧映射完全一致。
export function resampleTracks(tracks, sourceRate, targetRate, halfTaps) {
  const channels = tracks.map(track => resample(track, sourceRate, targetRate, halfTaps));
  const frames = channels[0].samples.length;
  if (channels.some(c => c.samples.length !== frames)) throw new Error('声道重采样帧数不一致');
  return {
    rate: targetRate,
    frames,
    channels: channels.map(c => c.samples),
    map: channels[0].map,
    sourceRate,
  };
}
