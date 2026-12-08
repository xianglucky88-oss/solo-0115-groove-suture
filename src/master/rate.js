// 母带工单的采样率与目标带限。母带允许高于单面 PCM 限制的交付采样率。
export const MASTER_RATES = [22050, 32000, 44100, 48000, 88200, 96000];

export function ratePlan(raw = {}) {
  const { rate, band, transition, gainErrorDb, transientDb } = raw;
  if (!Number.isInteger(rate) || rate < 8000 || rate > 192000)
    throw new Error('母带采样率须为 8 kHz 至 192 kHz 的整数');
  const nyquist = rate / 2;
  // 目标带限缺省取奈奎斯特的九成，给抗混叠过渡带留出空间。
  const pass = Number.isFinite(band) ? band : nyquist * 0.9;
  if (!(pass > 0) || pass >= nyquist) throw new Error('目标带限须落在输出奈奎斯特频带内');
  const skirt = Number.isFinite(transition) ? transition : Math.min(pass * 0.1, nyquist - pass);
  if (!(skirt > 0) || pass + skirt > nyquist) throw new Error('抗混叠过渡带超出输出频带');
  // 通带幅度误差与新增带内瞬态的默认上限（分贝）。负容限代表故意收紧到不可达成，用于失败路径。
  const gainTol = Number.isFinite(gainErrorDb) ? gainErrorDb : 0.5;
  const transientTol = Number.isFinite(transientDb) ? transientDb : -40;
  if (!Number.isFinite(gainTol) || !Number.isFinite(transientTol) || transientTol >= 0)
    throw new Error('通带或瞬态上限无效');
  return { rate, nyquist, band: pass, transition: skirt, gainErrorDb: gainTol, transientDb: transientTol };
}

// 线性相位重采样需要的整数比，返回最简整数比。
export function ratio(sourceRate, targetRate) {
  if (!Number.isInteger(sourceRate) || !Number.isInteger(targetRate) || sourceRate <= 0 || targetRate <= 0)
    throw new Error('重采样率须为正整数');
  const gcd = (a, b) => (b === 0 ? a : gcd(b, a % b));
  const g = gcd(sourceRate, targetRate);
  return { up: targetRate / g, down: sourceRate / g };
}

export const toDb = value => 20 * Math.log10(Math.max(1e-12, Math.abs(value)));
