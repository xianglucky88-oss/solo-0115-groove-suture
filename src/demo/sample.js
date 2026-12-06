export const MARK = 2301;
export function recordSample() {
  const rate = 16000;
  const tracks = [0, 1].map(ch => Int16Array.from({ length: rate }, (_, i) => Math.round(
    4300 * Math.sin(i * 0.072 + ch * 0.2) + 1400 * Math.cos(i * 0.119))));
  tracks[0][MARK] = 27700;
  tracks[1][7433] = -27000;
  return { rate, tracks };
}
