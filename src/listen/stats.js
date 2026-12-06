export function statistics(tracks) {
  return tracks.map(track => {
    let peak = 0, energy = 0, changed = 0;
    for (const sample of track) {
      peak = Math.max(peak, Math.abs(sample));
      energy += sample * sample;
      if (sample) changed++;
    }
    return { peak, rms: Math.sqrt(energy / track.length), changed };
  });
}
