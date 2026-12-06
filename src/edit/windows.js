export function spans(raw, channels, frames) {
  if (!Array.isArray(raw) || raw.length > 256) throw new Error('最多载入 256 处人工标记');
  return raw.map(item => {
    const { ch, start, end } = item ?? {};
    if (![ch, start, end].every(Number.isInteger) || ch < 0 || ch >= channels || start < 0 || start >= end || end > frames)
      throw new Error('标记的声道或半开帧范围无效');
    return { ch, start, end };
  });
}
export const overlaps = (a, b) => a.ch === b.ch && a.start < b.end && b.start < a.end;
