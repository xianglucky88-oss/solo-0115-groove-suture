// 入选片补码求解器。
//
// 约束全部是整数区间约束：
//   1) 补出码距 PCM16 满幅两端保有工单余量：A <= x <= B；
//   2) 涉及入选片的每帧，最终左右码值之和合乎监听值与允差：L+R ∈ [sum-tol, sum+tol]；
//   3) 同声道相邻帧只要涉及入选片，最终实播码跳变 <= maxJump：|x_i-x_{i+1}| <= J。
//
// 求解采用整数区间弧相容传播（区间投影是精确的）+ 确定性回溯；
// 找到的每个方案都再用具体码值逐条复核，保证交付物与判定一致。

import { headroomBounds, monitorAt } from './workorder.js';

export const varKey = (ch, frame) => `${ch}:${frame}`;
const parseKey = key => { const [ch, f] = key.split(':'); return [Number(ch), Number(f)]; };

// 片内平滑估计，仅作回溯取值的优先锚点（不参与可行性判定）。
function smoothPrefs(track, clip, frames) {
  const left = track[Math.max(0, clip.start - 1)];
  const right = track[Math.min(frames - 1, clip.end)];
  const len = clip.end - clip.start;
  const out = new Map();
  for (let k = 0; k < len; k++) {
    const t = (k + 1) / (len + 1);
    out.set(clip.start + k, Math.round(left + (right - left) * t));
  }
  return out;
}

function intervalOf(dom, ref) {
  return ref.kind === 'const' ? [ref.value, ref.value] : dom.get(ref.key);
}

function makeSumConstraint(a, b, lo, hi, frame) {
  return {
    kind: 'sum', frame, vars: [a.kind === 'var' ? a.key : null, b.kind === 'var' ? b.key : null].filter(Boolean),
    propagate(dom) {
      let changed = false;
      const [al, ah] = intervalOf(dom, a);
      const [bl, bh] = intervalOf(dom, b);
      if (a.kind === 'var') {
        const cur = dom.get(a.key);
        const next = [Math.max(cur[0], lo - bh), Math.min(cur[1], hi - bl)];
        if (next[0] !== cur[0] || next[1] !== cur[1]) { dom.set(a.key, next); changed = true; }
      }
      if (b.kind === 'var') {
        const cur = dom.get(b.key);
        const next = [Math.max(cur[0], lo - ah), Math.min(cur[1], hi - al)];
        if (next[0] !== cur[0] || next[1] !== cur[1]) { dom.set(b.key, next); changed = true; }
      }
      return changed;
    },
    satisfied(vals) {
      const av = a.kind === 'const' ? a.value : vals.get(a.key);
      const bv = b.kind === 'const' ? b.value : vals.get(b.key);
      return Number.isInteger(av) && Number.isInteger(bv) && av + bv >= lo && av + bv <= hi;
    },
  };
}

function makeJumpConstraint(a, b, jump, ch, frame) {
  return {
    kind: 'jump', ch, frame, vars: [a.kind === 'var' ? a.key : null, b.kind === 'var' ? b.key : null].filter(Boolean),
    propagate(dom) {
      let changed = false;
      const [al, ah] = intervalOf(dom, a);
      const [bl, bh] = intervalOf(dom, b);
      if (a.kind === 'var') {
        const cur = dom.get(a.key);
        const next = [Math.max(cur[0], bl - jump), Math.min(cur[1], bh + jump)];
        if (next[0] !== cur[0] || next[1] !== cur[1]) { dom.set(a.key, next); changed = true; }
      }
      if (b.kind === 'var') {
        const cur = dom.get(b.key);
        const next = [Math.max(cur[0], al - jump), Math.min(cur[1], ah + jump)];
        if (next[0] !== cur[0] || next[1] !== cur[1]) { dom.set(b.key, next); changed = true; }
      }
      return changed;
    },
    satisfied(vals) {
      const av = a.kind === 'const' ? a.value : vals.get(a.key);
      const bv = b.kind === 'const' ? b.value : vals.get(b.key);
      return Number.isInteger(av) && Number.isInteger(bv) && Math.abs(av - bv) <= jump;
    },
  };
}

function propagateFixed(dom, constraints, byVar, initial = null) {
  const queue = [];
  const queued = new Set();
  const enqueue = c => { if (!queued.has(c)) { queued.add(c); queue.push(c); } };
  if (initial) initial.forEach(enqueue);
  else constraints.forEach(enqueue);
  let steps = 0;
  while (queue.length) {
    const c = queue.shift();
    queued.delete(c);
    steps++;
    const changed = c.propagate(dom);
    if (domEmpty(dom)) return { empty: true, steps };
    if (changed) for (const key of c.vars) for (const affected of byVar.get(key) ?? []) enqueue(affected);
  }
  return { empty: false, steps };
}

const domEmpty = dom => {
  for (const [lo, hi] of dom.values()) if (lo > hi) return true;
  return false;
};

function cloneDom(dom) {
  return new Map([...dom].map(([k, [lo, hi]]) => [k, [lo, hi]]));
}

function* candidateValues(lo, hi, pref) {
  const center = Math.max(lo, Math.min(hi, pref ?? Math.floor((lo + hi) / 2)));
  yield center;
  for (let d = 1; center - d >= lo || center + d <= hi; d++) {
    if (center - d >= lo) yield center - d;
    if (center + d <= hi) yield center + d;
  }
}

export function solveClips(order, tracks, selectedClips) {
  const started = process.hrtime.bigint();
  const { lo: headLo, hi: headHi } = headroomBounds(order);
  const dom = new Map();
  const prefs = new Map();
  const cover = [new Map(), new Map()];

  for (const clip of selectedClips) {
    const smooth = smoothPrefs(tracks[clip.ch], clip, order.frames);
    for (let f = clip.start; f < clip.end; f++) {
      const key = varKey(clip.ch, f);
      if (!dom.has(key)) dom.set(key, [headLo, headHi]);
      prefs.set(key, smooth.get(f));
      cover[clip.ch].set(f, clip);
    }
  }

  const refAt = (ch, f) => dom.has(varKey(ch, f))
    ? { kind: 'var', key: varKey(ch, f) }
    : { kind: 'const', value: tracks[ch][f] };

  const constraints = [];
  // 每一个涉及入选片的帧都要有监听契约。
  const involvedFrames = new Set([...cover[0].keys(), ...cover[1].keys()]);
  for (const f of [...involvedFrames].sort((a, b) => a - b)) {
    const mon = monitorAt(order, f);
    if (!mon) return { feasible: false, reason: `第 ${f} 帧缺监听证据，无法补码`, searchNodes: 0 };
    constraints.push(makeSumConstraint(refAt(0, f), refAt(1, f), mon.sum - mon.tol, mon.sum + mon.tol, f));
  }
  // 相邻帧跳变：只登记至少一端落在入选片范围内的边（含两条接缝边），去重。
  const edgeSet = new Set();
  for (const clip of selectedClips) {
    const first = Math.max(0, clip.start - 1);
    const last = Math.min(order.frames - 2, clip.end - 1);
    for (let f = first; f <= last; f++) edgeSet.add(`${clip.ch}:${f}`);
  }
  const edges = [...edgeSet].map(token => {
    const [ch, f] = token.split(':').map(Number);
    return makeJumpConstraint(refAt(ch, f), refAt(ch, f + 1), order.maxJump, ch, f);
  });
  constraints.push(...edges);

  const byVar = new Map();
  for (const c of constraints) for (const key of c.vars) {
    if (!byVar.has(key)) byVar.set(key, []);
    byVar.get(key).push(c);
  }

  const root = propagateFixed(dom, constraints, byVar);
  if (root.empty) return { feasible: false, reason: '区间传播判定约束无解', searchNodes: 0, propagateSteps: root.steps };

  let searchNodes = 0;
  const search = (current) => {
    const prop = propagateFixed(current, constraints, byVar);
    if (prop.empty) return null;
    const open = [...current.keys()].filter(k => { const [lo, hi] = current.get(k); return lo < hi; });
    if (!open.length) {
      const values = new Map();
      for (const [k, [lo]] of current) values.set(k, lo);
      return constraints.every(c => c.satisfied(values)) ? values : null;
    }
    open.sort((k1, k2) => {
      const w1 = current.get(k1)[1] - current.get(k1)[0];
      const w2 = current.get(k2)[1] - current.get(k2)[0];
      if (w1 !== w2) return w1 - w2;
      const [c1, f1] = parseKey(k1), [c2, f2] = parseKey(k2);
      return c1 - c2 || f1 - f2;
    });
    const key = open[0];
    const [lo, hi] = current.get(key);
    for (const value of candidateValues(lo, hi, prefs.get(key))) {
      searchNodes++;
      const next = cloneDom(current);
      next.set(key, [value, value]);
      const found = search(next);
      if (found) return found;
      if (searchNodes > 200000) throw new Error('工单补码搜索超出安全节点上限');
    }
    return null;
  };

  const assignment = search(dom);
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  if (!assignment) return { feasible: false, reason: '回溯搜索未找到可行补码', searchNodes, elapsedMs };

  // 独立复核：把具体码值代入全部约束。
  const verified = constraints.every(c => c.satisfied(assignment));
  if (!verified) return { feasible: false, reason: '补码方案复核失败', searchNodes, elapsedMs };

  return {
    feasible: true,
    assignment,
    searchNodes,
    constraintCount: constraints.length,
    variableCount: dom.size,
    elapsedMs: Number(elapsedMs.toFixed(3)),
  };
}

// 把求解结果落到成品轨道（只写入选片的原声道与范围）。
export function applyAssignment(order, tracks, selectedClips, assignment) {
  const cleaned = tracks.map(track => track.slice());
  for (const clip of selectedClips) {
    for (let f = clip.start; f < clip.end; f++) {
      const value = assignment.get(varKey(clip.ch, f));
      if (!Number.isInteger(value)) throw new Error(`补码缺少 ${clip.ch} 声道第 ${f} 帧`);
      if (value < PCM_MIN_SAFE || value > PCM_MAX_SAFE) throw new Error('补码超出 PCM16 整数范围');
      cleaned[clip.ch][f] = value;
    }
  }
  return cleaned;
}

const PCM_MIN_SAFE = -32768;
const PCM_MAX_SAFE = 32767;
