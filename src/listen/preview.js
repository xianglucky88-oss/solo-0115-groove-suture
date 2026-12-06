import { writeWave } from '../wave/wav-write.js';
export function preview(result, selection) {
  if (!['source', 'cleaned', 'residual'].includes(selection)) throw new Error('试听层无效');
  return writeWave(result.rate, result[selection]);
}
