import { chunks } from './riff.js';
import { layout } from './pcm.js';
export function readWave(buffer) {
  const { view, format, data } = chunks(buffer);
  const { first, size } = format;
  const u16 = at => view.getUint16(first + at, true);
  if (size < 16 || u16(0) !== 1 || u16(14) !== 16) throw new Error('只支持 PCM16 WAV');
  const channels = u16(2);
  const rate = view.getUint32(first + 4, true);
  const align = channels * 2;
  const frames = data.size / align;
  layout(rate, channels, frames);
  if (u16(12) !== align || view.getUint32(first + 8, true) !== rate * align) throw new Error('WAV 帧对齐无效');
  const tracks = Array.from({ length: channels }, () => new Int16Array(frames));
  for (let i = 0; i < frames; i++) for (let ch = 0; ch < channels; ch++)
    tracks[ch][i] = view.getInt16(data.first + (i * channels + ch) * 2, true);
  return { tracks, rate };
}
