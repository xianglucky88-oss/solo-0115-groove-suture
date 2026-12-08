import { chunks } from './riff.js';
import { layout } from './pcm.js';

// 读回整数 PCM WAV：支持母带用的 16 位与差分用的 32 位整数。
// 16 位返回 Int16Array，32 位返回 Int32Array；不做任何截断或缩放。
export function readWave(input) {
  // 浏览器传 ArrayBuffer，Node 读盘可能传 Buffer/Uint8Array（可能位于共享池）。
  const buffer = input instanceof ArrayBuffer
    ? input
    : input instanceof Uint8Array
      ? input.buffer.slice(input.byteOffset, input.byteOffset + input.byteLength)
      : input;
  const { view, format, data } = chunks(buffer);
  const { first, size } = format;
  const u16 = at => view.getUint16(first + at, true);
  const bitsPerSample = u16(14);
  if (size < 16 || u16(0) !== 1 || ![16, 32].includes(bitsPerSample))
    throw new Error('只支持 16/32 位整数 PCM WAV');
  const channels = u16(2);
  const rate = view.getUint32(first + 4, true);
  const bytesPerSample = bitsPerSample / 8;
  const align = channels * bytesPerSample;
  const frames = data.size / align;
  layout(rate, channels, frames);
  if (u16(12) !== align || view.getUint32(first + 8, true) !== rate * align)
    throw new Error('WAV 帧对齐无效');
  const TrackArray = bitsPerSample === 16 ? Int16Array : Int32Array;
  const tracks = Array.from({ length: channels }, () => new TrackArray(frames));
  for (let i = 0; i < frames; i++) for (let ch = 0; ch < channels; ch++) {
    const offset = data.first + (i * channels + ch) * bytesPerSample;
    tracks[ch][i] = bitsPerSample === 16 ? view.getInt16(offset, true) : view.getInt32(offset, true);
  }
  return { tracks, rate, channels, bitsPerSample };
}
