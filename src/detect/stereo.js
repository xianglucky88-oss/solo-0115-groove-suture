import { transients } from './transient.js';
import { group } from './group.js';
export function scan(tracks, { factor, flank }) {
  return tracks.flatMap((track, ch) => group(transients(track, factor), ch, flank, track.length));
}
