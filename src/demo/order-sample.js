// 随仓工单样例（与现有 recordSample 同级的内置复核夹具）。
//
// 场景覆盖工单的全部复核结局：
//   A1/B1  最高优先级、左右跨声道同帧重叠的好片（联合补码）
//   C1/C2  同声道相邻的高档片（接缝链合并）
//   Dp/Dq  同帧跨声道、同优先级的互斥单片：单片可交付，两片同签则
//          接缝余量区间与监听和冲突；同档片数相同时按工单次序裁决签 Dp
//   P4     与保护段相交 → 保护，不可签发
//   E1     监听登记在片内有缺口 → 缺监听证据
//   F1/F2  低档跨声道重叠好片
//   G1     最低档独立好片
//   H1     证据齐全但监听契约与接缝跳变矛盾，任何集合都无法包含 → 有证未入选
//
// 原录是带平滑音乐底的立体声 PCM16；损伤片帧内写入极端码值，
// 其中至少一帧的“原录-成品”差分绝对值超过 PCM16，用于验证 32 位差分保全。

export const ORDER_SAMPLE_ID = 'WO-DEMO-0115';
export const ORDER_RATE = 16000;
export const ORDER_FRAMES = 2048;
export const ORDER_MARGIN = 200;
export const ORDER_MAX_JUMP = 1200;

function bedSample(i, ch) {
  return Math.round(
    4600 * Math.sin(i * 0.029 + ch * 0.9)
    + 1500 * Math.sin(i * 0.071 + 1.7 + ch * 0.4)
    + 600 * Math.cos(i * 0.017 + ch * 2.1),
  );
}

// 损伤码型：极端脉冲/跌落，全部在 Int16 范围内。
function damagePattern(k, len) {
  const patterns = [32700, -32700, 29100, -28600, 31200, -30500, 27800, -27200];
  return patterns[k % patterns.length] * (len > 40 && k === len - 1 ? 1 : 1);
}

export function orderSample() {
  const rate = ORDER_RATE;
  const frames = ORDER_FRAMES;
  const bed = [
    Int16Array.from({ length: frames }, (_, i) => bedSample(i, 0)),
    Int16Array.from({ length: frames }, (_, i) => bedSample(i, 1)),
  ];

  // —— Dp/Dq 互斥帧：把左右邻帧塑成同一平静值，使接缝允许区间对称可控。——
  const fD = 1200;
  const dDamage = 3500;
  for (const ch of [0, 1]) {
    bed[ch][fD - 1] = 1500;
    bed[ch][fD] = 1500;
    bed[ch][fD + 1] = 1500;
  }
  const headLo = -32768 + ORDER_MARGIN;
  const headHi = 32767 - ORDER_MARGIN;
  const seamLo = Math.max(headLo, 1500 - ORDER_MAX_JUMP); // 300
  const seamHi = Math.min(headHi, 1500 + ORDER_MAX_JUMP); // 2700
  const dPick = 2400; // 单片补码偏好，落在接缝区间内且跳变 900 <= 1200
  const dSum = dDamage + dPick; // 5900：仅当另一侧保留损伤码 3500 时可达
  const dTol = 20;
  // 两片同签时两侧补码和至多 seamHi+seamHi=5400 < dSum-dTol=5880 → 不可同时交付。

  // —— H1 毒契约帧：监听和要求的左码越过与固定邻帧的跳变区间。——
  const fH = 1980;
  const hNeighbor = bed[0][fH - 1];
  const hRight = bed[1][fH];
  const hBadSum = hRight + hNeighbor + 12000;
  const hBadTol = 8;

  // 按原帧登记监听值（底声左右码值和 + 允差）。
  const monitor = [];
  for (let f = 0; f < frames; f++) {
    monitor.push({ frame: f, sum: bed[0][f] + bed[1][f], tol: 48 });
  }
  const at = f => monitor[f];
  at(fD).sum = dSum; at(fD).tol = dTol;
  at(fH).sum = hBadSum; at(fH).tol = hBadTol;
  // E1=[1500,1540) 的监听登记在 [1525,1540) 缺证。
  const monitorWithoutE1Gap = monitor.filter(m => !(m.frame >= 1525 && m.frame < 1540));

  const clips = [
    { id: 'A1', ch: 0, start: 200, end: 232, priority: 5 },
    { id: 'B1', ch: 1, start: 200, end: 236, priority: 5 },
    { id: 'C1', ch: 0, start: 600, end: 664, priority: 4 },
    { id: 'C2', ch: 0, start: 664, end: 680, priority: 4 },
    { id: 'Dp', ch: 0, start: fD, end: fD + 1, priority: 4 },
    { id: 'Dq', ch: 1, start: fD, end: fD + 1, priority: 4 },
    { id: 'P4', ch: 1, start: 900, end: 940, priority: 2 },
    { id: 'E1', ch: 0, start: 1500, end: 1540, priority: 3 },
    { id: 'F1', ch: 1, start: 1800, end: 1864, priority: 2 },
    { id: 'F2', ch: 0, start: 1820, end: 1850, priority: 2 },
    { id: 'G1', ch: 1, start: 1900, end: 1940, priority: 1 },
    { id: 'H1', ch: 0, start: 1980, end: 2020, priority: 3 },
  ];

  // 生成原录：底声 + 各损伤片帧内缺陷（D 对与 H1 边界按专门构造）。
  const tracks = bed.map(t => t.slice());
  const inject = (clip, pattern = damagePattern) => {
    for (let f = clip.start; f < clip.end; f++)
      tracks[clip.ch][f] = pattern(f - clip.start, clip.end - clip.start);
  };
  for (const c of clips) {
    if (c.id === 'Dp' || c.id === 'Dq') tracks[c.ch][fD] = dDamage;
    else inject(c);
  }
  // 显式保证存在超过 PCM16 量级的差分素材：A1 首帧为 +32700 尖峰，
  // 而该处补码贴近底声（约数千），差分必超 32767。
  tracks[0][200] = 32700;
  tracks[1][200] = -32700;

  const order = {
    id: ORDER_SAMPLE_ID,
    rate,
    frames,
    margin: ORDER_MARGIN,
    maxJump: ORDER_MAX_JUMP,
    note: '随仓演示工单：含保护、缺证、同档互斥与平局次序裁决；Dp/Dq 帧为专门构造的冲突帧。',
    monitor: monitorWithoutE1Gap,
    protections: [
      { id: 'PR-1', ch: 1, start: 910, end: 950, note: 'P4 片与右声道保护段相交' },
    ],
    clips,
  };
  return { rate, tracks, order, fixtureMath: { fD, dSum, dTol, seam: [seamLo, seamHi], fH, hBadSum } };
}

// 期望裁决（工作流检查与 CLI 复核共用）。
export const EXPECTED = {
  issued: ['A1', 'B1', 'C1', 'C2', 'Dp', 'F1', 'F2', 'G1'],
  protected: ['P4'],
  'missing-evidence': ['E1'],
  'evidenced-not-selected': ['Dq', 'H1'],
  winnerIds: ['A1', 'B1', 'C1', 'C2', 'Dp', 'F1', 'F2', 'G1'],
};
