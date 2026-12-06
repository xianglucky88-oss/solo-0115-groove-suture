export const MAX_FRAMES = 192000;
export function layout(rate, channels, frames) {
  if (!Number.isInteger(rate) || rate < 8000 || rate > 48000 || ![1, 2].includes(channels)
    || !Number.isInteger(frames) || frames < 32 || frames > MAX_FRAMES)
    throw new Error('支持 8 至 48 kHz、单或双声道、32 至 192000 帧的 PCM16');
  return { rate, channels, frames };
}
export const pcm16 = value => Math.min(32767, Math.max(-32768, Math.round(value)));
