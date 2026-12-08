// 单面独立审核材料：封包后冻结，母带编辑只能读取、不得覆盖。
// 母带版本快照同样冻结，交付中断时上一份完整母带与独立材料仍可用。

// 由单面 processGroove 结果构造不可变审核包。
export function reviewPacket(sideId, groove, rewritable = false) {
  if (!sideId || typeof sideId !== 'string') throw new Error('缺少面标识');
  const packet = {
    sideId,
    rate: groove.rate,
    frames: groove.frames,
    source: groove.source.map(track => Int16Array.from(track)),       // 未修原声（证据）
    cleaned: groove.cleaned.map(track => Int16Array.from(track)),     // 审核通过的补片结果
    events: groove.events.map(event => ({ ...event })),
    stats: groove.stats.map(stat => ({ ...stat })),
    settings: { ...groove.settings },
    rewritable: Boolean(rewritable),
    revision: 1,
  };
  return Object.freeze(packet);
}

// 冻结任意可序列化的母带结果，生成带版本号的交付快照。
let masterSequence = 0;
export function freezeMaster(plan, assembly, verification, notes = '') {
  masterSequence += 1;
  const snapshot = {
    version: `master-${masterSequence}`,
    createdAt: new Date(0).toISOString(), // 固定纪元，保证可重复构建
    plan: structuredClone(plan),
    order: [...assembly.order],
    frames: assembly.frames,
    sideMarkers: structuredClone(assembly.sideMarkers),
    gapSpans: structuredClone(assembly.gapSpans),
    editMarkers: structuredClone(assembly.editMarkers),
    verification: structuredClone(verification),
    notes,
  };
  return Object.freeze(snapshot);
}

// 记录一次成品核验结论；失败项保留原值并附原因，供“留原并说明”。
export function verdict(ok, details) {
  return Object.freeze({ ok: Boolean(ok), ...structuredClone(details) });
}
