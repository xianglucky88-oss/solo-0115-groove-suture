import { layout, pcm16 } from './pcm.js';
export function writeWave(rate, tracks) {
  const { channels, frames } = layout(rate, tracks.length, tracks[0]?.length);
  if (tracks.some(t => t.length !== frames)) throw new Error('导出轨的长度不一致');
  const bytes = frames * channels * 2;
  const buffer = new ArrayBuffer(44 + bytes);
  const d = new DataView(buffer);
  const tag = (i, text) => [...text].forEach((x, n) => d.setUint8(i + n, x.charCodeAt(0)));
  const half = (i, n) => d.setUint16(i, n, true);
  const whole = (i, n) => d.setUint32(i, n, true);
  tag(0, 'RIFF'); whole(4, 36 + bytes); tag(8, 'WAVE'); tag(12, 'fmt ');
  whole(16, 16); half(20, 1); half(22, channels); whole(24, rate); whole(28, rate * channels * 2);
  half(32, channels * 2); half(34, 16); tag(36, 'data'); whole(40, bytes);
  for (let i = 0; i < frames; i++) for (let ch = 0; ch < channels; ch++)
    d.setInt16(44 + (i * channels + ch) * 2, pcm16(tracks[ch][i]), true);
  return buffer;
}
