import { MARK, recordSample } from './sample.js';
import { processGroove } from '../session/workflow.js';
import { readWave } from '../wave/wav-read.js';
import { writeWave } from '../wave/wav-write.js';
import { preview } from '../listen/preview.js';
import { envelope } from '../listen/waveform.js';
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
};
