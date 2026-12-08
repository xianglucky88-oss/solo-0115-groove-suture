// 工单复核：把每一片归入 签发 / 保护 / 缺监听证据 / 有证未入选。
// 分类优先级：保护 > 缺证 > 入选（未入选由选择器回填）。

import { clipEvidence, clipProtected, protectionIndex } from './workorder.js';

export function classifyClips(order) {
  const protectedIndex = protectionIndex(order);
  return order.clips.map(clip => {
    const hits = clipProtected(clip, protectedIndex);
    const evidence = clipEvidence(order, clip);
    const base = {
      index: clip.index,
      id: clip.id,
      ch: clip.ch,
      channelName: clip.ch === 0 ? '左' : '右',
      start: clip.start,
      end: clip.end,
      frames: clip.end - clip.start,
      priority: clip.priority,
      evidenceOk: evidence.ok,
      evidenceReason: evidence.reason,
      missingFrames: evidence.missing,
      protectedHits: hits.map(h => ({ start: h.start, end: h.end })),
    };
    if (hits.length) return { ...base, category: 'protected', selected: false, blockedBy: 'protection' };
    if (!evidence.ok) return { ...base, category: 'missing-evidence', selected: false, blockedBy: 'evidence' };
    return { ...base, category: 'eligible', selected: false, blockedBy: null };
  });
}

export const CATEGORY_LABELS = {
  issued: '签发',
  protected: '保护',
  'missing-evidence': '缺监听证据',
  'evidenced-not-selected': '有证未入选',
  eligible: '有证待裁',
};
