// 成品频带核验：通带试音增益、新增带内瞬态上限、抗混叠折返、保护原声一致性。
import { applyLowPass, goertzel, transientPeakDb, bandRms } from './filter.js';
import { toDb } from './rate.js';

// 通带核对：目标带限参考试音（带内单频）经母带链路后增益须保持在容限内。
export function passbandCheck(referenceTrack, masterTrack, referenceHz, rate, plan) {
  const refGain = goertzel(referenceTrack, referenceHz, rate);
  const masterGain = goertzel(masterTrack, referenceHz, rate);
  const errorDb = Math.abs(toDb(masterGain / Math.max(1e-9, refGain)));
  return { pass: errorDb <= plan.gainErrorDb, errorDb, limitDb: plan.gainErrorDb, referenceHz };
}

// 新增带内瞬态上限：只统计母带相对参考新增的曲率峰（dB，相对参考带内 RMS）。
export function transientCheck(referenceBand, masterBand, plan) {
  const { db, linear } = transientPeakDb(referenceBand, masterBand);
  return { pass: db <= plan.transientDb, peakDb: db, linear, limitDb: plan.transientDb };
}

// 抗混叠：源内含一个高于输出频带的试音，降采样后其折返位置能量须被压到容限以下。
export function aliasCheck(masterTrack, probeHz, aliasHz, targetRate, limitDb = -40) {
  const present = goertzel(masterTrack, aliasHz, targetRate);
  const floor = Math.max(1, bandRms(masterTrack));
  const leakDb = toDb(present / floor);
  return { pass: leakDb <= limitDb, probeHz, aliasHz, leakDb, limitDb };
}

// 保护原声核验：保护半开区间在目标频带变换后，母带与未修原声变换结果逐帧相符。
export function protectionCheck(referenceBand, masterBand, protectedRanges) {
  const failures = [];
  for (const range of protectedRanges) {
    const { start, end, ch = 0 } = range;
    let mismatch = 0;
    let maxAbs = 0;
    for (let i = Math.max(0, start); i < end && i < masterBand.length; i++) {
      const delta = Math.abs(masterBand[i] - referenceBand[i]);
      if (delta > 1e-9) mismatch++;
      maxAbs = Math.max(maxAbs, delta);
    }
    if (mismatch > 0) failures.push({ start, end, ch, mismatch, maxAbs });
  }
  return { pass: failures.length === 0, failures };
}

// 对单面成品做完整核验。reference/master 已重采样到同一目标率并逐帧对齐。
export function verifySide({ reference, master, plan, referenceHz, protectedRanges = [] }) {
  const checks = [];
  for (let ch = 0; ch < master.length; ch++) {
    const referenceBand = applyLowPass(reference[ch], plan.rate, plan.band);
    const masterBand = applyLowPass(master[ch], plan.rate, plan.band);
    const passband = passbandCheck(reference[ch], master[ch], referenceHz[ch] ?? referenceHz, plan.rate, plan);
    const transient = transientCheck(referenceBand, masterBand, plan);
    const protection = protectionCheck(referenceBand, masterBand, protectedRanges.filter(r => (r.ch ?? 0) === ch));
    checks.push({ ch, passband, transient, protection });
  }
  const ok = checks.every(c => c.passband.pass && c.transient.pass && c.protection.pass);
  return { ok, checks };
}
