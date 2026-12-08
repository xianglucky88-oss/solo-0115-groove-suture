// 交付前独立复核：不依赖求解器自述，直接对成品码逐帧核对工单全部硬规则，
// 并核对“净声 + 移除差分 = 原录”的逐码血缘。

import { headroomBounds, monitorAt } from './workorder.js';

export function verifyOrder({ order, source, cleaned, delta, decision = null }) {
  const violations = [];
  const fail = (code, message) => violations.push({ code, message });
  const frames = order.frames;
  const issued = decision?.winnerCandidates ?? [];
  const issuedByChannel = [new Set(), new Set()];
  for (const c of issued) for (let f = c.start; f < c.end; f++) issuedByChannel[c.ch].add(f);
  const issuedFrames = new Set([...issuedByChannel[0], ...issuedByChannel[1]]);

  if (source.length !== 2 || cleaned.length !== 2 || delta.length !== 2) fail('shape', '必须是双声道成品与差分');
  for (let ch = 0; ch < 2; ch++) {
    if (source[ch]?.length !== frames || cleaned[ch]?.length !== frames || delta[ch]?.length !== frames)
      fail('length', `${ch} 声道长度与工单帧数不符`);
  }

  let deltaPeak = 0;
  let deltaOverInt16 = 0;
  let lineageMismatches = 0;
  for (let ch = 0; ch < 2; ch++) {
    for (let f = 0; f < frames; f++) {
      const s = source[ch][f];
      const c = cleaned[ch][f];
      const d = delta[ch][f];
      if (typeof d !== 'number' || d !== s - c || c + d !== s) { lineageMismatches++; continue; }
      deltaPeak = Math.max(deltaPeak, Math.abs(d));
      if (Math.abs(d) > 32767) deltaOverInt16++;
      // 改码仅限入选片的原声道和范围。
      if (c !== s && !issuedByChannel[ch].has(f))
        fail('locality', `${ch} 声道第 ${f} 帧在入选片范围外被改写`);
    }
  }
  if (lineageMismatches) fail('lineage', `净声与差分相加有 ${lineageMismatches} 帧不能精确还原原录`);

  const { lo: headLo, hi: headHi } = headroomBounds(order);
  let maxSumDeviation = 0;
  for (const f of issuedFrames) {
    const mon = monitorAt(order, f);
    if (!mon) { fail('evidence', `入选片涉及的第 ${f} 帧无监听值`); continue; }
    const sum = cleaned[0][f] + cleaned[1][f];
    const dev = Math.abs(sum - mon.sum);
    maxSumDeviation = Math.max(maxSumDeviation, dev);
    if (dev > mon.tol) fail('sum', `第 ${f} 帧折单声道和 ${sum} 偏离监听值 ${mon.sum} 达 ${dev} > 允差 ${mon.tol}`);
    for (const ch of [0, 1]) {
      if (issuedByChannel[ch].has(f) && (cleaned[ch][f] < headLo || cleaned[ch][f] > headHi))
        fail('margin', `${ch} 声道第 ${f} 帧补码 ${cleaned[ch][f]} 越过工单余量区间 [${headLo}, ${headHi}]`);
    }
  }

  const maxJump = [0, 0];
  for (const ch of [0, 1]) {
    const u = issuedByChannel[ch];
    for (let f = 0; f < frames - 1; f++) {
      if (!u.has(f) && !u.has(f + 1)) continue;
      const jump = Math.abs(cleaned[ch][f + 1] - cleaned[ch][f]);
      maxJump[ch] = Math.max(maxJump[ch], jump);
      if (jump > order.maxJump)
        fail('jump', `${ch} 声道相邻帧 ${f}→${f + 1} 最终跳变 ${jump} > 最大跳变 ${order.maxJump}`);
    }
  }

  if (decision) {
    const issuedIds = issued.map(c => c.id).sort().join(',');
    const categoryIds = result => result.clips
      .filter(c => c.category === 'issued')
      .map(c => c.id).sort().join(',');
    // 由 pipeline 注入 clips 复核记录时再做类别一致性检查。
    if (Array.isArray(decision._clipCategories) && categoryIds({ clips: decision._clipCategories }) !== issuedIds)
      fail('selection', '签发类别与选择器胜者不一致');
  }

  return {
    ok: violations.length === 0,
    violations,
    metrics: {
      frames,
      issuedClipCount: issued.length,
      issuedFrameCount: issuedFrames.size,
      maxSumDeviation,
      maxJump,
      marginRange: [headLo, headHi],
      deltaPeak,
      deltaOverInt16Frames: deltaOverInt16,
      deltaWritableInt32: deltaPeak <= 2147483647,
    },
  };
}
