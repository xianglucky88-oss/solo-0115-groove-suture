// 工单模型：把登记的保护段、按原帧的左右码值和监听允差、损伤片规范化并校验。
// 所有区间均为声道 + 采样帧的半开区间 [start, end)。

export const PCM_MIN = -32768;
export const PCM_MAX = 32767;
export const MAX_CLIPS = 16;
export const MAX_CLIP_FRAMES = 64;

const CHANNEL_ALIASES = {
  0: 0, 1: 1,
  l: 0, left: 0, '左': 0, '左声道': 0,
  r: 1, right: 1, '右': 1, '右声道': 1,
  both: -1, all: -1, '*': -1, '全部': -1, '双声道': -1, '左右': -1,
};

function integer(value, label, { min = Number.MIN_SAFE_INTEGER, max = Number.MAX_SAFE_INTEGER } = {}) {
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) value = Number(value);
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(`工单字段 ${label} 须为 [${min}, ${max}] 内的整数，收到 ${JSON.stringify(value)}`);
  return value;
}

function channelOf(raw, label) {
  if (raw === undefined || raw === null || raw === '') return -1;
  if (typeof raw === 'number' && Number.isInteger(raw)) return raw === 0 || raw === 1 ? raw : (raw === -1 ? -1 : (() => { throw new Error(`${label} 声道无效：${raw}`); })());
  const key = String(raw).trim().toLowerCase();
  if (!Object.hasOwn(CHANNEL_ALIASES, key)) throw new Error(`${label} 声道无效：${JSON.stringify(raw)}`);
  return CHANNEL_ALIASES[key];
}

function priorityOf(raw, label) {
  if (raw === undefined || raw === null) throw new Error(`${label} 缺少优先级`);
  if (typeof raw === 'string') {
    const match = raw.match(/-?\d+/);
    if (!match) throw new Error(`${label} 优先级无法解析：${JSON.stringify(raw)}`);
    return Number(match[0]);
  }
  return integer(raw, label, { min: -100000, max: 100000 });
}

// 把按帧登记的监听值统一成 Map<frame, { sum, tol }>。
function normalizeMonitor(raw, frames) {
  const map = new Map();
  const put = (frame, sum, tol, where) => {
    const f = integer(frame, `${where}.frame`, { min: 0, max: frames - 1 });
    const s = integer(sum, `${where}.sum`, { min: -2 * 32768, max: 2 * 32767 });
    const t = integer(tol ?? 0, `${where}.tol`, { min: 0, max: 100000 });
    if (map.has(f)) throw new Error(`监听值在第 ${f} 帧重复登记`);
    map.set(f, { sum: s, tol: t });
  };

  const records = raw?.monitor ?? raw?.listening ?? raw?.monitorRecords ?? raw?.evidence;
  if (Array.isArray(records)) {
    records.forEach((item, i) => {
      if (!item || typeof item !== 'object') throw new Error(`监听登记第 ${i + 1} 条不是对象`);
      const frame = item.frame ?? item.f ?? item.at ?? item.index;
      const sum = item.sum ?? item.value ?? item.total ?? item.mono ?? item.listen ?? item.target;
      const tol = item.tol ?? item.tolerance ?? item.delta ?? item.allowance ?? item.允差;
      put(frame, sum, tol, `monitor[${i}]`);
    });
  }

  // 稠密数组形式：monitorSums / sums 与 monitorTols / tolerances 按原帧对齐。
  const sums = raw?.monitorSums ?? raw?.sums ?? raw?.leftRightSum;
  if (Array.isArray(sums)) {
    const tols = raw?.monitorTols ?? raw?.tolerances ?? raw?.tols;
    const defaultTol = raw?.defaultTolerance ?? raw?.defaultTol ?? 0;
    if (sums.length !== frames) throw new Error(`监听值稠密数组长度 ${sums.length} 与帧数 ${frames} 不一致`);
    for (let f = 0; f < frames; f++) {
      if (sums[f] === null || sums[f] === undefined) continue; // 允许空缺=缺监听证据
      const tol = Array.isArray(tols) ? (tols[f] ?? defaultTol) : (tols ?? defaultTol);
      put(f, sums[f], tol, `monitorSums[${f}]`);
    }
  }
  return map;
}

export function normalizeWorkOrder(input = {}, wave = null) {
  if (!input || typeof input !== 'object') throw new Error('工单须为 JSON 对象');
  const frames = input.frames ?? input.frameCount ?? input.totalFrames ?? wave?.tracks?.[0]?.length;
  if (!Number.isInteger(frames) || frames < 1) throw new Error('工单帧数无效（或需随附原录 WAV）');
  const rate = input.rate ?? input.sampleRate ?? wave?.rate;
  if (rate !== undefined && (!Number.isInteger(rate) || rate < 8000 || rate > 48000))
    throw new Error('工单采样率无效');
  if (wave && wave.rate !== undefined && rate !== undefined && wave.rate !== rate)
    throw new Error(`工单采样率 ${rate} 与原录 ${wave.rate} 不一致`);
  if (wave && wave.tracks?.length !== 2) throw new Error('工单母带为立体声（左右码值和），原录须为双声道 PCM');
  if (wave && wave.tracks.some(t => t.length !== frames)) throw new Error('工单帧数与原录轨道长度不一致');

  const margin = integer(input.margin ?? input.headroom ?? input.marginCodes ?? input.余量 ?? 0, 'margin 余量', { min: 0, max: 32767 });
  const maxJump = integer(input.maxJump ?? input.maxJumpStep ?? input.jumpLimit ?? input.maxFrameJump ?? input.最大跳变 ?? 0,
    'maxJump 最大跳变', { min: 0, max: 65535 });

  const protectionsRaw = input.protections ?? input.protection ?? input.protected ?? [];
  if (!Array.isArray(protectionsRaw)) throw new Error('protections 须为数组');
  const protections = protectionsRaw.map((item, i) => {
    if (!item || typeof item !== 'object') throw new Error(`保护段第 ${i + 1} 条不是对象`);
    const ch = channelOf(item.ch ?? item.channel, `protection[${i}]`);
    const start = integer(item.start ?? item.begin, `protection[${i}].start`, { min: 0, max: frames - 1 });
    const end = integer(item.end ?? item.stop, `protection[${i}].end`, { min: start + 1, max: frames });
    return { ch, start, end, id: item.id ?? `P${i + 1}` };
  });

  const clipsRaw = input.clips ?? input.damages ?? input.segments ?? input.pieces ?? input.damageClips;
  if (!Array.isArray(clipsRaw)) throw new Error('clips 损伤片须为数组');
  if (clipsRaw.length > MAX_CLIPS) throw new Error(`损伤片至多 ${MAX_CLIPS} 个，收到 ${clipsRaw.length} 个`);
  const clips = clipsRaw.map((item, i) => {
    if (!item || typeof item !== 'object') throw new Error(`损伤片第 ${i + 1} 条不是对象`);
    const ch = channelOf(item.ch ?? item.channel, `clip[${i}]`);
    if (ch !== 0 && ch !== 1) throw new Error(`损伤片 ${i + 1} 必须登记在左或右单声道`);
    const start = integer(item.start ?? item.begin, `clip[${i}].start`, { min: 0, max: frames - 1 });
    const end = integer(item.end ?? item.stop, `clip[${i}].end`, { min: start + 1, max: frames });
    if (end - start > MAX_CLIP_FRAMES) throw new Error(`损伤片 ${item.id ?? i + 1} 长 ${end - start} 帧，超过 ${MAX_CLIP_FRAMES} 帧上限`);
    const priority = priorityOf(item.priority ?? item.level ?? item.rank ?? item.pri, `clip[${i}].priority`);
    const explicitEvidence = item.evidence ?? item.hasEvidence ?? item.monitored ?? item.hasMonitor;
    return {
      index: i,
      id: String(item.id ?? item.name ?? item.code ?? `C${String(i + 1).padStart(2, '0')}`),
      ch, start, end, priority,
      explicitEvidence: explicitEvidence === undefined ? null : Boolean(explicitEvidence),
    };
  });

  // 同声道片可相邻但不可重叠。
  for (const ch of [0, 1]) {
    const same = clips.filter(c => c.ch === ch).sort((a, b) => a.start - b.start || a.end - b.end);
    for (let i = 1; i < same.length; i++) {
      if (same[i].start < same[i - 1].end)
        throw new Error(`同声道损伤片 ${same[i - 1].id} 与 ${same[i].id} 帧范围重叠（允许相邻）`);
    }
  }

  const monitor = normalizeMonitor(input, frames);
  return {
    version: 1,
    id: String(input.id ?? input.orderId ?? input.code ?? 'WORK-ORDER'),
    rate: rate ?? wave?.rate ?? null,
    frames, margin, maxJump,
    monitor,
    protections,
    clips,
    note: input.note ?? '',
  };
}

export function monitorAt(order, frame) {
  return order.monitor.get(frame) ?? null;
}

// 某片的监听证据是否覆盖其全部原帧。
export function clipEvidence(order, clip) {
  if (clip.explicitEvidence === false) return { ok: false, missing: framesBetween(clip), reason: '工单标记无监听证据' };
  const missing = [];
  for (let f = clip.start; f < clip.end; f++) if (!order.monitor.has(f)) missing.push(f);
  if (missing.length) return { ok: false, missing, reason: `监听登记缺 ${missing.length} 帧` };
  if (clip.explicitEvidence === true) return { ok: true, missing: [], reason: '工单标记有监听证据' };
  return { ok: true, missing: [], reason: '全部原帧均有监听值与允差' };
}

function framesBetween(clip) {
  return Array.from({ length: clip.end - clip.start }, (_, k) => clip.start + k);
}

// 把保护段按声道合并（ch=-1 表示左右均保护）。
export function protectionIndex(order) {
  const byChannel = new Map([[0, []], [1, []]]);
  for (const p of order.protections) {
    if (p.ch === -1) { byChannel.get(0).push({ start: p.start, end: p.end }); byChannel.get(1).push({ start: p.start, end: p.end }); }
    else byChannel.get(p.ch).push({ start: p.start, end: p.end });
  }
  for (const spans of byChannel.values()) {
    spans.sort((a, b) => a.start - b.start);
    const merged = [];
    for (const s of spans) {
      const last = merged.at(-1);
      if (last && s.start <= last.end) last.end = Math.max(last.end, s.end);
      else merged.push({ ...s });
    }
    spans.length = 0;
    spans.push(...merged);
  }
  return byChannel;
}

export function clipProtected(clip, index) {
  const spans = index.get(clip.ch) ?? [];
  return spans.filter(s => clip.start < s.end && s.start < clip.end);
}

// 补出码距满幅两端的允许区间（整数）。
export function headroomBounds(order) {
  return { lo: PCM_MIN + order.margin, hi: PCM_MAX - order.margin };
}
