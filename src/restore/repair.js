import { bridge } from './interpolation.js';
import { pcm16 } from '../wave/pcm.js';
export function repair(tracks, events) {
  const cleaned = tracks.map(track => track.slice());
  for (const e of events) if (e.status === 'ready') {
    const patch = bridge(tracks[e.ch], e.start, e.end).map(pcm16);
    cleaned[e.ch].set(patch, e.start);
  }
  return cleaned;
}
