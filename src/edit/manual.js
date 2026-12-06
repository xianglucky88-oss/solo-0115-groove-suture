export function includeManual(automatic, manual) {
  const byTrack = [...automatic, ...manual.map(item => ({ ...item, score: null, origin: 'manual' }))]
    .sort((a, b) => a.ch - b.ch || a.start - b.start || a.end - b.end);
  const runs = [];
  for (const item of byTrack) {
    const prior = runs.at(-1);
    if (prior && prior.ch === item.ch && item.start - prior.end < 2) {
      prior.end = Math.max(prior.end, item.end);
      if (item.score !== null) prior.score = Math.max(prior.score ?? 0, item.score);
      if (item.origin === 'manual') prior.origin = prior.origin === 'auto' ? 'mixed' : prior.origin;
    } else runs.push({ ...item });
  }
  return runs;
}
