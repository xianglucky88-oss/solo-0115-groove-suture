// 母带装配：按工单面序串联各面，并在面与面之间插入静音。
// 静音不属于任何一面；分面点与修改标记一律落在实际输出帧上。
import { pcm16 } from '../wave/pcm.js';

// 静音时长按目标采样率换算为整数帧；静音声道数与母带一致。
export function silenceFrames(gapSeconds, targetRate) {
  if (!(gapSeconds >= 0) || !Number.isFinite(gapSeconds)) throw new Error('面间静音时长无效');
  const frames = Math.round(gapSeconds * targetRate);
  if (!Number.isInteger(frames) || frames < 0) throw new Error('面间静音帧数无效');
  return frames;
}

// sides：已重采样到目标率的单面 { sideId, rate, frames, channels(Float64Array[]), map, edits }
// order：sideId 顺序；gapFrames：相邻面之间的静音帧。
export function assemble(sides, order, gapFrames, channelsCount) {
  if (!Array.isArray(order) || order.length === 0) throw new Error('母带至少需要一个面');
  const byId = new Map(sides.map(side => [side.sideId, side]));
  for (const id of order) if (!byId.has(id)) throw new Error(`面序引用了未知面 ${id}`);
  const channels = Array.from({ length: channelsCount }, () => []);
  const sideMarkers = []; // 每个面在输出中的半开帧区间
  const editMarkers = []; // 修改标记，落在实际输出帧
  let cursor = 0;
  const gapSpans = [];
  order.forEach((id, position) => {
    const side = byId.get(id);
    if (side.channels.length !== channelsCount) throw new Error(`面 ${id} 声道数与母带不一致`);
    if (position > 0 && gapFrames > 0) {
      const gapStart = cursor;
      for (let ch = 0; ch < channelsCount; ch++)
        for (let f = 0; f < gapFrames; f++) channels[ch].push(0);
      gapSpans.push({ start: gapStart, end: gapStart + gapFrames, side: null });
      cursor += gapFrames;
    }
    const start = cursor;
    for (let ch = 0; ch < channelsCount; ch++)
      for (let f = 0; f < side.frames; f++) channels[ch].push(side.channels[ch][f]);
    const end = cursor + side.frames;
    sideMarkers.push({ sideId: id, position, start, end });
    for (const edit of side.edits ?? [])
      editMarkers.push({ ...edit, sideId: id, outputStart: start + edit.targetStart, outputEnd: start + edit.targetEnd });
    cursor = end;
  });
  const frames = cursor;
  const tracks = channels.map(line => Int16Array.from(line, pcm16));
  return { frames, tracks, sideMarkers, gapSpans, editMarkers, order };
}

// 输出帧 → 面与源帧的双向查询；落在静音区间返回 side:null。
export function locateOutput(assembly, outputFrame) {
  for (const gap of assembly.gapSpans)
    if (outputFrame >= gap.start && outputFrame < gap.end) return { kind: 'silence', sideId: null, sourceFrame: null };
  for (const marker of assembly.sideMarkers)
    if (outputFrame >= marker.start && outputFrame < marker.end)
      return { kind: 'side', sideId: marker.sideId, sourceFrame: outputFrame - marker.start };
  return null;
}
