import { layout } from '../wave/pcm.js';
import { settings } from '../edit/settings.js';
import { spans } from '../edit/windows.js';
import { scan } from '../detect/stereo.js';
import { includeManual } from '../edit/manual.js';
import { decisions } from '../edit/events.js';
import { repair } from '../restore/repair.js';
import { residual } from '../listen/residual.js';
import { statistics } from '../listen/stats.js';
export function processGroove({ rate, tracks }, config = {}) {
  const { channels, frames } = layout(rate, tracks.length, tracks[0]?.length);
  if (tracks.some(t => !(t instanceof Int16Array) || t.length !== frames)) throw new Error('轨道须为等长 PCM16');
  const knobs = settings(config);
  const bands = spans(config.protection ?? [], channels, frames);
  const forced = spans(config.manual ?? [], channels, frames);
  const runs = includeManual(scan(tracks, knobs), forced);
  const events = decisions(runs, bands, frames, knobs.maxSpan);
  const cleaned = repair(tracks, events);
  const difference = residual(tracks, cleaned);
  return { rate, frames, source: tracks, cleaned, residual: difference,
    events, stats: statistics(difference), settings: knobs };
}
