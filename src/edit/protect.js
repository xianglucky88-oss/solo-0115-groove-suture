export function protectionIndex(protectedRanges) {
  const byChannel = new Map();
  for (const span of protectedRanges) {
    if (!byChannel.has(span.ch)) byChannel.set(span.ch, []);
    byChannel.get(span.ch).push(span);
  }
  for (const [ch, spans] of byChannel) {
    const merged = [];
    spans.sort((a, b) => a.start - b.start);
    for (const { start, end } of spans) {
      const previous = merged.at(-1);
      if (previous && start <= previous.end) previous.end = Math.max(end, previous.end);
      else merged.push({ start, end });
    }
    byChannel.set(ch, merged);
  }
  return byChannel;
}

export function isProtected(window, index) {
  const spans = index.get(window.ch);
  if (!spans) return false;
  let low = 0;
  let high = spans.length;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (spans[mid].end <= window.start) low = mid + 1;
    else high = mid;
  }
  return low < spans.length && spans[low].start < window.end;
}
