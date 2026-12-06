export const four = (view, offset) => String.fromCharCode(...[0, 1, 2, 3].map(i => view.getUint8(offset + i)));
export function chunks(buffer) {
  const view = new DataView(buffer);
  if (view.byteLength < 12 || four(view, 0) !== 'RIFF' || four(view, 8) !== 'WAVE') throw new Error('须为 RIFF WAV');
  const end = view.getUint32(4, true) + 8;
  if (end < 12 || end > view.byteLength) throw new Error('WAV 长度截断');
  const types = new Map();
  let at = 12;
  while (at + 8 <= end) {
    const type = four(view, at);
    const size = view.getUint32(at + 4, true);
    const first = at + 8;
    const next = first + size + (size % 2);
    if (next > end) throw new Error('WAV 块长度截断');
    if ((type === 'fmt ' || type === 'data') && types.has(type)) throw new Error('WAV 含重复音频块');
    types.set(type, { first, size });
    at = next;
  }
  if (at !== end || !types.has('fmt ') || !types.has('data')) throw new Error('WAV 块布局无效');
  return { view, format: types.get('fmt '), data: types.get('data') };
}
