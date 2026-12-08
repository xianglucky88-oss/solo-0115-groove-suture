import { field } from './common/dom.js';
import { handle, showNotice } from './common/notice.js';
import { readFile } from './common/import.js';
import { download } from './common/download.js';
import { recordSample } from '../src/demo/sample.js';
import { processGroove } from '../src/session/workflow.js';
import { preview } from '../src/listen/preview.js';
import { readWave } from '../src/wave/wav-read.js';
import { drawScope } from './view/scope.js';
import { listen } from './view/listening.js';
import { drawEvents } from './view/events.js';
import { mountOrderBench } from './view/orderBench.js';
const number = id => field(id).valueAsNumber;
const slot = () => ({ ch: Number(field('channel').value), start: number('start'), end: number('end') });
let input = recordSample(), marks = { protection: [], manual: [] }, result;
let loadRevision = 0;
function change(wave = input, next = marks) {
  const proposed = processGroove(wave, { ...next, factor: number('factor'), maxSpan: number('max') });
  input = wave;
  marks = next;
  result = proposed;
  listenView();
  drawEvents(field('events'), result.events);
  showNotice(`${result.events.filter(e => e.status === 'ready').length} 处可修 · ${marks.protection.length} 处保护 · ${marks.manual.length} 处手工标记`);
}
function listenView() {
  const layer = field('layer').value;
  drawScope(field('trace'), result[layer], result.events);
  listen(field('listen'), result, layer);
  field('signal').textContent = `${result.rate} Hz · ${result.frames} 帧 · 改写样本 ${result.stats.map(s => s.changed).join(' / ')}`;
}
field('demo').onclick = handle(() => { loadRevision++; change(recordSample(), { protection: [], manual: [] }); });
field('wave').onchange = handle(async () => {
  const revision = ++loadRevision;
  const wav = await readFile(field('wave'));
  if (!wav) return;
  const bytes = await wav.arrayBuffer();
  if (revision === loadRevision) change(readWave(bytes), { protection: [], manual: [] });
});
field('layer').onchange = listenView;
field('scan').onclick = handle(() => change());
field('clear').onclick = handle(() => change(input, { protection: [], manual: [] }));
for (const [id, key] of [['protect', 'protection'], ['manual', 'manual']]) field(id).onclick = handle(() => change(input, { ...marks, [key]: [...marks[key], slot()] }));
field('save').onclick = () => download('groove-clean.wav', preview(result, 'cleaned'), 'audio/wav');
field('report').onclick = () => download('groove-events.json', JSON.stringify({ rate: result.rate, frames: result.frames,
  events: result.events, stats: result.stats }, null, 2), 'application/json');
change();
mountOrderBench();
