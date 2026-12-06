export function envelope(track, buckets) {
  const count = Math.min(buckets, track.length);
  return Array.from({ length: count }, (_, i) => {
    let min = Infinity, max = -Infinity;
    for (let n = Math.floor(i * track.length / count); n < Math.floor((i + 1) * track.length / count); n++) {
      min = Math.min(min, track[n]);
      max = Math.max(max, track[n]);
    }
    return [min, max];
  });
}
