import { MARK, recordSample } from './sample.js';
import { processGroove } from '../session/workflow.js';
import { readWave } from '../wave/wav-read.js';
import { writeWave } from '../wave/wav-write.js';
import { preview } from '../listen/preview.js';
import { envelope } from '../listen/waveform.js';
import { buildMaster } from '../master/master.js';
import { masterSample, PROBE_ALIAS } from './master-sample.js';
import { aliasCheck } from '../master/verify.js';
import { freezeMaster, reviewPacket } from '../master/lineage.js';
import { locateOutput, silenceFrames as gapFrames } from '../master/assembly.js';
const run = config => processGroove(recordSample(), config);
const event = out => out.events.find(e => e.ch === 0 && e.start === MARK);
const slot = (start, end, ch = 0) => ({ start, end, ch });
export const cases = {
  wav(ok) { const x = recordSample(); ok.deepEqual(readWave(writeWave(x.rate, x.tracks)), x); return { rate: x.rate, channels: 2 }; },
  detect(ok) { const x = run(); ok.equal(event(x).status, 'ready'); ok.equal(x.events.length, 2); return { events: x.events.length }; },
  protect(ok) { const x = run({ protection: [slot(MARK, MARK + 1)] }); ok.equal(event(x).status, 'protected'); ok.equal(x.cleaned[0][MARK], 27700); return { status: event(x).status }; },
  manual(ok) { const x = run({ manual: [slot(100, 102)] }); ok.ok(x.events.some(e => e.origin === 'manual' && e.status === 'ready')); return { events: x.events.length }; },
  edge(ok) { const x = run({ manual: [slot(0, 1)] }); ok.equal(x.events[0].status, 'edge'); return { status: x.events[0].status }; },
  long(ok) { const x = run({ manual: [slot(100, 116)] }); ok.equal(x.events[0].status, 'long'); return { status: x.events[0].status }; },
  stereo(ok) { const x = run(); ok.notEqual(x.cleaned[0][MARK], 27700); ok.equal(x.cleaned[1][MARK], x.source[1][MARK]); return { changed: x.stats.map(s => s.changed) }; },
  residual(ok) { const x = run(); ok.equal(x.cleaned[0][MARK] + x.residual[0][MARK], 27700); ok.equal(x.residual[0][0], 0); return { peak: x.stats[0].peak }; },
  waveform(ok) { const x = run(); const bars = envelope(x.residual[0], 320); ok.ok(bars.some(([, hi]) => hi === x.stats[0].peak)); return { buckets: bars.length }; },
  audition(ok) { const x = run(); ok.deepEqual(readWave(preview(x, 'cleaned')).tracks, x.cleaned); ok.throws(() => preview(x, 'none'), /层/); return { frames: x.frames }; },

  // 面序、面间静音、输出帧分面与修改标记：静音不属于任何面。
  master(ok) {
    const { packets, workOrder } = masterSample();
    const out = buildMaster(packets, workOrder);
    ok.equal(out.rate, workOrder.rate);
    ok.deepEqual(out.assembly.order, ['A', 'B']);
    const [markerA, markerB] = out.assembly.sideMarkers;
    const gap = out.assembly.gapSpans[0];
    ok.equal(markerA.end + gapFrames(workOrder.gapSeconds, out.rate), markerB.start);
    // 静音帧不归属任何面。
    const middle = Math.floor((gap.start + gap.end) / 2);
    ok.equal(locateOutput(out.assembly, middle).kind, 'silence');
    ok.equal(locateOutput(out.assembly, markerA.start).sideId, 'A');
    ok.equal(locateOutput(out.assembly, markerB.start).sideId, 'B');
    // 修改标记落在实际输出帧且可回溯到面与源帧。
    ok.ok(out.assembly.editMarkers.every(m => m.outputStart >= 0 && m.outputEnd <= out.frames));
    ok.ok(out.verification.ok);
    return { frames: out.frames, sides: out.assembly.sideMarkers.length, edits: out.assembly.editMarkers.length };
  },

  // 降采样抗混叠：高于输出频带的试音不得折返到音乐频带内。
  antiAlias(ok) {
    const { packets, workOrder } = masterSample();
    const out = buildMaster(packets, workOrder);
    const sideA = out.sides.find(s => s.sideId === 'A');
    const probe = PROBE_ALIAS.A;
    const checked = aliasCheck(sideA.channels[0], probe.probeHz, probe.aliasHz, out.rate, -40);
    ok.ok(checked.pass, `折返泄漏 ${checked.leakDb.toFixed(1)} dB 超出上限`);
    // 对照组：朴素抽取（无抗混叠）应在折返位置留下可测能量。
    const sourceA = packets.find(p => p.sideId === 'A').source[0];
    const naive = Float64Array.from({ length: Math.floor(sourceA.length / 2) }, (_, i) => sourceA[i * 2]);
    const raw = aliasCheck(naive, probe.probeHz, probe.aliasHz, out.rate, -40);
    ok.ok(raw.leakDb > checked.leakDb);
    return { filteredDb: Number(checked.leakDb.toFixed(2)), naiveDb: Number(raw.leakDb.toFixed(2)) };
  },

  // 补片成品带限核验与保护原声：保护段在目标频带变换后与未修原声一致。
  bandLimit(ok) {
    const { packets, workOrder } = masterSample();
    const out = buildMaster(packets, workOrder);
    const sideB = out.sides.find(s => s.sideId === 'B');
    const check = sideB.report.verify.checks.find(c => c.ch === 0);
    ok.ok(check.passband.pass, `通带误差 ${check.passband.errorDb} dB`);
    ok.ok(check.protection.pass, '保护段在目标频带内与未修原声不符');
    ok.equal(check.protection.failures.length, 0);
    return { passbandErrorDb: Number(check.passband.errorDb.toFixed(3)), protected: check.protection.pass };
  },

  // 独立审核材料不可被母带编辑覆盖，源帧可查到对应母带编辑状态。
  lineage(ok) {
    const { packets, workOrder } = masterSample();
    const frozen = packets.map(packet => reviewPacket(packet.sideId, {
      rate: packet.rate, frames: packet.frames, source: packet.source, cleaned: packet.cleaned,
      events: packet.events, stats: packet.stats, settings: packet.settings,
    }, packet.rewritable));
    const before = frozen[0].source[0][2301];
    const out = buildMaster(frozen, workOrder);
    ok.equal(frozen[0].source[0][2301], before); // 母带构建后独立材料保持不变
    ok.ok(Object.isFrozen(frozen[0]));
    const marker = out.assembly.sideMarkers.find(m => m.sideId === 'A');
    const edit = out.assembly.editMarkers.find(m => m.sideId === 'A' && m.ch === 0);
    const located = locateOutput(out.assembly, marker.start + edit.targetStart);
    ok.equal(located.sideId, 'A');
    ok.equal(located.sourceFrame, edit.targetStart);
    return { frozen: true, mapped: located.sourceFrame };
  },

  // 版本变化或交付中断时，独立材料与上一份完整母带仍可用。
  freeze(ok) {
    const { packets, workOrder } = masterSample();
    const first = buildMaster(packets, workOrder);
    const kept = freezeMaster(first.plan, first.assembly, first.verification, first.snapshot.notes);
    ok.ok(Object.isFrozen(kept));
    // 面 A 可改写：收紧瞬态上限触发失败，应在允许范围内重做并恢复合格。
    const redo = buildMaster(packets, { ...workOrder, transientDb: -30 });
    const sideA = redo.sides.find(s => s.sideId === 'A');
    ok.equal(sideA.report.stage, 'source-redo');
    ok.ok(sideA.report.ok);
    // 面 B 不可改写：制造一次必然失败的核验，保留原结果并附说明，不抛出。
    const blocked = buildMaster(packets, { ...workOrder, gainErrorDb: -1 });
    const sideB = blocked.sides.find(s => s.sideId === 'B');
    ok.equal(sideB.report.stage, 'cleaned');
    ok.equal(sideB.report.ok, false);
    ok.ok(/不允许改写/.test(sideB.report.reason));
    // 旧快照在新版本与中断后仍完整可读。
    ok.equal(kept.frames, first.frames);
    ok.deepEqual(kept.order, ['A', 'B']);
    ok.ok(blocked.snapshot !== kept);
    return { priorVersion: kept.version, currentVersion: blocked.snapshot.version, priorFrames: kept.frames };
  },
};
