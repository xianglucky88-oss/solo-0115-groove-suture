import { preview } from '../../src/listen/preview.js';
let source;
export function listen(node, result, layer) {
  const bytes = preview(result, layer);
  const next = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  node.pause();
  node.src = next;
  if (source) URL.revokeObjectURL(source);
  source = next;
}
