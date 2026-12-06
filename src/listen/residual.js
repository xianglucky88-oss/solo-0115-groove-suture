export function residual(before, after) {
  return before.map((raw, ch) => Int32Array.from(raw, (v, frame) => v - after[ch][frame]));
}
