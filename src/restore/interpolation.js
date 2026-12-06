export function bridge(track, start, end) {
  const left = track[start - 1];
  const right = track[end];
  const length = end - start + 1;
  const slope = (right - left) / length;
  const constrain = value => Math.sign(value) === Math.sign(slope) ? Math.sign(slope) * Math.min(2 * Math.abs(slope), Math.abs(value)) : 0;
  const m0 = constrain(left - track[start - 2]);
  const m1 = constrain(track[end + 1] - right);
  return Array.from({ length: length - 1 }, (_, n) => {
    const t = (n + 1) / length;
    const t2 = t * t;
    const t3 = t2 * t;
    const value = (2 * t3 - 3 * t2 + 1) * left + (t3 - 2 * t2 + t) * length * m0
      + (-2 * t3 + 3 * t2) * right + (t3 - t2) * length * m1;
    return Math.max(Math.min(left, right), Math.min(Math.max(left, right), value));
  });
}
