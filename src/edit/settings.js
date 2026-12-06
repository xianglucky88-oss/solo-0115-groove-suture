export function settings(raw = {}) {
  const { factor = 9, flank = 0, maxSpan = 10 } = raw;
  if (!Number.isFinite(factor) || factor < 3 || factor > 60 || !Number.isInteger(flank)
    || flank < 0 || flank > 5 || !Number.isInteger(maxSpan) || maxSpan < 1 || maxSpan > 64)
    throw new Error('检测倍率或修补跨度超出范围');
  return { factor, flank, maxSpan };
}
