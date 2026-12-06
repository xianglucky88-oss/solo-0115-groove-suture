import { drawTable } from '../common/table.js';
const labels = { ready: '已修补', protected: '保护区', long: '超出跨度', edge: '边界缺证' };
const origins = { auto: '检测', manual: '手工', mixed: '检测＋手工' };
export function drawEvents(host, events) {
  drawTable(host, ['轨', '起帧', '止帧（外）', '证据倍率', '来源', '结果'], events.map(e => [e.ch + 1,
    e.start, e.end, e.score?.toFixed(1), origins[e.origin], labels[e.status]]));
}
