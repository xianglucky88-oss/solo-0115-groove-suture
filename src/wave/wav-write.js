import { layout, pcm16 } from '../wave/pcm.js';

// 写出整数 PCM WAV。bitsPerSample=16 时成品码经 pcm16 限定在 PCM16 范围
// （净声母带）；bitsPerSample=32 时按原始 Int32 码逐码写入，不截顶、不归一化、不移位
// （移除差分可能超出 PCM16，必须用 32 位整数容器保全）。
export function writeWave(rate, tracks, options = {}) {
  const bitsPerSample = options.bitsPerSample ?? 16;
  if (![16, 32].includes(bitsPerSample)) throw new Error('只支持 16 或 32 位整数 PCM WAV');
  const bytesPerSample = bitsPerSample / 8;
  const { channels, frames } = layout(rate, tracks.length, tracks[0]?.length);
  if (tracks.some(t => t.length !== frames)) throw new Error('导出轨的长度不一致');
  const bytes = frames * channels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + bytes);
  const d = new DataView(buffer);
  const tag = (i, text) => [...text].forEach((x, n) => d.setUint8(i + n, x.charCodeAt(0)));
  const half = (i, n) => d.setUint16(i, n, true);
  const whole = (i, n) => d.setUint32(i, n, true);
  tag(0, 'RIFF'); whole(4, 36 + bytes); tag(8, 'WAVE'); tag(12, 'fmt ');
  whole(16, 16); half(20, 1); half(22, channels); whole(24, rate);
  whole(28, rate * channels * bytesPerSample);
  half(32, channels * bytesPerSample); half(34, bitsPerSample);
  tag(36, 'data'); whole(40, bytes);
  for (let i = 0; i < frames; i++) for (let ch = 0; ch < channels; ch++) {
    const offset = 44 + (i * channels + ch) * bytesPerSample;
    if (bitsPerSample === 16) d.setInt16(offset, pcm16(tracks[ch][i]), true);
    else d.setInt32(offset, tracks[ch][i] | 0, true);
  }
  return buffer;
}
