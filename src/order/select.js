// 签发选择：至多 16 片 → 2^16 个整片集合，按工单规则排序后取第一个可同时交付者。
//
// 排序键（从优到劣）：
//   1) 优先级从高到低，逐档比较该档签发片数，多者优；
//   2) 各档片数全部相同时，按工单次序逐片比较是否签发，最先分歧处优先签发。
//
// 约束图按“片间交互”分解为互不共享变量的组：跨声道帧重叠（监听和耦合）
// 或同声道相邻（接缝边相连）才同组。每个组的子集求解结果按组内掩码缓存，
// 任意整片集合的可行性 = 其各非空组可行性之与；空集恒可行（成品=原录）。

import { solveClips } from './solver.js';

export function tierLevels(candidates) {
  return [...new Set(candidates.map(c => c.priority))].sort((a, b) => b - a);
}

export function tierCounts(candidates, tiers, mask) {
  const counts = new Map(tiers.map(t => [t, 0]));
  candidates.forEach((clip, pos) => {
    if ((mask >> pos) & 1) counts.set(clip.priority, (counts.get(clip.priority) ?? 0) + 1);
  });
  return counts;
}

// Array.sort 比较器：返回负数表示 a 应排在前面（更优）。
export function compareMasks(order, candidates, tiers, posByClipIndex, maskA, maskB) {
  const ca = tierCounts(candidates, tiers, maskA);
  const cb = tierCounts(candidates, tiers, maskB);
  for (const tier of tiers) {
    // A 档内片数更多（ca>cb）时返回负数让 A 在前。
    const delta = cb.get(tier) - ca.get(tier);
    if (delta !== 0) return delta;
  }
  for (let clipIndex = 0; clipIndex < order.clips.length; clipIndex++) {
    const pos = posByClipIndex.get(clipIndex);
    const ai = pos === undefined ? 0 : (maskA >> pos) & 1;
    const bi = pos === undefined ? 0 : (maskB >> pos) & 1;
    if (ai !== bi) return bi - ai; // 工单更早的片被签发（1）优先
  }
  return 0;
}

// 片交互图的并查集分组。
export function buildGroups(candidates) {
  const parent = candidates.map((_, i) => i);
  const find = x => { while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; } return x; };
  const union = (a, b) => { parent[find(a)] = find(b); };
  for (let i = 0; i < candidates.length; i++) for (let j = i + 1; j < candidates.length; j++) {
    const a = candidates[i], b = candidates[j];
    if (a.ch !== b.ch) {
      // 跨声道帧范围重叠 → 重叠帧的左右和约束把两片耦合。
      if (a.start < b.end && b.start < a.end) union(i, j);
    } else if (a.end === b.start || b.end === a.start) {
      // 同声道相邻 → 共享接缝相邻边（重叠已被工单校验禁止）。
      union(i, j);
    }
  }
  const roots = new Map();
  candidates.forEach((_, i) => {
    const root = find(i);
    if (!roots.has(root)) roots.set(root, []);
    roots.get(root).push(i);
  });
  return [...roots.values()].map(positions => ({ positions, clips: positions.map(p => candidates[p]) }));
}

function maskClipIndices(candidates, mask) {
  return candidates.filter((_, pos) => (mask >> pos) & 1).map(c => c.index);
}

export function selectBest(order, review, tracks) {
  const candidates = review.filter(r => r.category === 'eligible').map(r => order.clips[r.index]);
  const n = candidates.length;
  const totalMasks = 1 << n;
  const tiers = tierLevels(candidates);
  const posByClipIndex = new Map(candidates.map((c, pos) => [c.index, pos]));
  const groups = buildGroups(candidates);

  const masks = Array.from({ length: totalMasks }, (_, mask) => mask);
  masks.sort((a, b) => compareMasks(order, candidates, tiers, posByClipIndex, a, b));

  const groupCache = new Map();
  const solveGroup = (gi, localMask) => {
    const key = `${gi}:${localMask}`;
    const cached = groupCache.get(key);
    if (cached) return cached;
    const group = groups[gi];
    const selected = group.positions
      .map((globalPos, localPos) => ({ globalPos, localPos, clip: candidates[globalPos] }))
      .filter(({ localPos }) => (localMask >> localPos) & 1)
      .map(({ clip }) => clip);
    const result = selected.length
      ? solveClips(order, tracks, selected)
      : { feasible: true, assignment: new Map(), searchNodes: 0, constraintCount: 0, variableCount: 0, elapsedMs: 0 };
    groupCache.set(key, result);
    return result;
  };

  const maskCache = new Map();
  const evaluate = mask => {
    const cached = maskCache.get(mask);
    if (cached) return cached;
    const assignment = new Map();
    const aggregate = { feasible: true, assignment, searchNodes: 0, constraintCount: 0, variableCount: 0, elapsedMs: 0 };
    let feasible = true;
    let reason = null;
    for (let gi = 0; gi < groups.length; gi++) {
      const group = groups[gi];
      let localMask = 0;
      group.positions.forEach((globalPos, localPos) => { if ((mask >> globalPos) & 1) localMask |= 1 << localPos; });
      if (!localMask) continue;
      const result = solveGroup(gi, localMask);
      aggregate.searchNodes += result.searchNodes ?? 0;
      aggregate.constraintCount += result.constraintCount ?? 0;
      aggregate.variableCount += result.variableCount ?? 0;
      aggregate.elapsedMs += result.elapsedMs ?? 0;
      if (!result.feasible) { feasible = false; reason = result.reason; break; }
      for (const [key, value] of result.assignment) assignment.set(key, value);
    }
    const entry = { mask, feasible, reason, result: aggregate };
    maskCache.set(mask, entry);
    return entry;
  };

  const ranking = [];
  let winnerMask = null;
  let winnerEntry = null;
  for (const mask of masks) {
    const entry = evaluate(mask);
    ranking.push({ mask, clipIndices: maskClipIndices(candidates, mask), feasible: entry.feasible, reason: entry.reason });
    if (entry.feasible) { winnerMask = mask; winnerEntry = entry; break; }
  }
  if (winnerMask === null) throw new Error('选择器内部错误：空集应当可行');

  const winnerIndices = maskClipIndices(candidates, winnerMask);
  const winnerCounts = tierCounts(candidates, tiers, winnerMask);

  // 对每个有证未入选的片给出可复核的落选原因。
  const exclusions = [];
  for (const reviewClip of review) {
    if (reviewClip.category !== 'eligible' || winnerIndices.includes(reviewClip.index)) continue;
    const pos = posByClipIndex.get(reviewClip.index);
    const addedMask = winnerMask | (1 << pos);
    const added = evaluate(addedMask);

    let tieAlternative = null;
    let bestWith = null;
    // 1) 与胜者同档数向量、但包含该片的最优可行集（工单次序平局裁决的对手）。
    const sameCountMasks = masks.filter(m => {
      const cm = tierCounts(candidates, tiers, m);
      return tiers.every(t => cm.get(t) === winnerCounts.get(t));
    });
    for (const m of sameCountMasks) {
      if (!((m >> pos) & 1)) continue;
      const e = evaluate(m);
      if (e.feasible) {
        tieAlternative = { mask: m, clipIndices: maskClipIndices(candidates, m), firstDivergence: firstDivergence(order, posByClipIndex, winnerMask, m) };
        break; // masks 已按规则排序，第一个即最优平局对手
      }
    }
    // 2) 任意包含该片的最优可行集（区分“该片整体不可行”与“需牺牲高档片”）。
    for (const m of masks) {
      if (!((m >> pos) & 1)) continue;
      const e = evaluate(m);
      if (e.feasible) { bestWith = { mask: m, clipIndices: maskClipIndices(candidates, m) }; break; }
    }

    const reason = !bestWith ? 'infeasible-clip' : tieAlternative ? 'work-order-tiebreak' : 'priority-tradeoff';
    exclusions.push({
      clipIndex: reviewClip.index,
      id: reviewClip.id,
      ch: reviewClip.ch,
      priority: reviewClip.priority,
      reason,
      addedToWinnerFeasible: added.feasible,
      conflictReason: added.reason,
      tieAlternative,
      bestWith,
    });
  }

  return {
    candidates: candidates.map(c => ({ index: c.index, id: c.id, ch: c.ch, start: c.start, end: c.end, priority: c.priority })),
    groups: groups.map(g => g.clips.map(c => c.id)),
    tiers: tiers.map(t => ({ priority: t, issued: winnerCounts.get(t) })),
    totalMasks,
    evaluatedMasks: ranking.length,
    sortedOrder: masks,
    ranking,
    winnerMask,
    winnerIndices,
    winnerCandidates: candidates.filter((_, pos) => (winnerMask >> pos) & 1),
    solution: winnerEntry.result,
    exclusions,
  };
}

function firstDivergence(order, posByClipIndex, maskA, maskB) {
  for (let i = 0; i < order.clips.length; i++) {
    const pos = posByClipIndex.get(i);
    const ai = pos === undefined ? 0 : (maskA >> pos) & 1;
    const bi = pos === undefined ? 0 : (maskB >> pos) & 1;
    if (ai !== bi) return { clipIndex: i, id: order.clips[i].id, winnerIncludes: ai === 1, alternativeIncludes: bi === 1 };
  }
  return null;
}
