import { MARK, recordSample } from './sample.js';
import { orderSample, EXPECTED } from './order-sample.js';
import { processGroove } from '../session/workflow.js';
import { processOrder } from '../order/pipeline.js';
import { readWave } from '../wave/wav-read.js';
import { writeWave } from '../wave/wav-write.js';
import { preview } from '../listen/preview.js';
import { envelope } from '../listen/waveform.js';
const run = config => processGroove(recordSample(), config);
const event = out => out.events.find(e => e.ch === 0 && e.start === MARK);
const slot = (start, end, ch = 0) => ({ start, end, ch });
const categoryIds = (out, category) => out.clips.filter(c => c.category === category).map(c => c.id);
export const cases = {
  wav(ok) { const x = recordSample(); const back = readWave(writeWave(x.rate, x.tracks)); ok.equal(back.rate, x.rate); ok.equal(back.bitsPerSample, 16); ok.deepEqual(back.tracks, x.tracks); return { rate: x.rate, channels: 2 }; },
  detect(ok) { const x = run(); ok.equal(event(x).status, 'ready'); ok.equal(x.events.length, 2); return { events: x.events.length }; },
  protect(ok) { const x = run({ protection: [slot(MARK, MARK + 1)] }); ok.equal(event(x).status, 'protected'); ok.equal(x.cleaned[0][MARK], 27700); return { status: event(x).status }; },
  manual(ok) { const x = run({ manual: [slot(100, 102)] }); ok.ok(x.events.some(e => e.origin === 'manual' && e.status === 'ready')); return { events: x.events.length }; },
  edge(ok) { const x = run({ manual: [slot(0, 1)] }); ok.equal(x.events[0].status, 'edge'); return { status: x.events[0].status }; },
  long(ok) { const x = run({ manual: [slot(100, 116)] }); ok.equal(x.events[0].status, 'long'); return { status: x.events[0].status }; },
  stereo(ok) { const x = run(); ok.notEqual(x.cleaned[0][MARK], 27700); ok.equal(x.cleaned[1][MARK], x.source[1][MARK]); return { changed: x.stats.map(s => s.changed) }; },
  residual(ok) { const x = run(); ok.equal(x.cleaned[0][MARK] + x.residual[0][MARK], 27700); ok.equal(x.residual[0][0], 0); return { peak: x.stats[0].peak }; },
  waveform(ok) { const x = run(); const bars = envelope(x.residual[0], 320); ok.ok(bars.some(([, hi]) => hi === x.stats[0].peak)); return { buckets: bars.length }; },
  audition(ok) { const x = run(); ok.deepEqual(readWave(preview(x, 'cleaned')).tracks, x.cleaned); ok.throws(() => preview(x, 'none'), /层/); return { frames: x.frames }; },
  order(ok) {
    const sample = orderSample();
    const out = processOrder(sample.order, { rate: sample.rate, tracks: sample.tracks });
    ok.ok(out.verification.ok, `工单复核失败：${JSON.stringify(out.verification.violations)}`);
    ok.deepEqual(out.decision.winnerIds, EXPECTED.winnerIds);
    ok.deepEqual(categoryIds(out, 'issued'), EXPECTED.issued);
    ok.deepEqual(categoryIds(out, 'protected'), EXPECTED.protected);
    ok.deepEqual(categoryIds(out, 'missing-evidence'), EXPECTED['missing-evidence']);
    ok.deepEqual(categoryIds(out, 'evidenced-not-selected'), EXPECTED['evidenced-not-selected']);
    // Dq 的落选原因必须是工单次序平局裁决，且分歧点是更早的 Dp。
    const dq = out.clips.find(c => c.id === 'Dq');
    ok.equal(dq.exclusion.reason, 'work-order-tiebreak');
    ok.equal(dq.exclusion.tieAlternative.firstDivergence.id, 'Dp');
    // H1 任何集合都无法包含。
    const h1 = out.clips.find(c => c.id === 'H1');
    ok.equal(h1.exclusion.reason, 'infeasible-clip');
    // 导出：净声 PCM16 回读逐码一致；差分 32 位整数 WAV 保全超 PCM16 码差。
    const cleanBack = readWave(writeWave(out.rate, out.cleaned));
    ok.equal(cleanBack.bitsPerSample, 16);
    ok.deepEqual(cleanBack.tracks, out.cleaned);
    const deltaBuffer = writeWave(out.rate, out.delta, { bitsPerSample: 32 });
    const deltaBack = readWave(deltaBuffer);
    ok.equal(deltaBack.bitsPerSample, 32);
    ok.deepEqual(deltaBack.tracks, out.delta);
    let wide = 0;
    for (let ch = 0; ch < 2; ch++) for (let f = 0; f < out.frames; f++) {
      ok.equal(cleanBack.tracks[ch][f] + deltaBack.tracks[ch][f], out.source[ch][f], '读回相加须精确还原原录');
      if (Math.abs(deltaBack.tracks[ch][f]) > 32767) wide++;
    }
    ok.ok(wide > 0, '样例应包含超出 PCM16 的差分码');
    return {
      issued: out.decision.winnerIds.length,
      masks: out.decision.totalMasks,
      evaluated: out.decision.evaluatedMasks,
      deltaPeak: out.verification.metrics.deltaPeak,
      deltaOverInt16Frames: wide,
      maxJump: out.verification.metrics.maxJump,
      maxSumDeviation: out.verification.metrics.maxSumDeviation,
    };
  },
};
