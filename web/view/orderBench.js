// 工单签发工作台：载入/导入工单与原录 → 同一生产入口裁决 → 四类复核表 →
// 试听与导出共用同一冻结成品字节 → IndexedDB/复核包重开复现。

import { orderSample } from '../../src/demo/order-sample.js';
import { processOrder } from '../../src/order/pipeline.js';
import { decisionReport, sessionBundle, bundleToWave } from '../../src/order/report.js';
import { writeWave } from '../../src/wave/wav-write.js';
import { readWave } from '../../src/wave/wav-read.js';
import { download } from '../common/download.js';
import { element, field } from '../common/dom.js';

const DB_NAME = 'groove-suture';
const STORE = 'order-session';
const SESSION_KEY = 'current';
const CATEGORY_ORDER = ['issued', 'protected', 'missing-evidence', 'evidenced-not-selected'];
const CATEGORY_TITLE = {
  issued: '签发（入选整片，改码仅限其原声道与范围）',
  protected: '保护（与保护段相交，不能签发）',
  'missing-evidence': '缺监听证据（登记未覆盖整片原帧，不能签发）',
  'evidenced-not-selected': '有证未入选（证据齐全但优先级裁决/约束冲突落选）',
};

let state = null; // { order, wave, result, bytes }
let audioUrl = null;

function orderNotice(message, isError = false) {
  const node = field('ob-summary');
  node.textContent = message;
  node.style.color = isError ? '#8a2f22' : '';
}
function onAction(action) {
  return async event => {
    try { await action(event); }
    catch (error) { console.error(error); orderNotice(`${error.message}`, true); }
  };
}

function buildTable(headers, rows) {
  const table = element('table', undefined, { class: 'ob-table' });
  const thead = element('thead');
  const headRow = element('tr');
  for (const h of headers) headRow.append(element('th', h, { scope: 'col' }));
  thead.append(headRow);
  const tbody = element('tbody');
  for (const row of rows) {
    const tr = element('tr');
    for (const cell of row) tr.append(cell && typeof cell === 'object' && 'nodeType' in cell ? cell : element('td', cell ?? '—'));
    tbody.append(tr);
  }
  table.append(thead, tbody);
  return table;
}

function badge(category) {
  const labels = {
    issued: '签发', protected: '保护', 'missing-evidence': '缺证',
    'evidenced-not-selected': '有证未入选', eligible: '有证待裁',
  };
  return element('span', labels[category] ?? category, { class: `badge badge-${category}` });
}

function reasonText(clip) {
  if (clip.category === 'protected') {
    const hits = clip.protectedHits.map(h => `[${h.start},${h.end})`).join('、');
    return element('span', `与保护段 ${hits} 相交，整片禁签`);
  }
  if (clip.category === 'missing-evidence') {
    const preview = clip.missingFrames.slice(0, 6).join(',');
    return element('span', `${clip.evidenceReason}；缺帧示例 ${preview}${clip.missingFrames.length > 6 ? '…' : ''}`);
  }
  const ex = clip.exclusion;
  if (!ex) return element('span', '按优先级从高到低比较签发片数，同档数按工单次序裁决入选');
  if (ex.reason === 'work-order-tiebreak') {
    const d = ex.tieAlternative?.firstDivergence;
    return element('span', `同优先级档签发片数相同；与备选集在工单第 ${d ? d.clipIndex + 1 : '?'} 片「${d?.id ?? ''}」首次分歧，规则优先签发工单更早的片`);
  }
  if (ex.reason === 'infeasible-clip')
    return element('span', `证据齐全但不存在包含该片的可行交付集（${ex.conflictReason ?? '约束无解'}）`);
  return element('span', `并入胜者集合后硬约束不可行（${ex.conflictReason ?? '冲突'}）；最优含本片方案需让渡更高档签发数`);
}

function renderClips(result) {
  const host = field('ob-clips');
  host.replaceChildren();
  for (const category of CATEGORY_ORDER) {
    const clips = result.clips.filter(c => c.category === category);
    const h = element('h3', `${CATEGORY_TITLE[category]} — ${clips.length} 片`);
    h.style.margin = '12px 0 6px';
    host.append(h);
    if (!clips.length) { host.append(element('p', '（无）')); continue; }
    const rows = clips.map(c => [
      c.index + 1, c.id, c.channelName, c.start, c.end, c.frames, `P${c.priority}`, badge(c.category), reasonText(c),
    ]);
    host.append(buildTable(['工单序', '片号', '声道', '起帧', '止帧(外)', '帧数', '优先级', '分类', '复核依据'], rows));
  }
}

function renderRanking(result) {
  const host = field('ob-ranking');
  host.replaceChildren();
  const tierRows = result.decision.tiers.map(t => [
    `P${t.priority}`, t.issued,
    result.clips.filter(c => c.priority === t.priority && c.category === 'issued').map(c => c.id).join('、') || '—',
  ]);
  host.append(buildTable(['优先级（高→低）', '本档签发片数', '签发片'], tierRows));
  host.append(element('p', `共枚举 ${result.decision.totalMasks} 个整片集合（至多 16 片）；按“优先级档片数 → 工单次序首分歧”排序后，在第 ${result.decision.evaluatedMasks} 个受检集合找到首个可行最优解。`));

  const idOf = index => result.order.clips[index]?.id ?? `#${index}`;
  const rows = result.decision.ranking.map((r, i) => {
    const isWinner = i === result.decision.ranking.length - 1 && r.feasible;
    const trClass = r.feasible ? 'ob-rank-row feasible' : 'ob-rank-row infeasible';
    const maskCell = element('span', String(r.mask), { class: trClass });
    const feasibleCell = element('span', r.feasible ? (isWinner ? '✔ 最优签发' : '可行') : '不可行', { class: trClass });
    return [i + 1, maskCell, r.clipIndices.map(idOf).join('、') || '空集', feasibleCell, r.reason ?? ''];
  });
  host.append(element('h3', '裁决排序受检前缀（含不可行原因）'));
  host.append(buildTable(['受检序', '掩码', '集合内工单片', '结论', '原因'], rows));
}

function renderAudit(result, exportCheck) {
  const m = result.verification.metrics;
  const host = field('ob-audit');
  host.replaceChildren();
  const grid = element('div', undefined, { class: 'ob-grid' });
  const card = (value, label) => {
    const box = element('div', undefined, { class: 'ob-metric' });
    box.append(element('b', String(value)), element('span', label));
    return box;
  };
  grid.append(
    card(result.verification.ok ? '全部通过' : `${result.verification.violations.length} 项违规`, '成品硬规则独立复核'),
    card(`${m.maxSumDeviation}`, '涉及帧最大 |最终左右和−监听值|（允差逐帧登记）'),
    card(`${m.maxJump[0]} / ${m.maxJump[1]}（限 ${result.order.maxJump}）`, '左 / 右 涉入选片相邻边最大跳变'),
    card(`[${m.marginRange[0]}, ${m.marginRange[1]}]`, '补出码保有工单余量后的允许区间'),
    card(`${m.deltaPeak}（${m.deltaOverInt16Frames} 帧超 ±32767）`, '移除差分峰值 / 超 PCM16 帧数（Int32 保全）'),
    card(exportCheck ? `${exportCheck.lineageErrors} 帧` : '未导出', '两份 WAV 读回逐码相加还原原录的误差'),
  );
  host.append(grid);
  if (!result.verification.ok) {
    const ul = element('ul');
    for (const v of result.verification.violations) ul.append(element('li', `[${v.code}] ${v.message}`));
    host.append(ul);
  }
}

function buildExportBytes(result) {
  const cleanBytes = writeWave(result.rate, result.cleaned);
  const deltaBytes = writeWave(result.rate, result.delta, { bitsPerSample: 32 });
  const proxyBytes = writeWave(result.rate, result.delta); // 仅试听代理：16bit 会按 PCM16 限幅
  const cleanBack = readWave(cleanBytes);
  const deltaBack = readWave(deltaBytes);
  let lineageErrors = 0;
  for (let ch = 0; ch < 2; ch++) for (let f = 0; f < result.frames; f++) {
    if (cleanBack.tracks[ch][f] + deltaBack.tracks[ch][f] !== result.source[ch][f]) lineageErrors++;
  }
  return { cleanBytes, deltaBytes, proxyBytes, lineageErrors, cleanBits: cleanBack.bitsPerSample, deltaBits: deltaBack.bitsPerSample };
}

function updateAudition() {
  const result = state?.result;
  const audio = field('ob-listen');
  if (!result) { audio.removeAttribute('src'); return; }
  const layer = field('ob-layer').value;
  const bytes = layer === 'delta-proxy' ? state.bytes.proxyBytes : state.bytes.cleanBytes;
  const next = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  audio.pause();
  audio.src = next;
  if (audioUrl) URL.revokeObjectURL(audioUrl);
  audioUrl = next;
}

function renderAll(result) {
  state.bytes = buildExportBytes(result);
  const report = decisionReport(result);
  const ids = result.decision.winnerIds;
  orderNotice(`工单 ${result.order.id} · ${result.frames} 帧 · 签发 ${ids.length} 片：${ids.join('、')} · 复核${result.verification.ok ? '通过' : '未通过'}`);
  renderRanking(result);
  renderClips(result);
  renderAudit(result, state.bytes);
  updateAudition();
  return report;
}

// —— IndexedDB 自动存档：重开页面用同一生产入口复现裁决与成品。——
function idbStore() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => { if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbPut(value) {
  try {
    const db = await idbStore();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, SESSION_KEY);
      tx.oncomplete = resolve; tx.onerror = () => reject(tx.error);
    });
    db.close();
    return true;
  } catch (error) { console.warn('IndexedDB 存档失败', error); return false; }
}
async function idbGet() {
  try {
    const db = await idbStore();
    const value = await new Promise((resolve, reject) => {
      const req = db.transaction(STORE, 'readonly').objectStore(STORE).get(SESSION_KEY);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return value;
  } catch { return null; }
}

async function persistCurrent() {
  if (!state) return;
  const ok = await idbPut({ savedAt: new Date().toISOString(), order: state.order, rate: state.wave.rate, tracks: state.wave.tracks });
  field('ob-storage').textContent = ok
    ? '已自动存档到本机浏览器；重开页面将复现同一签发与成品。也可导出“重开复核包”留档或换机复核。'
    : '浏览器存档不可用，请使用“导出重开复核包”保存工单与原录。';
}

function runLoaded({ persist = true } = {}) {
  if (!state?.order || !state?.wave) throw new Error('请先载入示例工单，或同时导入工单 JSON 与原录 WAV');
  const result = processOrder(state.order, state.wave);
  state.result = result;
  renderAll(result);
  if (persist) void persistCurrent();
  return result;
}

function switchMode(mode) {
  const order = mode === 'order';
  field('order-mode').hidden = !order;
  field('classic-mode').hidden = order;
  field('mode-order').classList.toggle('active', order);
  field('mode-classic').classList.toggle('active', !order);
}

export function mountOrderBench() {
  field('mode-classic').onclick = () => switchMode('classic');
  field('mode-order').onclick = () => switchMode('order');

  field('ob-demo').onclick = onAction(() => {
    const sample = orderSample();
    state = { order: sample.order, wave: { rate: sample.rate, tracks: sample.tracks }, result: null, bytes: null };
    runLoaded();
  });

  field('ob-run').onclick = onAction(() => runLoaded());
  field('ob-layer').onchange = () => { try { updateAudition(); } catch (e) { orderNotice(e.message, true); } };

  field('ob-order-file').onchange = onAction(async inputEvent => {
    const file = inputEvent.target.files[0];
    if (!file) return;
    const order = JSON.parse(await file.text());
    state = state ?? { order: null, wave: null, result: null, bytes: null };
    state.order = order;
    if (state.wave) runLoaded();
    else orderNotice('工单 JSON 已载入，请再导入对应的双声道 PCM16 原录 WAV，然后点“重新裁决”。');
  });

  field('ob-wav-file').onchange = onAction(async inputEvent => {
    const file = inputEvent.target.files[0];
    if (!file) return;
    const wav = readWave(await file.arrayBuffer());
    if (wav.bitsPerSample !== 16) throw new Error('原录 WAV 须为 16 位 PCM');
    state = state ?? { order: null, wave: null, result: null, bytes: null };
    state.wave = { rate: wav.rate, tracks: wav.tracks };
    if (state.order) runLoaded();
    else orderNotice('原录 WAV 已载入，请再导入工单 JSON，然后点“重新裁决”。');
  });

  field('ob-session-file').onchange = onAction(async inputEvent => {
    const file = inputEvent.target.files[0];
    if (!file) return;
    const bundle = JSON.parse(await file.text());
    if (bundle.kind !== 'groove-order-session') throw new Error('不是沟纹工单重开复核包');
    const wave = bundleToWave(bundle);
    state = { order: bundle.order, wave, result: null, bytes: null };
    const result = runLoaded({ persist: false });
    const expected = bundle.report?.selection?.winnerIds ?? null;
    if (expected && JSON.stringify(expected) !== JSON.stringify(result.decision.winnerIds))
      throw new Error('复核包重开复现的签发与包内记录不一致');
    await persistCurrent();
    field('ob-storage').textContent = `已从重开复核包复现签发：${result.decision.winnerIds.join('、')}（与包内记录一致）。`;
  });

  field('ob-save-clean').onclick = onAction(() => {
    if (!state?.bytes) throw new Error('请先完成裁决');
    download('master-clean-pcm16.wav', state.bytes.cleanBytes, 'audio/wav');
  });
  field('ob-save-delta').onclick = onAction(() => {
    if (!state?.bytes) throw new Error('请先完成裁决');
    download('removed-delta-int32.wav', state.bytes.deltaBytes, 'audio/wav');
  });
  field('ob-save-decision').onclick = onAction(() => {
    if (!state?.result) throw new Error('请先完成裁决');
    download('decision.json', JSON.stringify(decisionReport(state.result), null, 2), 'application/json');
  });
  field('ob-save-session').onclick = onAction(() => {
    if (!state?.result) throw new Error('请先完成裁决');
    download('order-session.json', JSON.stringify(sessionBundle(state.result, { savedAt: new Date().toISOString() }), null, 2), 'application/json');
  });

  // 重开页面：自动恢复本机存档并复现。
  void idbGet().then(saved => {
    if (!saved || !saved.order || !saved.tracks) return;
    state = { order: saved.order, wave: { rate: saved.rate, tracks: saved.tracks }, result: null, bytes: null };
    const result = runLoaded({ persist: false });
    field('ob-storage').textContent = `已从本机存档重开并复现签发：${result.decision.winnerIds.join('、')}；成品与存档一致。`;
  }).catch(error => console.warn('恢复工单存档失败', error));
}
