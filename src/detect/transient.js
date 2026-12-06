import { localFloor } from './baseline.js';
export function transients(track, factor) {
  const curve = new Float64Array(track.length);
  for (let i = 1; i + 1 < track.length; i++)
    curve[i] = Math.abs(track[i] - (track[i - 1] + track[i + 1]) / 2);
  const spikes = [];
  for (let i = 2; i + 2 < track.length; i++) {
    if (curve[i] <= curve[i - 1] || curve[i] < curve[i + 1] || curve[i] < 110) continue;
    const floor = localFloor(curve, i);
    const score = curve[i] / floor;
    const flanks = Math.abs(track[i - 2] - track[i + 2]);
    if (score >= factor && flanks < curve[i] * 0.75) spikes.push({ at: i, score });
  }
  return spikes;
}
