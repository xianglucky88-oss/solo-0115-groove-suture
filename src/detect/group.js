export function group(spikes, ch, flank, frames) {
  const runs = [];
  for (const { at, score } of spikes) {
    const start = Math.max(0, at - flank);
    const end = Math.min(frames, at + flank + 1);
    const prior = runs.at(-1);
    if (prior && start - prior.end < 2) {
      prior.end = end;
      prior.score = Math.max(prior.score, score);
    } else runs.push({ start, end, ch, score, origin: 'auto' });
  }
  return runs;
}
