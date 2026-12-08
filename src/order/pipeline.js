// 工单生产入口：规范化 → 四类复核 → 优先级裁决 → 补码成品 → 差分 → 独立复核。
// 纯函数、无随机、无时间依赖；同一工单与原录重跑必然得到同一签发与成品。

import { normalizeWorkOrder } from './workorder.js';
import { classifyClips } from './eligibility.js';
import { selectBest } from './select.js';
import { applyAssignment } from './solver.js';
import { verifyOrder } from './verify.js';

export function processOrder(rawOrder, wave) {
  if (!wave || !Array.isArray(wave.tracks)) throw new Error('processOrder 需要 { rate, tracks } 原录');
  const order = normalizeWorkOrder(rawOrder, wave);
  if (wave.rate !== order.rate) throw new Error('工单采样率与原录不一致');

  const review = classifyClips(order);
  const decision = selectBest(order, review, wave.tracks);

  const solution = decision.solution?.assignment ?? new Map();
  const cleaned = applyAssignment(order, wave.tracks, decision.winnerCandidates, solution);
  // 移除差分 = 原录 - 净声；Int32 容器保留超出 PCM16 的码差，绝不截顶。
  const delta = wave.tracks.map((raw, ch) =>
    Int32Array.from(raw, (value, frame) => value - cleaned[ch][frame]));

  const clips = review.map(item => {
    const issued = decision.winnerIndices.includes(item.index);
    if (item.category === 'eligible' && issued) return { ...item, category: 'issued', selected: true, exclusion: null };
    if (item.category === 'eligible') {
      return {
        ...item,
        category: 'evidenced-not-selected',
        selected: false,
        exclusion: decision.exclusions.find(e => e.clipIndex === item.index) ?? null,
      };
    }
    return { ...item, selected: false, exclusion: null };
  });

  const verification = verifyOrder({
    order,
    source: wave.tracks,
    cleaned,
    delta,
    decision: { ...decision, _clipCategories: clips },
  });

  return {
    rate: order.rate,
    frames: order.frames,
    order,
    source: wave.tracks,
    cleaned,
    delta,
    clips,
    decision: {
      id: order.id,
      winnerMask: decision.winnerMask,
      winnerIndices: decision.winnerIndices,
      winnerIds: decision.winnerCandidates.map(c => c.id),
      tiers: decision.tiers,
      totalMasks: decision.totalMasks,
      evaluatedMasks: decision.evaluatedMasks,
      ranking: decision.ranking,
      exclusions: decision.exclusions,
      solver: {
        feasible: decision.solution?.feasible ?? true,
        searchNodes: decision.solution?.searchNodes ?? 0,
        constraintCount: decision.solution?.constraintCount ?? 0,
        variableCount: decision.solution?.variableCount ?? 0,
        elapsedMs: decision.solution?.elapsedMs ?? 0,
      },
    },
    verification,
  };
}
