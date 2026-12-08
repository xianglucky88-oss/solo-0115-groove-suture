// 把工单裁决结果转成可 JSON 序列化的复核报告与重开会话包。
// 裁决与成品由纯函数复算；报告只承载复核信息，不含随机量。

export function orderToJSON(order) {
  return {
    version: order.version,
    id: order.id,
    rate: order.rate,
    frames: order.frames,
    margin: order.margin,
    maxJump: order.maxJump,
    note: order.note,
    monitor: [...order.monitor.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([frame, value]) => ({ frame, sum: value.sum, tol: value.tol })),
    protections: order.protections.map(p => ({ ...p })),
    clips: order.clips.map(c => ({ ...c })),
  };
}

function clipReport(c) {
  return {
    index: c.index,
    id: c.id,
    ch: c.ch,
    channelName: c.channelName,
    start: c.start,
    end: c.end,
    frames: c.frames,
    priority: c.priority,
    category: c.category,
    selected: c.selected,
    blockedBy: c.blockedBy,
    evidenceOk: c.evidenceOk,
    evidenceReason: c.evidenceReason,
    missingFrames: c.missingFrames,
    protectedHits: c.protectedHits,
    exclusion: c.exclusion ? {
      reason: c.exclusion.reason,
      conflictReason: c.exclusion.conflictReason,
      addedToWinnerFeasible: c.exclusion.addedToWinnerFeasible,
      tieAlternative: c.exclusion.tieAlternative,
      bestWith: c.exclusion.bestWith ? {
        mask: c.exclusion.bestWith.mask,
        clipIndices: c.exclusion.bestWith.clipIndices,
      } : null,
    } : null,
  };
}

export function decisionReport(result) {
  return {
    kind: 'groove-order-decision',
    order: orderToJSON(result.order),
    rate: result.rate,
    frames: result.frames,
    selection: {
      orderId: result.decision.id,
      winnerMask: result.decision.winnerMask,
      winnerIndices: result.decision.winnerIndices,
      winnerIds: result.decision.winnerIds,
      tiers: result.decision.tiers,
      totalMasks: result.decision.totalMasks,
      evaluatedMasks: result.decision.evaluatedMasks,
      rankingPrefix: result.decision.ranking,
      exclusions: result.decision.exclusions.map(e => ({
        clipIndex: e.clipIndex, id: e.id, ch: e.ch, priority: e.priority,
        reason: e.reason, conflictReason: e.conflictReason,
        tieAlternative: e.tieAlternative,
      })),
      solver: {
        feasible: result.decision.solver.feasible,
        searchNodes: result.decision.solver.searchNodes,
        constraintCount: result.decision.solver.constraintCount,
        variableCount: result.decision.solver.variableCount,
      },
    },
    clips: result.clips.map(clipReport),
    verification: result.verification,
  };
}

// 重开会话包：包含工单、原录逐码与复核报告；重开时用同一生产入口复算。
export function sessionBundle(result, { savedAt = null } = {}) {
  return {
    kind: 'groove-order-session',
    version: 1,
    savedAt,
    rate: result.rate,
    frames: result.frames,
    order: orderToJSON(result.order),
    source: {
      channels: 2,
      tracks: result.source.map(track => Array.from(track)),
    },
    report: decisionReport(result),
  };
}

export function bundleToWave(bundle) {
  const tracks = bundle.source.tracks.map(values => Int16Array.from(values));
  if (tracks.length !== 2 || tracks.some(t => t.length !== bundle.frames))
    throw new Error('会话包原录轨道与帧数不一致');
  return { rate: bundle.rate, tracks };
}
