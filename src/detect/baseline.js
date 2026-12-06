export function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
export function localFloor(curvature, at) {
  const outer = 8;
  const guard = 2;
  const support = [];
  for (let i = Math.max(at - outer, 1); i <= Math.min(at + outer, curvature.length - 2); i++)
    if (Math.abs(i - at) > guard) support.push(curvature[i]);
  return Math.max(12, median(support));
}
