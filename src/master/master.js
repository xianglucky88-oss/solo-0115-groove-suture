// 母带交付编排：单面独立审核包 → 目标率重采样 → 带限核验 → 面序/静音装配 → 冻结快照。
// 核验失败时仅在该面允许改写的范围内重做；仍不合格则保留上一份成品并说明。
import { ratePlan } from './rate.js';
import { resampleTracks } from './resample.js';
import { assemble, silenceFrames } from './assembly.js';
import { verifySide } from './verify.js';
import { freezeMaster, verdict } from './lineage.js';
import { pcm16 } from '../wave/pcm.js';

function toFloat(tracks) {
  return tracks.map(track => Float64Array.from(track, value => value));
}

// 单面重采样并核验。material：冻结的 reviewPacket；plan：ratePlan 结果。
function buildSide(material, plan, sideOptions) {
  const { protectedRanges = [], referenceHz } = sideOptions;
  // 保护区帧从源面率换算到目标率（半开区间，向上取整保证完整覆盖）。
  const targetProtection = protectedRanges.map(range => ({
    ch: range.ch ?? 0,
    start: Math.floor((range.start * plan.rate) / material.rate),
    end: Math.ceil((range.end * plan.rate) / material.rate),
  }));
  // 首选审核通过的补片结果。
  const preferred = toFloat(material.cleaned);
  const resampled = resampleTracks(preferred, material.rate, plan.rate);
  const reference = resampleTracks(toFloat(material.source), material.rate, plan.rate);
  const verify = verifySide({ reference: reference.channels, master: resampled.channels, plan, referenceHz, protectedRanges: targetProtection });

  let chosen = resampled;
  let report = { stage: 'cleaned', ok: verify.ok, verify };

  // 失败且该面允许改写：仅在补片覆盖范围内重做（这里退回未修原声再整体带限核验）。
  if (!verify.ok && material.rewritable) {
    const fallback = resampleTracks(toFloat(material.source), material.rate, plan.rate);
    const retry = verifySide({ reference: reference.channels, master: fallback.channels, plan, referenceHz, protectedRanges: targetProtection });
    if (retry.ok) {
      chosen = fallback;
      report = { stage: 'source-redo', ok: true, verify: retry, reason: '补片未通过成品频带，已在允许范围内重做' };
    } else {
      report = { ...report, retry, reason: '重做后仍不合格，保留原补片结果并标记' };
    }
  } else if (!verify.ok) {
    report = { ...report, reason: '该面不允许改写，保留原补片结果并说明' };
  }

  const edits = material.events
    .filter(event => event.status === 'ready')
    .map(event => ({ ch: event.ch, targetStart: Math.floor((event.start * plan.rate) / material.rate),
      targetEnd: Math.ceil((event.end * plan.rate) / material.rate), origin: event.origin ?? 'auto', stage: report.stage }));

  return {
    sideId: material.sideId,
    rate: plan.rate,
    frames: chosen.frames,
    channels: chosen.channels,
    map: chosen.map,
    edits,
    report,
  };
}

// packets：冻结审核包数组；workOrder：{ rate, order, gapSeconds, referenceHz, protectedBySide }
export function buildMaster(packets, workOrder = {}) {
  const plan = ratePlan(workOrder);
  const order = workOrder.order ?? packets.map(packet => packet.sideId);
  const packetById = new Map(packets.map(packet => [packet.sideId, packet]));
  const gapFrames = silenceFrames(workOrder.gapSeconds ?? 0.5, plan.rate);
  const channelsCount = packets[0]?.cleaned.length ?? 1;

  const sides = order.map(id => {
    const packet = packetById.get(id);
    if (!packet) throw new Error(`面序引用了未审核面 ${id}`);
    return buildSide(packet, plan, {
      protectedRanges: workOrder.protectedBySide?.[id] ?? [],
      referenceHz: workOrder.referenceHz?.[id] ?? workOrder.referenceHz ?? 300,
    });
  });

  const assembly = assemble(sides, order, gapFrames, channelsCount);
  const verification = {
    sides: Object.fromEntries(sides.map(side => [side.sideId, verdict(side.report.ok, side.report)])),
    ok: sides.every(side => side.report.ok),
  };
  const notes = sides.filter(side => !side.report.ok).map(side => `${side.sideId}: ${side.report.reason ?? '核验未通过'}`).join('；');
  const snapshot = freezeMaster(plan, assembly, verification, notes);

  return {
    plan,
    sides,
    assembly,
    tracks: assembly.tracks.map(track => Int16Array.from(track, pcm16)),
    frames: assembly.frames,
    rate: plan.rate,
    verification,
    snapshot,
  };
}
