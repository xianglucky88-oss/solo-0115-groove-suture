# 沟纹修补产品规格

## 使用场景

黑胶转录编辑者可通过页面完成专项操作。播放示例，标记保护段或手工修复段，再切换原音、修复音、残差。可将修复音另存为 WAV。

## 输入与输出

输入为单声道或双声道 16 位整数 PCM RIFF/WAVE。区域用声道与采样帧的半开区间表示。浏览器上传上限为 8 MB。

事件报告解释保护、边缘及越长限制。旁路样本保留，修复 WAV 与试听共用结果。

## 领域规则

稳健瞬态、手工保护和边界上下文共同决定每个通道的可修片段；PCM 无损旁路。

| 实体 | 记录 |
|---|---|
| RIFF容器 | `riff` |
| 采样帧 | `frame` |
| 声道 | `channel` |
| 瞬态事件 | `event` |
| 保护范围 | `protection` |
| 手工范围 | `manual` |
| 重建支撑 | `support` |
| 残差 | `residual` |
| 母带工单 | `workOrder` |
| 面审核包 | `reviewPacket` |
| 重采样帧映射 | `frameMap` |
| 面间静音 | `gap` |
| 通带/瞬态核验 | `verification` |
| 母带快照 | `masterSnapshot` |

## 领域模块与接口

| 源码 | 入口 | 直接依赖 |
|---|---|---|
| `src/detect/baseline.js` | median, localFloor | 领域基础计算 |
| `src/detect/group.js` | group | 领域基础计算 |
| `src/detect/stereo.js` | scan | transient, group |
| `src/detect/transient.js` | transients | baseline |
| `src/edit/events.js` | decisions | protect |
| `src/edit/manual.js` | includeManual | 领域基础计算 |
| `src/edit/protect.js` | protectionIndex, isProtected | 领域基础计算 |
| `src/edit/settings.js` | settings | 领域基础计算 |
| `src/edit/windows.js` | spans, overlaps | 领域基础计算 |
| `src/listen/preview.js` | preview | wav-write |
| `src/listen/residual.js` | residual | 领域基础计算 |
| `src/listen/stats.js` | statistics | 领域基础计算 |
| `src/listen/waveform.js` | envelope | 领域基础计算 |
| `src/restore/interpolation.js` | bridge | 领域基础计算 |
| `src/restore/repair.js` | repair | interpolation, pcm |
| `src/session/workflow.js` | processGroove | pcm, settings, windows, stereo, manual, events, repair, residual, stats |
| `src/wave/pcm.js` | MAX_FRAMES, layout, pcm16 | 领域基础计算 |
| `src/wave/riff.js` | four, chunks | 领域基础计算 |
| `src/wave/wav-read.js` | readWave | riff, pcm |
| `src/wave/wav-write.js` | writeWave | pcm |
| `src/master/rate.js` | ratePlan, ratio, toDb | 领域基础计算 |
| `src/master/filter.js` | lowPassKernel, applyLowPass, goertzel, transientPeakDb | rate |
| `src/master/resample.js` | resample, resampleTracks | rate, filter |
| `src/master/assembly.js` | silenceFrames, assemble, locateOutput | pcm |
| `src/master/verify.js` | passbandCheck, transientCheck, aliasCheck, protectionCheck, verifySide | filter, rate |
| `src/master/lineage.js` | reviewPacket, freezeMaster, verdict | 领域基础计算 |
| `src/master/master.js` | buildMaster | rate, resample, assembly, verify, lineage, pcm |

## 生产工作流

| 操作 | 成功结果 | 需防止的错误 | 检查标识 |
|---|---|---|---|
| PCM 导入与回写 | 头部采样率、声道和采样值可回读 | 把通道交错样本当连续单声道 | `wav` |
| 短瞬态识别 | 示例中的两个短脉冲被识别 | 被音乐本底或同声道普通变化淹没 | `detect` |
| 保护区豁免 | 保护范围内保留原信号和事件证据 | 保护相交仍改写采样 | `protect` |
| 手工标记修复 | 合法手工窗和自动候选一起裁决 | 同一采样由多个窗口重复覆盖 | `manual` |
| 边界支撑限制 | 边缘不足时保留原样并说明 | 拿受损样本冒充支撑点 | `edge` |
| 超长片段限制 | 超过短修跨度的事件保留 | 大窗抹去原始表演信号 | `long` |
| 分声道修补 | 每个事件只改变有证据的通道 | 混入另一个通道的有效音乐 | `stereo` |
| 残差信号 | 残差反映原声与净声的差 | 原始区和修复区的符号或幅度混乱 | `residual` |
| 波形缩览 | 按视宽输出峰谷桶保留短脉冲 | 只用均值吞没瞬态 | `waveform` |
| 试听导出 | 成品 PCM 与工具中试听一致 | 另一路导出改变帧数或采样格式 | `audition` |
| 母带面序与静音 | 分面点与修改标记落在实际输出帧，静音不归属任何面 | 把面间静音计入某面或标记脱离输出帧 | `master` |
| 降采样抗混叠 | 高于输出频带的试音折返能量低于容限 | 高频试音折返进音乐频带 | `antiAlias` |
| 成品带限核验 | 通带误差达标、保护段变换后与未修原声一致 | 补片超带内容限或保护段被改写 | `bandLimit` |
| 独立材料溯源 | 冻结材料不被覆盖，源帧可查到母带编辑状态 | 母带编辑覆盖独立材料或源帧无法溯源 | `lineage` |
| 失败重做与冻结 | 可改写面重做合格，不可改写面留原并说明，旧母带可用 | 越权改写、失败抛出或上一份母带丢失 | `freeze` |

工作流由 `npm run workflow -- <检查标识>` 执行。上述命令核对随仓样例的领域行为。完整测试套件暂缓。
