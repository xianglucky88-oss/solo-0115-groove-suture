# 沟纹修补

唱片转录编辑者导入双声道 WAV，检测相对于邻域的短脉冲；按保护区、受损声道及修复跨度复核事件，并试听原音、净音和移除残差。

项目另有**工单签发模式**（见下文「工单签发」）：按工单登记的保护段、按原帧的左右码值和监听允差与带优先级的损伤片，枚举至多 16 个整片集合，按优先级档片数与工单次序裁决可同时交付的一组，并导出 PCM16 净声母带与 32 位整数差分 WAV。

## 启动

使用 Node.js 22 或更新版本及现代浏览器。项目使用原生 HTML、CSS 和 JavaScript ES Modules，构建与运行无第三方依赖。

```sh
npm run build
npm start
```

打开 `http://127.0.0.1:4192`。端口可用 `PORT` 环境变量指定。页面顶部可切换「普通工单 · 瞬态修补」与「工单签发 · 立体声母带」。

## 操作（普通工单）

播放示例，标记保护段或手工修复段，再切换原音、修复音、残差。可将修复音另存为 WAV。

输入为单声道或双声道 16 位整数 PCM RIFF/WAVE。区域用声道与采样帧的半开区间表示。浏览器上传上限为 8 MB。

事件报告解释保护、边缘及越长限制。旁路样本保留，修复 WAV 与试听共用结果。

## 验证（普通工单）

```sh
npm run workflow -- all
```

该命令以随仓样例核对当前领域工作流（`wav`、`detect`、`protect`、`manual`、`edge`、`long`、`stereo`、`residual`、`waveform`、`audition`）。完整测试套件暂缓。

## 工单签发

### 工单 JSON 格式

```json
{
  "id": "WO-2026-1208-01",
  "rate": 16000,
  "frames": 2048,
  "margin": 200,
  "maxJump": 1200,
  "monitor": [
    { "frame": 200, "sum": 1234, "tol": 48 }
  ],
  "protections": [
    { "id": "PR-1", "ch": 1, "start": 910, "end": 950 }
  ],
  "clips": [
    { "id": "A1", "ch": 0, "start": 200, "end": 232, "priority": 5 }
  ]
}
```

- `margin`：补出码距 PCM16 满幅两端（-32768 / 32767）须保留的码数余量，即补码落在 `[-32768+margin, 32767-margin]`。
- `maxJump`：同声道相邻帧只要至少一端落在入选片范围内（含两条接缝边），最终实播码绝对差的上限；折叠求和与接缝核对都使用同一成品码。
- `monitor`：按原帧登记的左右整数码值和 `sum` 与监听允差 `tol`；也接受稠密形式 `monitorSums` + `monitorTols`（缺项即该帧无监听证据）。
- `protections[].ch`：`0`/`1` 或 `'L'`/`'R'`，省略或 `'both'` 表示左右均保护。
- `clips`：至多 16 片，每片 `[start,end)` 至多 64 帧，必须登记单一原声道；同声道片可相邻（`a.end === b.start`）但不可重叠；`priority` 为整数档，数值越大优先级越高，数组次序即工单次序。

### 裁决规则

1. 与保护段相交的片 → `protected`，不能签发。
2. 片内任一原帧缺监听登记（或显式标记无证据）→ `missing-evidence`，不能签发。
3. 对其余有证片枚举全部子集（≤ 2^16）。每个集合由整数区间约束求解器补码并逐条复核：监听和允差、余量、相邻最大跳变。
4. 可行集合按以下次序排序取最优：优先级从高到低逐档比较签发片数（多者优）；各档片数相同则按工单次序逐片比较，最先出现分歧处优先签发更早的片。空集恒可行。
5. 每片归入四类之一：`issued`（签发）、`protected`（保护）、`missing-evidence`（缺证）、`evidenced-not-selected`（有证未入选，附落选原因：工单次序平局 / 约束冲突 / 该片无任何可行集）。

### 命令行交付

```sh
npm run order                 # 内置随仓工单样例，产出到 out/
node tools/order.js --order wo.json --wav in.wav --out out
node tools/order.js --session out/order-session.json --out out/reopen
npm run verify:order          # 独立解析 out/ 下 WAV/JSON 复核全部硬规则与逐码血缘
```

`out/` 交付物：

| 文件 | 内容 |
|---|---|
| `order-source-pcm16.wav` | 原录 PCM16（血缘基准） |
| `master-clean-pcm16.wav` | 净声母带 PCM16（立体声播出与折单声道同一成品） |
| `removed-delta-int32.wav` | 移除差分 = 原录 − 净声，32 位整数 PCM；差分超出 PCM16 也不截顶、不归一化、不移位 |
| `workorder.json` | 规范化工单（含按帧监听值） |
| `decision.json` | 四类片目复核、优先级计数、受检掩码前缀与落选依据、求解统计 |
| `verify.json` | 成品硬规则独立复核结果 |
| `order-session.json` | 重开会话包（工单 + 原录逐码 + 报告） |

两份 WAV 读回按原帧与声道逐码相加精确还原原录（`clean + delta === source`）。重开会话包复算得到同一 `winnerIds` 与逐字节相同的 WAV/报告（报告不含墙钟时间）。

### 工作台页面

工单模式可：载入内置示例（覆盖签发 8 片、保护 1、缺证 1、有证未入选 2，含同档互斥与工单次序平局）；导入工单 JSON 与双声道 PCM16 原录；按四类分组复核每片依据与裁决排序前缀；试听与导出共用同一冻结的 PCM16 成品字节（差分试听下拉项是 16bit 监听代理，导出的差分始终是精确 Int32）；下载两份 WAV、裁决 JSON 与重开复核包；成功裁决自动存入浏览器 IndexedDB，重开页面自动复现签发与成品。

工单领域模块：`src/order/workorder.js`（工单校验）、`eligibility.js`（四类复核）、`solver.js`（区间传播 + 回溯补码）、`select.js`（分组缓存与优先级裁决）、`verify.js`（成品复核）、`report.js`（报告/会话包）、`pipeline.js`（生产入口）；样例在 `src/demo/order-sample.js`，工作流检查标识为 `order`。
