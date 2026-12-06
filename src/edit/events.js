import { isProtected, protectionIndex } from './protect.js';
export function decisions(windows, protectedRanges, frames, maxSpan) {
  const index = protectionIndex(protectedRanges);
  return windows.map(item => {
    const evidence = { ch: item.ch, start: item.start - 2, end: item.end + 2 };
    const status = isProtected(item, index) ? 'protected' : item.end - item.start > maxSpan ? 'long'
      : evidence.start < 0 || evidence.end > frames ? 'edge' : 'ready';
    return { ...item, status };
  });
}
